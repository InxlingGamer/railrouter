import {
  AGENCY_IDS,
  addDays,
  localDateOf,
  serviceDayOriginMs,
  type AgencyId,
  type Itinerary,
  type Network,
  type PlanQuery,
  type PlanResult,
  type ServiceDayTimetable,
} from "@railrouter/core";
import { toItinerary } from "./itinerary.ts";
import { Raptor } from "./raptor.ts";
import { DEFAULT_RANK, rankItineraries, type RankOptions } from "./rank.ts";
import { buildSearchTimetable } from "./search-timetable.ts";
import { applyOverrides, type TripOverride } from "./overlay.ts";
import { transferRequiredSec } from "./walk-extra.ts";

export interface PlanContext {
  network: Network;
  /** Merged (all agencies) timetables keyed by service date; must include D−1, D and D+1 where available. */
  days: Map<string, ServiceDayTimetable>;
  /** Agencies whose timetable is missing per date (from the manifest's coverage). */
  missing: { agency: AgencyId; date: string }[];
  /** Independent validator; itineraries with violations are rejected (never shown). */
  validate?: (itinerary: Itinerary, days: ServiceDayTimetable[]) => string[];
  /** Realtime changes to apply before routing (delays, cancellations, skipped stops). */
  overrides?: TripOverride[];
  rank?: RankOptions;
}

/** Dates whose trips can appear in a search around `date` (overnight trips from D−1, long trips into D+1). */
/** Previous-day trips run at most this far past midnight (latest feed time seen: 28:27). */
const OVERNIGHT_TAIL_MS = 6 * 3600_000;
/** Generous upper bound on a single journey's duration, for next-day relevance. */
const MAX_TRIP_MS = 6 * 3600_000;
/** Arrive-by widens its departure lookback (window, ×2, ×4…) up to this, until something is found. */
const MAX_ARRIVE_BY_LOOKBACK_SEC = 8 * 3600;

export function searchDates(date: string): string[] {
  return [addDays(date, -1), date, addDays(date, 1)];
}

