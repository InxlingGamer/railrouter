import type { Itinerary } from "@railrouter/core";

export interface RankOptions {
  /** "Most comfortable" considers itineraries arriving within this many seconds of the fastest. */
  comfortWindowSec: number;
  limit: number;
}

export const MIN_COMFORT_SPARE_SEC = 300;

export const DEFAULT_RANK: RankOptions = { comfortWindowSec: 20 * 60, limit: 8 };

const compare = (a: Itinerary, b: Itinerary) =>
  a.arrivalMs - b.arrivalMs || a.transfers - b.transfers || b.minSpareSec - a.minSpareSec || a.walkSec - b.walkSec || b.departureMs - a.departureMs;

/** a dominates b: leaves no earlier, arrives no later, no more transfers, no less spare — and differs. */
function dominates(a: Itinerary, b: Itinerary): boolean {
  const ge = a.departureMs >= b.departureMs && a.arrivalMs <= b.arrivalMs && a.transfers <= b.transfers && a.minSpareSec >= b.minSpareSec;
  const strict = a.departureMs > b.departureMs || a.arrivalMs < b.arrivalMs || a.transfers < b.transfers || a.minSpareSec > b.minSpareSec;
  return ge && strict;
}

/**
 * Deduplicate by exact trip instances (ADR-003 #16), drop dominated options, order by earliest
 * arrival, and attach labels only to itineraries that genuinely hold them.
 */
export function rankItineraries(input: Itinerary[], opts: RankOptions = DEFAULT_RANK, latestDepartureFirst = false): Itinerary[] {
  const unique = new Map<string, Itinerary>();
  for (const it of input) if (!unique.has(it.key)) unique.set(it.key, { ...it, labels: [] });
  const all = [...unique.values()];
  const kept = all.filter((b) => !all.some((a) => a !== b && dominates(a, b))).sort(compare);
  if (kept.length === 0) return [];

  const fastest = kept[0]!;
  fastest.labels.push("fastest");

  const minTransfers = Math.min(...kept.map((i) => i.transfers));
  kept.find((i) => i.transfers === minTransfers)!.labels.push("fewest-transfers");

  // "Most comfortable" must mean something: the largest connection margin among options arriving
  // within the comfort window, and only if that margin is genuinely generous (≥ 5 min spare or no
  // transfers at all). Otherwise no option gets the label.
  const comfortable = kept
    .filter((i) => i.arrivalMs - fastest.arrivalMs <= opts.comfortWindowSec * 1000)
    .reduce((best, i) => (i.minSpareSec > best.minSpareSec ? i : best));
  if (comfortable.minSpareSec >= MIN_COMFORT_SPARE_SEC) comfortable.labels.push("most-comfortable");

  // Arrive-by: the latest departure that still makes it comes first, and is what the limit keeps.
  const ordered = latestDepartureFirst ? [...kept].sort((a, b) => b.departureMs - a.departureMs || a.arrivalMs - b.arrivalMs) : kept;
  // Never cut a labeled option just because it ranks below the limit.
  return ordered.filter((it, i) => i < opts.limit || it.labels.length > 0);
}
