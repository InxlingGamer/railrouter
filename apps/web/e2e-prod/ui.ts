import type { Locator, Page } from '@playwright/test';
import type { Search } from './plan';
import { addDays, clocks, durationMinutes, nyDate, wallCandidates } from './time.ts';

export interface Finding { invariant: string; detail: string; card?: number }
export interface Card {
  text: string;
  clockText: string;
  departure: string | null;
  arrival: string | null;
  dayText: string;
  duration: string;
  durationMin: number | null;
  pills: { name: string; text: string }[];
  transfers: number | null;
  walkingMin: number;
  connection: string | null;
  provenance: string | null;
  fare: string | null;
  fareLabel: string | null;
  departureMs?: number;
  arrivalMs?: number;
}
export interface Timeline {
  text: string;
  /** The timeline without agency alert text, which may quote the agency (e.g. "cross-honored on the 126 bus"). */
  railText: string;
  times: string[];
  connectionsMin: number[];
  /** Each change's label (lib/transfer-label.ts) with its "N min to connect"; same order as connectionsMin. */
  connections: Connection[];
  agencies: string[];
  fare: string | null;
}

export interface Connection { label: string; minutes: number }

/** The suite searches with default settings (plan.ts sets no `wx`): 2 extra minutes on walks. */
const DEFAULT_WALK_EXTRA_MIN = 2;

/**
 * Smallest "N min to connect" README rule 2 (ADR-008) allows for a change, read from its label;
 * undefined when the label isn't one transferLabel writes. PATH 33rd St <-> Penn Station (walk +
 * 5 min) is not checked: the label alone doesn't say where the walk starts.
 */
export function minimumConnection(label: string): number | undefined {
  if (label === 'Change trains here') return 5; // Same stop: 300 s.
  const walk = /^Walk ~(\d+) min to \S/.exec(label);
  // The walk and the time to connect are rounded to whole minutes separately: allow 1 minute.
  if (walk) return Number(walk[1]) + DEFAULT_WALK_EXTRA_MIN - 1;
  if (/^Change to \S/.test(label)) return DEFAULT_WALK_EXTRA_MIN; // Another stop, no walking time.
  return undefined;
}

/** Selectors deliberately follow ItineraryCard markup; never access React/worker data. */
export async function readCard(article: Locator): Promise<Card> {
  const header = article.locator(':scope > div > button'); // Inside the card's rim wrapper.
  const text = await header.innerText();
  const clockRow = header.locator(':scope > div').filter({ hasText: '→' });
  const clockText = await clockRow.locator(':scope > div').first().innerText();
  const duration = await clockRow.locator(':scope > div').last().innerText();
  const parsedClocks = clocks(clockText);
  const pills = await header.locator('span[title]:not([aria-label])').evaluateAll((els) => els.map((el) => ({
    name: el.getAttribute('title') ?? '', text: (el as HTMLElement).innerText,
  })));
  const fare = header.locator('[aria-label^="Estimated fare"]');
  return {
    text, clockText, departure: parsedClocks[0]?.text ?? null, arrival: parsedClocks[1]?.text ?? null,
    dayText: text.split('\n').map((s) => s.trim()).find((s) => /^(Tomorrow|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),? [A-Z][a-z]{2} \d{1,2})$/.test(s)) ?? '',
    duration, durationMin: durationMinutes(duration), pills,
    transfers: /\bDirect\b/.test(text) ? 0 : Number(/\b(\d+) transfers?\b/.exec(text)?.[1] ?? NaN),
    walkingMin: Number(/\b(\d+) min walking\b/.exec(text)?.[1] ?? 0),
    connection: /\b(Comfortable|OK|Tight) connection\b/.exec(text)?.[1] ?? null,
    provenance: /\b(Scheduled times|Live times)\b/.exec(text)?.[1] ?? null,
    fare: await fare.count() ? await fare.innerText() : null,
    fareLabel: await fare.count() ? await fare.getAttribute('aria-label') : null,
  };
}

