import { test as base, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SavedJourneyV1 } from '../src/lib/journey-types';

/** Install request protection before navigating; never supply synthetic live or timetable data. */
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const relay = process.env.NEXT_PUBLIC_RT_URL;
      if (url.pathname === '/rt' || url.pathname.endsWith('/rt') ||
          (relay && route.request().url().startsWith(relay)) ||
          !['http://127.0.0.1:4173', 'http://localhost:4173'].includes(url.origin)) {
        await route.abort('blockedbyclient');
      } else await route.continue();
    });
    await use(context);
  },
  // Fail on any violation of the production CSP (out/_headers, applied by static-server.mjs). The
  // extra test-only policy blocks the relay and basemap on purpose, so a report is ignored only if it
  // names that policy, or is a blocked connection to an origin the production connect-src allows.
  page: async ({ page }, use) => {
    const connectAllowed = productionConnectSrc();
    const violations: string[] = [];
    page.on('console', (msg) => {
      const text = msg.text();
      if (!/Content Security Policy/i.test(text) || text.includes(`"${TEST_CSP}"`)) return;
      const connect = /^(?:Refused to connect to '([^']+)'|Fetch API cannot load ([^\s]+?)\.? Refused to connect)/.exec(text);
      const url = connect?.[1] ?? connect?.[2];
      if (url && connectAllowed.includes(new URL(url).origin)) return;
      violations.push(text);
    });
    await use(page);
    expect(violations, 'Content-Security-Policy violations').toEqual([]);
  },
});
export { expect };

/** Must match TEST_CSP in static-server.mjs. */
const TEST_CSP = "connect-src 'self'";

/** Origins listed in the production CSP's connect-src (out/_headers). */
function productionConnectSrc(): string[] {
  const headers = readFileSync(fileURLToPath(new URL('../out/_headers', import.meta.url)), 'utf8');
  const directive = /connect-src ([^;\n]+)/.exec(headers)?.[1] ?? '';
  return directive.split(/\s+/).filter((s) => /^https?:\/\//.test(s));
}

/**
 * The station id the built site uses for an exact station name. Agencies renumber their raw stop ids
 * (NJT did on 2026-11-03), so tests never hardcode an `njt-rail-<n>` id; a station that is missing
 * from the generation fails here with its name instead of as a 15 s wait for result cards.
 */
export function stationId(name: string, agency = 'njt-rail'): string {
  const data = new URL('../out/data/', import.meta.url);
  const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('manifest.json', data)), 'utf8')) as { stations: string };
  const { stations } = JSON.parse(readFileSync(fileURLToPath(new URL(manifest.stations, data)), 'utf8')) as { stations: { id: string; name: string; agencies: string[] }[] };
  const found = stations.filter((s) => s.name === name && s.agencies.includes(agency));
  if (found.length !== 1) throw new Error(`Expected one ${agency} station named "${name}" in ${manifest.stations}, found ${found.length}`);
  return found[0]!.id;
}

/** Timetable files a service day needs to be complete (`FILES` in src/worker/planner.worker.ts). */
const TIMETABLE_FILES = ['njt-rail', 'njt-hblr', 'path', 'lirr', 'subway'];

/**
 * Whether the built generation has every railway's timetable for a YYYY-MM-DD date. E2E runs on the
 * real feeds, and one can run out before the agency publishes the next (PATH after 2026-11-14). The
 * planner then truthfully answers "Timetable not available" where it would otherwise say "No rail
 * connection found", so a test whose expectation depends on full coverage asks here first rather
 * than assuming every feed covers tomorrow.
 */
export function timetableOn(date: string, ns: string): boolean {
  const data = new URL('../out/data/', import.meta.url);
  const { days } = JSON.parse(readFileSync(fileURLToPath(new URL('manifest.json', data)), 'utf8')) as { days: Record<string, Record<string, unknown>> };
  return ns in (days[date.replaceAll('-', '')] ?? {});
}

export function everyTimetableOn(date: string): boolean {
  const data = new URL('../out/data/', import.meta.url);
  const { days } = JSON.parse(readFileSync(fileURLToPath(new URL('manifest.json', data)), 'utf8')) as { days: Record<string, Record<string, unknown>> };
  const day = days[date.replaceAll('-', '')];
  return !!day && TIMETABLE_FILES.every((ns) => ns in day);
}

/** Add calendar days to today's New York date, rather than adding 24h across a DST boundary. */
export function nyDate(offset = 1): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (kind: string) => Number(parts.find((p) => p.type === kind)!.value);
  return new Date(Date.UTC(part('year'), part('month') - 1, part('day') + offset)).toISOString().slice(0, 10);
}

export function searchLink(from = 'union-nj', to = 'bellmore', mode = 'depart', time = '08:00', date = nyDate()): string {
  return `/?${new URLSearchParams({ from, to, mode, at: `${date}T${time}` })}`;
}