export function plan(ctx: PlanContext, query: PlanQuery): PlanResult {
  const { network } = ctx;
  const ids = new Map(network.stops.map((s, i) => [s.id, i]));
  const resolve = (list: string[]) => list.map((id) => ids.get(id)).filter((i): i is number => i !== undefined);
  const origins = resolve(query.originStops);
  const destinations = resolve(query.destinationStops);
  if (query.bufferSec < 0) throw new Error("bufferSec cannot lower the transfer minimum");
  if ((query.departAfterMs === undefined) === (query.arriveByMs === undefined)) throw new Error("Specify exactly one of departAfterMs / arriveByMs");

  const pivotMs = query.departAfterMs ?? query.arriveByMs!;
  const anchorDate = localDateOf(pivotMs);
  const dates = searchDates(anchorDate);
  if (query.arriveByMs !== undefined) dates.unshift(addDays(anchorDate, -2));
  const days = dates.map((d) => ctx.days.get(d)).filter((d): d is ServiceDayTimetable => d !== undefined);
  if (origins.length === 0 || destinations.length === 0 || days.length === 0) return emptyResult(ctx, query, anchorDate, query.windowSec, []);

  const walkExtraSec = query.walkExtraSec ?? network.walkSlackSec ?? 0;
  if (walkExtraSec < 0) throw new Error("walkExtraSec cannot be negative");
  const scheduled = buildSearchTimetable(network, days, anchorDate, query.maxWalkSec, walkExtraSec);
  let overrides = ctx.overrides ?? [];
  let tt = overrides.length ? applyOverrides(scheduled, overrides).tt : scheduled;
  let raptor = new Raptor(tt, network.stops.length);
  const toSec = (ms: number) => Math.floor((ms - scheduled.anchorOriginMs) / 1000);

  // Cheapest (lowest requirement, then shortest walk) edge per stop pair, for itinerary polishing.
  const edge = new Map<number, { index: number; walkSec: number; requiredSec: number }>();
  const nStops = network.stops.length;
  network.transfers.forEach((t, index) => {
    if (query.maxWalkSec !== undefined && t.from !== t.to && t.walkSec > query.maxWalkSec) return;
    const key = t.from * nStops + t.to;
    const requiredSec = transferRequiredSec(t, network, walkExtraSec);
    const cur = edge.get(key);
    if (!cur || requiredSec < cur.requiredSec || (requiredSec === cur.requiredSec && t.walkSec < cur.walkSec)) edge.set(key, { index, walkSec: t.walkSec, requiredSec });
  });
  const transferWalk = (from: number, to: number) => edge.get(from * nStops + to);

  const itineraries: Itinerary[] = [];
  const rejected: PlanResult["rejected"] = [];
  const route = (fromSec: number, toSecExcl: number, latestArrivalSec?: number) => {
    itineraries.length = 0;
    rejected.length = 0;
    const journeys = raptor.range({
      origins,
      destinations,
      fromSec,
      toSec: toSecExcl,
      maxLegs: query.maxTransfers + 1,
      bufferSec: query.bufferSec,
      ...(latestArrivalSec !== undefined ? { latestArrivalSec } : {}),
    });
    for (const raw of journeys) {
      if (latestArrivalSec !== undefined && raw.arrivalSec > latestArrivalSec) continue;
      const j = raptor.polish(raw, query.bufferSec, transferWalk);
      const it = toItinerary(j, tt, network, query.bufferSec, walkExtraSec);
      const violations = ctx.validate?.(it, days) ?? [];
      if (violations.length) rejected.push({ itinerary: it, violations });
      else itineraries.push(it);
    }
  };

  const search = () => {
    let lookback = query.windowSec;
    if (query.departAfterMs !== undefined) {
      route(toSec(query.departAfterMs), toSec(query.departAfterMs) + query.windowSec);
      return lookback;
    }
    // Arrive-by: the window is only where departures are looked for first. A journey that has to
    // leave earlier (long trip, sparse service) is still a valid answer, so widen until one is found.
    const deadline = toSec(query.arriveByMs!);
    for (;;) {
      route(deadline - lookback, deadline, deadline);
      if (itineraries.length > 0 || lookback >= MAX_ARRIVE_BY_LOOKBACK_SEC) return lookback;
      lookback = Math.min(lookback * 2, MAX_ARRIVE_BY_LOOKBACK_SEC);
    }
  };

  let lookbackSec = search();
  // Estimates (PATH/HBLR countdowns) may never rescue a connection (ADR-004 #3), which only the
  // validator checks; the router may already have pruned the legal alternative for it (C7 H2).
  // Re-route with those trips on their schedule until nothing estimate-based is rejected.
  for (let attempt = 0; attempt < 3; attempt++) {
    const suspect = new Set<string>();
    for (const r of rejected) {
      for (const leg of r.itinerary.legs) {
        if (leg.kind === "transit" && [leg.board, ...leg.intermediate, leg.alight].some((e) => e.time.source === "live-estimate")) suspect.add(`${leg.tripId}@${leg.serviceDate}`);
      }
    }
    const kept = overrides.filter((o) => o.source !== "live-estimate" || !suspect.has(`${o.tripId}@${o.serviceDate}`));
    if (kept.length === overrides.length) break;
    overrides = kept;
    tt = overrides.length ? applyOverrides(scheduled, overrides).tt : scheduled;
    raptor = new Raptor(tt, network.stops.length);
    lookbackSec = search();
  }

  const ranked = rankItineraries(itineraries, ctx.rank ?? DEFAULT_RANK, query.arriveByMs !== undefined);
  const empty = emptyResult(ctx, query, anchorDate, lookbackSec, rejected);
  if (ranked.length === 0) return empty;
  return { status: { kind: "ok" }, missingTimetables: empty.missingTimetables, itineraries: ranked, rejected };
}

/** The no-result answer, naming the timetables that were missing for the span actually searched. */
function emptyResult(ctx: PlanContext, query: PlanQuery, anchorDate: string, lookbackSec: number, rejected: PlanResult["rejected"]): PlanResult {
  // Only dates that can actually contribute trips matter: the previous service day only runs
  // into the early morning (GTFS times up to ~28:30), the next one only matters near midnight.
  const startMs = query.departAfterMs ?? query.arriveByMs! - lookbackSec * 1000;
  const endMs = (query.departAfterMs ?? query.arriveByMs!) + (query.departAfterMs !== undefined ? query.windowSec * 1000 + MAX_TRIP_MS : 0);
  const relevant = new Set([anchorDate]);
  const anchorMs = serviceDayOriginMs(anchorDate);
  if (startMs < anchorMs + OVERNIGHT_TAIL_MS) relevant.add(addDays(anchorDate, -1));
  if (startMs < serviceDayOriginMs(addDays(anchorDate, -1)) + OVERNIGHT_TAIL_MS) relevant.add(addDays(anchorDate, -2));
  if (endMs >= serviceDayOriginMs(addDays(anchorDate, 1))) relevant.add(addDays(anchorDate, 1));
  const missing = ctx.missing.filter((m) => relevant.has(m.date));
  // A relevant date with no timetable at all (outside the built range) is missing for every agency.
  for (const d of relevant) if (!ctx.days.has(d)) for (const agency of AGENCY_IDS) if (!missing.some((m) => m.agency === agency && m.date === d)) missing.push({ agency, date: d });
  return {
    status: missing.length ? { kind: "timetable-unavailable", agencies: [...new Set(missing.map((m) => m.agency))], dates: [...new Set(missing.map((m) => m.date))] } : { kind: "no-service" },
    missingTimetables: missing,
    itineraries: [],
    rejected,
  };
}