function departureDate(card: Card, search: Search, nowMs: number): string {
  if (card.dayText === 'Tomorrow') return addDays(nyDate(nowMs), 1);
  if (!card.dayText) return search.date < nyDate(nowMs) ? search.date : nyDate(nowMs);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const match = /([A-Z][a-z]{2}) (\d{1,2})$/.exec(card.dayText)!;
  const suffix = `-${String(monthNames.indexOf(match[1]!) + 1).padStart(2, '0')}-${match[2]!.padStart(2, '0')}`;
  const year = Number(search.date.slice(0, 4));
  return [year - 1, year, year + 1].map((y) => `${y}${suffix}`).sort((a, b) =>
    Math.abs(Date.parse(a) - Date.parse(search.date)) - Math.abs(Date.parse(b) - Date.parse(search.date)))[0]!;
}

export function checkCard(card: Card, search: Search, index: number, nowMs: number): Finding[] {
  const findings: Finding[] = [];
  const fail = (invariant: string, detail: string) => findings.push({ invariant, detail, card: index + 1 });
  if (!card.provenance) fail('provenance', 'Missing Scheduled times / Live times tag (README rule 4)');
  if (!card.pills.length) fail('line-pills', 'No transit line pills rendered');
  // ItineraryCard maps transitLegs; engine/itinerary.ts counts transits.length - 1.
  // Transfer/walk-only legs have no pills, so this identity remains valid for connecting walks.
  if (!Number.isFinite(card.transfers) || card.transfers !== card.pills.length - 1) {
    fail('transfer-count', `${card.transfers} transfers but ${card.pills.length} transit pills`);
  }
  if (card.transfers !== null && card.transfers > 0 && !card.connection) fail('connection-label', 'Missing Comfortable / OK / Tight connection label');
  if (/\bbus\b/i.test(card.text) || card.pills.some((p) => /\bbus\b/i.test(p.name))) fail('rail-only', 'Rendered card contains bus (README rule 1)');
  const pair = clocks(card.clockText);
  if (pair.length !== 2 || card.durationMin === null) {
    fail('clock-format', `Cannot parse the two clocks or duration: ${card.clockText} / ${card.duration}`);
    return findings;
  }
  const date = departureDate(card, search, nowMs);
  const departures = wallCandidates(date, pair[0]!.minute, pair[0]!.zone);
  const arrivals = [0, 1, 2].flatMap((d) => wallCandidates(addDays(date, d), pair[1]!.minute, pair[1]!.zone));
  const candidates = departures.flatMap((dep) => arrivals.map((arr) => ({ dep, arr })));
  // format.ts: floor departure, ceil arrival, round duration; <= 2 min display tolerance.
  const consistent = candidates.filter(({ dep, arr }) => arr > dep && Math.abs((arr - dep) / 60_000 - card.durationMin!) <= 2);
  if (!consistent.length) {
    fail('arrival-after-departure', `No positive elapsed time agrees with the rendered clocks and ${card.duration} (including midnight / DST)`);
    fail('duration-consistency', `Clocks ${card.clockText}, departure date ${date}, duration ${card.duration}`);
    return findings;
  }
  const best = consistent.sort((a, b) => Math.abs((a.arr - a.dep) / 60_000 - card.durationMin!) - Math.abs((b.arr - b.dep) / 60_000 - card.durationMin!))[0]!;
  card.departureMs = best.dep;
  card.arrivalMs = best.arr;
  if (search.mode === 'depart' && best.dep < search.atMs) fail('depart-bound', `${card.departure} is before requested ${search.date} ${search.time} (fold ${search.fold})`);
  if (search.mode === 'arrive' && best.arr > search.atMs) fail('arrive-bound', `${card.arrival} is after requested ${search.date} ${search.time} (fold ${search.fold})`);
  return findings;
}

/** Text of an element without the agency's alert text (AlertNote, never expanded here): the app's own words only. */
export function withoutAlerts(el: Element): string {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.rr-alert-clamp').forEach((node) => node.remove());
  return clone.innerText ?? clone.textContent ?? '';
}