export async function results(page: Page) {
  const cards = page.getByRole('article');
  await expect(cards.first()).toBeVisible();
  await expect(cards.first()).toContainText(/\d{1,2}:\d\d [AP]M/);
  await expect(page.getByText('Scheduled times', { exact: false }).first()).toBeVisible();
  // LinePill exposes the official route name in a title; no CSS class or test-id coupling.
  await expect(cards.first().getByTitle(/.+/).first()).toBeVisible();
  return cards;
}

export async function expandFirst(page: Page) {
  const card = (await results(page)).first();
  const toggle = card.getByRole('button', { expanded: true }).first();
  // First option starts expanded. Exercise a real collapse and expand in either initial state.
  if (await toggle.count()) {
    await toggle.click();
    await expect(card.getByRole('list')).toHaveCount(0);
  }
  await card.getByRole('button', { expanded: false }).click();
  await expect(card.getByRole('list').first()).toBeVisible();
  await expect(card.getByText('Scheduled', { exact: true }).first()).toBeVisible();
  return card;
}

export async function pickStation(page: Page, label: 'From' | 'To', name: string) {
  await openSearch(page);
  await page.getByRole('combobox', { name: label, exact: true }).fill(name);
  const option = page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) });
  await expect(option).toHaveCount(1);
  await option.click();
  await expect(page.getByRole('combobox', { name: label, exact: true })).toHaveValue(name);
}

/** Results collapse the form on phones; home and desktop already expose it. */
export async function openSearch(page: Page) {
  const edit = page.getByRole('button', { name: /^(Edit|Close) search$/ });
  if (await edit.isVisible() && await edit.getAttribute('aria-expanded') === 'false') {
    await edit.click();
    await expect(edit).toHaveAttribute('aria-expanded', 'true');
  }
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'To', exact: true })).toBeVisible();
}

/** Tomorrow morning in New York, using that day's offset (including DST changes). */
export function journeySearchTime(date = nyDate()): Date {
  const zone = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', timeZoneName: 'longOffset',
  }).formatToParts(new Date(`${date}T12:00:00Z`)).find((p) => p.type === 'timeZoneName')!.value;
  return new Date(`${date}T07:35:00${zone.replace('GMT', '')}`);
}

export const journeyHeading = (page: Page, destination = 'Bellmore') =>
  page.getByRole('heading', { level: 1, name: `Journey to ${destination}`, exact: true });

export const journeyView = (page: Page, destination = 'Bellmore') =>
  page.getByRole('region', { name: `Journey to ${destination}`, exact: true });

export const journeyBar = (page: Page, destination = 'Bellmore') =>
  page.getByRole('button', { name: `Active journey · to ${destination}`, exact: false });

export async function savedJourney(page: Page): Promise<SavedJourneyV1> {
  await expect.poll(() => page.evaluate(() => localStorage.getItem('rr-journey'))).not.toBeNull();
  return page.evaluate(() => JSON.parse(localStorage.getItem('rr-journey')!) as SavedJourneyV1);
}

/** Start only from the real built timetable; no worker/relay responses are replaced. */
export async function startJourney(page: Page): Promise<SavedJourneyV1> {
  const date = nyDate();
  await page.clock.setFixedTime(journeySearchTime(date));
  await page.goto(searchLink('ninth-st-congress', 'bellmore', 'depart', '07:45', date));
  const card = await expandFirst(page);
  await card.getByRole('button', { name: 'Start journey', exact: true }).click();
  await expect(journeyHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/#journey$/);
  const journey = await savedJourney(page);
  expect(journey.itinerary.legs.length, 'Use a real connecting rail journey').toBeGreaterThan(1);
  return journey;
}

/** Reload so App's clock state and its restore decision both see the selected instant. */
export async function journeyAt(page: Page, nowMs: number) {
  await page.clock.setFixedTime(nowMs);
  await page.reload();
  await expect(journeyHeading(page)).toBeVisible();
}

/** Same SW acknowledgement as offline.e2e.ts; no fixed wait or synthetic cache entry. */
export async function waitForJourneyDay(page: Page, date = nyDate()) {
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect.poll(() => page.evaluate(() => new Promise<string[]>((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => { channel.port1.close(); resolve([]); }, 1500);
    channel.port1.onmessage = (event: MessageEvent<{ dates: string[] }>) => {
      clearTimeout(timer); channel.port1.close(); resolve(event.data.dates);
    };
    navigator.serviceWorker.controller!.postMessage({ type: 'rr-offline-status' }, [channel.port2]);
  })), { timeout: 20_000, message: 'SW has saved the real journey service day' }).toContain(date.replaceAll('-', ''));
}
