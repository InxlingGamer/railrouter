import journeys from './journeys.json' with { type: 'json' };
import { addDays, nextDate, nyDate, wallCandidates } from './time.ts';

export const ORIGIN = 'https://railrouter.app';
export interface Journey { from: string; to: string; why: string }
export interface Search {
  id: string;
  journey: Journey;
  slot: string;
  mode: 'depart' | 'arrive';
  date: string;
  time: string;
  fold: 1 | 2;
  atMs: number;
  url: string;
  expectNoService: boolean;
}

/** US clocks fall back on the first Sunday of November: the next one on or after `today`. */
function nextFallBack(today: string): string {
  const sunday = (year: number) => addDays(`${year}-11-01`, (7 - new Date(`${year}-11-01T12:00:00Z`).getUTCDay()) % 7);
  const year = Number(today.slice(0, 4));
  return sunday(year) >= today ? sunday(year) : sunday(year + 1);
}

export function searches(nowMs: number): Search[] {
  const today = nyDate(nowMs);
  const weekday = nextDate(today, false);
  const weekend = nextDate(today, true);
  const fallBack = nextFallBack(today);
  const slots = [
    { name: 'weekday-am', date: weekday, time: '08:00', mode: 'depart' },
    { name: 'weekday-midday', date: weekday, time: '12:00', mode: 'depart' },
    { name: 'weekend-afternoon', date: weekend, time: '15:00', mode: 'depart' },
    { name: 'late-night', date: weekday, time: '01:30', mode: 'depart' },
    { name: 'arrive-weekday', date: weekday, time: '09:00', mode: 'arrive' },
    { name: `dst-${fallBack}`, date: fallBack, time: '01:30', mode: 'depart' },
  ] as const;
  return journeys.flatMap((journey, index) => {
    const selected = [index % 6, (index + 2) % 6, (index + 4) % 6];
    if (index >= journeys.length - 2 && !selected.includes(3)) selected[0] = 3;
    return selected.map((slotIndex) => {
      const slot = slots[slotIndex]!;
      const fold = slotIndex === 5 && index % 4 === 3 ? 2 : 1;
      const minute = Number(slot.time.slice(0, 2)) * 60 + Number(slot.time.slice(3));
      const instants = wallCandidates(slot.date, minute);
      const params = new URLSearchParams({ from: journey.from, to: journey.to, mode: slot.mode, at: `${slot.date}T${slot.time}` });
      if (fold === 2) params.set('fold', '2');
      return {
        id: `${String(index + 1).padStart(2, '0')}-${slot.name}`, journey, slot: slot.name,
        mode: slot.mode, date: slot.date, time: slot.time, fold, atMs: instants[fold - 1]!,
        url: `${ORIGIN}/?${params}`, expectNoService: index >= journeys.length - 2 && slotIndex === 3,
      };
    });
  });
}

export interface Manifest {
  generation: string;
  stations: string;
  coverage: Record<string, { first: string; last: string }>;
  days: Record<string, Record<string, { feedId: string; coverage: string }>>;
}
export interface Station { id: string; name: string; agencies: string[] }

export function skipReason(search: Search, manifest: Manifest, stations: Station[]): string | undefined {
  const date = search.date.replaceAll('-', '');
  const day = manifest.days[date];
  const endpoints = stations.filter((s) => s.id === search.journey.from || s.id === search.journey.to);
  const required = [...new Set(endpoints.flatMap((s) => s.agencies.length === 1 ? s.agencies : []))];
  for (const agency of required) {
    // HBLR's static bundles use the NJT GTFS feed, not the short-lived HBLR board feed.
    const feed = day?.[agency]?.feedId ?? ({ 'njt-rail': 'njt-rail-api', 'njt-hblr': 'njt-rail' }[agency] ?? agency);
    const bounds = manifest.coverage[feed];
    if (!bounds || date < bounds.first || date > bounds.last) return `Outside published coverage for ${agency} (${feed})`;
    if (!day?.[agency] || day[agency].coverage === 'none') return `No built timetable for ${agency} on ${search.date}`;
  }
  if (!day) return `Date ${search.date} is not in production manifest.days`;
  return undefined;
}