export async function readTimeline(first: Locator): Promise<Timeline> {
  const toggle = first.locator(':scope > div > button');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  const list = first.locator('ol'); // A card's only ordered list: its timeline.
  await list.waitFor({ state: 'visible', timeout: 5_000 });
  const times = await list.locator(':scope > li > div.tabular').evaluateAll((els) => els.map((el) => {
    // LiveClock's struck timetable is not the effective time a rider connects on.
    const clone = el.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.line-through').forEach((node) => node.remove());
    return clone.textContent?.trim() ?? '';
  }));
  const text = await list.innerText();
  const railText = await list.evaluate(withoutAlerts);
  // TransferStep items are the ones without a clock column.
  const connections = await list.locator(':scope > li:not(:has(> div.tabular))').evaluateAll((els) => els.flatMap((el) => {
    const wait = /(\d+) min to connect/.exec(el.textContent ?? '');
    if (!wait) return [];
    return [{ label: el.querySelector('span.min-w-0.flex-1')?.textContent?.trim() ?? '', minutes: Number(wait[1]) }];
  }));
  const fare = first.getByRole('region', { name: /^Fare estimate/ });
  return {
    text, railText, times, connectionsMin: connections.map((c) => c.minutes), connections,
    agencies: [...new Set(text.split('\n').map((s) => s.trim()).filter((s) => ['NJT', 'HBLR', 'PATH', 'LIRR', 'SUBWAY'].includes(s)))],
    fare: await fare.count() ? await fare.innerText() : null,
  };
}

export function checkTimeline(timeline: Timeline, first: Card, search: Search): Finding[] {
  const findings: Finding[] = [];
  const fail = (invariant: string, detail: string) => findings.push({ invariant, detail, card: 1 });
  for (const { label, minutes } of timeline.connections) {
    const minimum = minimumConnection(label);
    if (minimum === undefined) fail('transfer-label', `Cannot read the change "${label}" (${minutes} min to connect)`);
    else if (minutes < minimum) fail('transfer-floor', `${minutes} min to connect for "${label}"; README rule 2 requires >= ${minimum}`);
  }
  if (first.transfers !== null && first.transfers > 0 && !timeline.connectionsMin.length) fail('transfer-floor', 'Connecting itinerary has no rendered min to connect values');
  if (timeline.times.length !== first.pills.length * 2) fail('timeline-clock-format', `${timeline.times.length} ride clocks for ${first.pills.length} pills`);
  if (/\bbus\b/i.test(timeline.railText)) fail('rail-only', 'Expanded timeline contains bus (outside agency alerts)');
  if (first.departureMs === undefined || first.arrivalMs === undefined) return findings;
  const base = nyDate(first.departureMs);
  let previous = first.departureMs;
  for (const text of timeline.times) {
    const clock = clocks(text);
    if (clock.length !== 1) { fail('timeline-clock-format', `Cannot parse effective clock: ${text}`); continue; }
    const c = clock[0]!;
    const candidates = [0, 1, 2].flatMap((d) => wallCandidates(addDays(base, d), c.minute, c.zone));
    // A midnight rollover is permitted only inside the summary's actual elapsed interval.
    const next = candidates.find((ms) => ms >= previous && ms <= first.arrivalMs!);
    if (next === undefined) fail('timeline-order', `${text} cannot follow ${new Date(previous).toISOString()} within this card's journey (${search.id})`);
    else previous = next;
  }
  return findings;
}

export async function terminalState(page: Page): Promise<'cards' | 'no-service' | 'error' | 'unavailable'> {
  const cards = page.getByRole('article').first();
  const noService = page.getByText('No rail connection found', { exact: true });
  const unavailable = page.getByText(/Timetable not available for this date|This day isn't saved for offline use/).first();
  const error = page.getByText(/Couldn't|Something went wrong|Search failed:|timetables were just updated/).first();
  await cards.or(noService).or(unavailable).or(error).first().waitFor({ state: 'visible', timeout: 20_000 });
  if (await error.isVisible()) return 'error';
  if (await unavailable.isVisible()) return 'unavailable';
  return await cards.isVisible() ? 'cards' : 'no-service';
}
