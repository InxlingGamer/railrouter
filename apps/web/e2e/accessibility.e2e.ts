import AxeBuilder from '@axe-core/playwright';
import { test, expect, everyTimetableOn, expandFirst, nyDate, openSearch, results, searchLink, stationId } from './helpers';
import type { Page, TestInfo } from '@playwright/test';
import {
  journeyAt, journeyBar, journeyHeading, journeyView, savedJourney, startJourney,
} from './helpers';
import type { SavedJourneyV1, TrackResult } from '../src/lib/journey-types';

/** WCAG 2.0–2.2 A/AA plus axe best practices; every impact level fails (roadmap criterion A7). */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa', 'best-practice'];

async function audit(page: Page, testInfo: TestInfo, state: string) {
  const report = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const failures = report.violations;
  await testInfo.attach(`axe-${state}`, { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  expect(failures, `${state}: ${failures.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`).join('\n')}`).toEqual([]);
}

test('start page, results, and expanded timeline have no axe findings at any impact', async ({ page }, testInfo) => {
  await page.goto('/');
  // A first-time visitor starts with an empty From (no personal default, decided 2026-10-12).
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toHaveValue('');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveAttribute('data-theme', testInfo.project.use.colorScheme === 'dark' ? 'dark' : 'light');
  await audit(page, testInfo, 'start');
  await page.goto(searchLink());
  const card = await expandFirst(page);
  await card.getByRole('button', { expanded: true }).first().click();
  await audit(page, testInfo, 'results');
  await card.getByRole('button', { expanded: false }).click();
  await expect(card.getByRole('list').first()).toBeVisible();
  await audit(page, testInfo, 'timeline');
});

test('About & privacy page is reachable from the footer and has no axe findings', async ({ page }, testInfo) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'About & privacy' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', { level: 1, name: 'About & privacy' })).toBeVisible();
  await expect(page.getByText('not affiliated with NJ TRANSIT', { exact: false })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', testInfo.project.use.colorScheme === 'dark' ? 'dark' : 'light');
  await audit(page, testInfo, 'about');
  await page.getByRole('link', { name: 'Plan a trip' }).click();
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toBeVisible();
});

test('home pins, unavailable location, and an open station dropdown have no axe findings', async ({ page, context }, testInfo) => {
  await context.addInitScript((redBank) => {
    localStorage.setItem('rr-pins', JSON.stringify([
      { fromId: redBank, toId: 'bellmore' },
      { fromId: 'union-nj', toId: 'hoboken' },
    ]));
  }, stationId('Red Bank'));
  await page.goto('/');
  const pins = page.getByRole('region', { name: 'Pinned commutes' });
  await expect(pins).toBeVisible();
  const pinCards = pins.getByRole('listitem');
  await expect(pinCards).toHaveCount(2);
  for (const pin of await pinCards.all()) {
    // A late-night preview may truthfully report no connection rather than a departure.
    await expect(pin.getByText(/scheduled|No connection found from now|Timetable unavailable/).first()).toBeVisible();
    await expect(pin.getByLabel('Loading next departure')).toHaveCount(0);
  }
  await audit(page, testInfo, 'home-pins');

  const from = page.getByRole('combobox', { name: 'From', exact: true });
  await expect(from).toHaveValue('');
  // No geolocation permission is granted by the test context; use the browser's denial.
  await page.getByRole('button', { name: /use my location/i }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Type a station instead.' })).toBeVisible();
  await audit(page, testInfo, 'location-unavailable');

  await from.fill('Union');
  await expect(page.getByRole('option').first()).toContainText('Union');
  await from.press('Enter');
  await expect(from).toHaveValue('Union');
  const to = page.getByRole('combobox', { name: 'To', exact: true });
  await to.fill('Penn');
  await expect(page.getByRole('listbox')).toBeVisible();
  await expect(to).toHaveAttribute('aria-expanded', 'true');
  await expect(to).toHaveAttribute('aria-activedescendant', /.+/);
  await expect(page.getByRole('option', { selected: true })).toHaveAttribute('id', (await to.getAttribute('aria-activedescendant'))!);
  await audit(page, testInfo, 'station-dropdown');
});

test('open map and no-service results have no axe findings', async ({ page }, testInfo) => {
  await page.goto(searchLink());
  const card = await expandFirst(page);
  await card.getByRole('button', { name: 'Show on map', exact: true }).click();
  const map = page.getByRole('complementary', { name: 'Route map' });
  await expect(map).toBeVisible();
  await expect(map.getByLabel('Loading map', { exact: true })).toHaveCount(0);
  await expect(map.locator('canvas').or(map.getByText(/needs an internet connection|Couldn't load the map|WebGL/i)).first()).toBeVisible();
  await audit(page, testInfo, 'map-open');
  // Only mobile exposes the bottom-sheet toggle; the sheet opens expanded.
  const collapse = map.getByRole('button', { name: 'Collapse map', exact: true });
  if (await collapse.isVisible()) {
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await collapse.click();
    await expect(map.getByRole('button', { name: 'Expand map', exact: true })).toHaveAttribute('aria-expanded', 'false');
    await audit(page, testInfo, 'map-collapsed');
  }
  await map.getByRole('button', { name: 'Close map', exact: true }).click();
  await expect(map).toHaveCount(0);

  // No direct train runs Union → Bellmore. Search the first fully covered day of the coming week so
  // the "no connection" state is audited; if a real feed has run out for all of it (PATH after
  // 2026-11-14), the honest answer is "Timetable not available" and that empty state is audited.
  const covered = [1, 2, 3, 4, 5, 6, 7].map((d) => nyDate(d)).find(everyTimetableOn);
  const empty = covered ? 'No rail connection found' : 'Timetable not available for this date';
  await page.goto(`${searchLink('union-nj', 'bellmore', 'depart', '08:00', covered ?? nyDate())}&xfer=0`);
  await expect(page.getByText(empty, { exact: true })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
  await audit(page, testInfo, 'no-service');
});

test('offline saved results and an unsaved day have no axe findings', async ({ page, context }, testInfo) => {
  // Match the config's offline.e2e.ts exclusion to keep the four-project suite bounded.
  test.skip(testInfo.project.name.endsWith('-dark'), 'Offline coverage runs in the desktop and mobile light projects');
  await page.goto(searchLink(stationId('Elizabeth'), 'ny-penn'));
  await results(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const saved = async () => page.evaluate(() => new Promise<string[]>((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => { channel.port1.close(); resolve([]); }, 1500);
    channel.port1.onmessage = (event: MessageEvent<{ dates: string[] }>) => {
      clearTimeout(timer); channel.port1.close(); resolve(event.data.dates);
    };
    navigator.serviceWorker.controller!.postMessage({ type: 'rr-offline-status' }, [channel.port2]);
  }));
  await expect.poll(saved, { timeout: 20_000, message: 'SW has saved tomorrow and its adjacent service days' }).toContain(nyDate().replaceAll('-', ''));
  const savedDates = await saved();
  // Select only a real published day outside this device's saved window.
  const manifest = await page.evaluate(async () => (await (await fetch('/data/manifest.json')).json()) as { days: Record<string, unknown> });
  const unsaved = Object.keys(manifest.days).sort().find((date) => date > nyDate(3).replaceAll('-', '') && !savedDates.includes(date));
  expect(unsaved, 'Built timetables must include a future day beyond the offline window').toBeDefined();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Offline · scheduled times only.', { exact: true })).toBeVisible();
  await results(page);
  await audit(page, testInfo, 'offline-results');

  const date = `${unsaved!.slice(0, 4)}-${unsaved!.slice(4, 6)}-${unsaved!.slice(6, 8)}`;
  await openSearch(page);
  await page.getByLabel('Date', { exact: true }).fill(date);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText("This day isn't saved for offline use", { exact: true })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
  await audit(page, testInfo, 'offline-unsaved-day');
});

test('edited search and the second open card have no axe findings at any impact', async ({ page }, testInfo) => {
  await page.goto(searchLink());
  const cards = await results(page);
  await openSearch(page);
  await audit(page, testInfo, 'edit-open');
  const edit = page.getByRole('button', { name: /^(Edit|Close) search$/ });
  if (await edit.isVisible()) await edit.click();
  const second = cards.nth(1);
  await second.getByRole('button').first().click();
  await expect(second.getByRole('button').first()).toHaveAttribute('aria-expanded', 'true');
  await expect(cards.first().getByRole('button').first()).toHaveAttribute('aria-expanded', 'false');
  await expect(second.getByRole('list').first()).toBeVisible();
  await audit(page, testInfo, 'second-card-open');
});

test('active journey bar on home and results has no axe findings and restores keyboard focus', async ({ page }, testInfo) => {
  const saved = await startJourney(page);
  await page.clock.setFixedTime(saved.itinerary.departureMs - 2 * 3600_000);
  await page.goto('/');
  await expect(journeyBar(page)).toBeVisible();
  await expect(journeyHeading(page)).toHaveCount(0);
  await audit(page, testInfo, 'journey-bar-home');
  await page.goto(searchLink());
  await results(page);
  await expect(journeyBar(page)).toBeVisible();
  await audit(page, testInfo, 'journey-bar-results');
  await journeyBar(page).focus();
  await journeyBar(page).press('Enter');
  await expect(journeyHeading(page)).toBeFocused();
  await journeyView(page).getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('#journey-bar')).toBeFocused();
});

for (const state of ['before', 'mid-journey', 'change', 'arriving', 'arrived'] as const) {
  test(`active journey ${state} has no axe findings at any impact`, async ({ page }, testInfo) => {
    const saved = await startJourney(page);
    const first = saved.itinerary.legs[0]!;
    expect(first.kind).toBe('transit');
    if (first.kind !== 'transit') throw new Error('A real journey must begin with a ride');
    const now = state === 'before' ? first.board.time.scheduledMs - 10 * 60_000
      : state === 'mid-journey' ? first.board.time.scheduledMs + 1000
      : state === 'change' ? first.alight.time.scheduledMs + 1000
      : saved.itinerary.arrivalMs + (state === 'arrived' ? 60_000 : -4 * 60_000);
    await journeyAt(page, now);
    const view = journeyView(page);
    if (state === 'mid-journey') {
      await view.getByRole('button', { name: "I'm on this train", exact: true }).click();
      await expect(view.getByRole('status')).toContainText('On board · due at');
    } else if (state === 'change') {
      await expect(view.getByText(`Step 2 of ${saved.itinerary.legs.length}`, { exact: true })).toBeVisible();
      await expect(view.getByRole('status')).toContainText('Next train leaves');
    } else if (state === 'arriving' || state === 'arrived') {
      await expect(view.getByRole('heading', { level: 2, name: /^Arriving / })).toBeVisible();
      await expect(view.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
    } else {
      await expect(view.getByText('First step', { exact: true })).toBeVisible();
      const current = view.getByRole('listitem').filter({ has: page.getByText('Current step:', { exact: true }) });
      await expect(current).toHaveAttribute('aria-current', 'step');
      await expect(current.getByText('Now', { exact: true })).toBeVisible();
      await expect(current.locator('.rr-rail-draw')).toHaveCSS('width', '6px');
      await expect(current.locator('.rr-rail-draw')).not.toHaveCSS('box-shadow', 'none');
    }
    await audit(page, testInfo, `journey-${state}`);
  });
}

/** The one allowed synthetic disruption is a saved snapshot derived from a real selected trip. */
function disruptedJourney(saved: SavedJourneyV1): SavedJourneyV1 {
  const copy = structuredClone(saved);
  const it = structuredClone(saved.itinerary);
  const first = it.legs[0]!;
  const change = it.legs[1]!;
  const next = it.legs[2]!;
  if (first.kind !== 'transit' || change.kind !== 'transfer' || next.kind !== 'transit') {
    throw new Error('The axe disruption needs the real connecting journey');
  }
  expect(change.requiredSec, 'The real change has an extra margin beyond its walk').toBeGreaterThan(change.walkSec);
  const availableSec = change.walkSec + Math.floor((change.requiredSec - change.walkSec) / 2);
  const delayedArrival = next.board.time.scheduledMs - availableSec * 1000;
  expect(delayedArrival).toBeGreaterThan(first.alight.time.scheduledMs);
  first.alight.time = { ...first.alight.time, predictedMs: delayedArrival, source: 'live', observedAtMs: saved.startedAtMs };
  const connections: TrackResult['connections'] = [];
  for (const [i, leg] of it.legs.entries()) {
    if (leg.kind !== 'transfer') continue;
    const prev = it.legs[i - 1]!;
    const following = it.legs[i + 1]!;
    if (prev.kind !== 'transit' || following.kind !== 'transit') throw new Error('Malformed real journey');
    leg.availableSec = ((following.board.time.predictedMs ?? following.board.time.scheduledMs)
      - (prev.alight.time.predictedMs ?? prev.alight.time.scheduledMs)) / 1000;
    connections.push({ leg: i, availableSec: leg.availableSec, requiredSec: leg.requiredSec,
      state: leg.availableSec >= leg.requiredSec ? 'ok' : leg.availableSec >= leg.walkSec ? 'at-risk' : 'likely-missed' });
  }
  it.minSpareSec = Math.min(...connections.map((c) => c.availableSec - c.requiredSec));
  copy.lastLive = {
    atMs: saved.startedAtMs,
    result: { itinerary: it, connections, legs: it.legs.map((leg, i) => leg.kind === 'transfer' ? null : {
      status: i === it.legs.length - 1 ? 'canceled' : i === 0 ? 'live' : 'scheduled', matchedBy: 'trip',
    }) },
    live: [{ feed: `hblr-board-${first.board.stopId}`, ok: true, stale: false, matched: 1, observedAtMs: saved.startedAtMs }],
  };
  return copy;
}

test('saved at-risk change and later cancellation have no axe findings', async ({ page, context }, testInfo) => {
  const saved = await startJourney(page);
  const snapshot = disruptedJourney(saved);
  // A real second tab writes the allowed rr-journey snapshot. Its storage event restores the
  // view without an offline reload/cache dependency; offline tracking retains the saved copy.
  const writer = await context.newPage();
  try {
    await writer.goto('/about');
    await context.setOffline(true);
    await expect(page.getByText('Offline · scheduled times only.', { exact: true })).toBeVisible();
    await writer.evaluate((value) => localStorage.setItem('rr-journey', JSON.stringify(value)), snapshot);
    const view = journeyView(page);
    await expect(view.getByText(/^At risk: /).first()).toBeVisible();
    await expect(view.getByText(/(?:Train .+|This train) is cancelled/).first()).toBeVisible();
    expect((await savedJourney(page)).lastLive?.result.legs.at(-1)?.status).toBe('canceled');
    await audit(page, testInfo, 'journey-disruption');
  } finally { await writer.close(); }
});

test('End this journey confirmation has no axe findings', async ({ page }, testInfo) => {
  await startJourney(page);
  await journeyView(page).getByRole('button', { name: 'End journey', exact: true }).click();
  const confirm = journeyView(page).getByRole('group', { name: 'End journey', exact: true });
  await expect(confirm).toContainText('End this journey?');
  await expect(confirm.getByRole('button', { name: 'End journey', exact: true })).toBeFocused();
  await audit(page, testInfo, 'journey-end-confirm');
});

test('replace journey confirmation has no axe findings', async ({ page }, testInfo) => {
  await startJourney(page);
  await page.goto(searchLink(stationId('Elizabeth'), 'ny-penn'));
  const card = await expandFirst(page);
  await card.getByRole('button', { name: 'Start journey', exact: true }).click();
  const confirm = card.getByRole('group', { name: 'Start journey', exact: true });
  await expect(confirm).toContainText('Replace your journey to Bellmore?');
  await expect(confirm.getByRole('button', { name: 'Start journey', exact: true })).toBeFocused();
  await audit(page, testInfo, 'journey-replace-confirm');
});

test('requested Other ways section has no axe findings', async ({ page }, testInfo) => {
  const saved = await startJourney(page);
  await journeyAt(page, saved.itinerary.departureMs + 1000);
  await journeyView(page).getByRole('button', { name: 'Find another way', exact: true }).click();
  const alternatives = journeyView(page).getByRole('region', { name: /^Other ways from / });
  await expect(alternatives.getByRole('heading', { name: /^Other ways from / })).toBeVisible();
  await expect(alternatives).toHaveAttribute('aria-busy', 'false');
  await expect(alternatives.getByRole('article').first().or(alternatives.getByText(/^No rail connection found from /))).toBeVisible();
  expect((await savedJourney(page)).id).toBe(saved.id);
  await audit(page, testInfo, 'journey-alternatives');
});
