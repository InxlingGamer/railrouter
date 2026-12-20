import { AGENCY_IDS, type Itinerary, type Network, type ServiceDayTimetable, type StopEvent, type TransitLeg } from "@railrouter/core";
import { itineraryEvents } from "./itinerary.ts";
import { applyOverrides, type TripOverride } from "./overlay.ts";
import { buildSearchTimetable, type SearchPattern, type SearchTimetable } from "./search-timetable.ts";
import type { TrackConnection, TrackLeg, TrackResult } from "./track-types.ts";

export interface TrackContext {
  network: Network;
  days: Map<string, ServiceDayTimetable>;
  overrides: TripOverride[];
}

interface Ride { p: SearchPattern; t: number; id: string }
function rides(tt: SearchTimetable): Ride[] {
  return tt.patterns.flatMap((p) => [...p.source.trips].map((trip, t) => ({ p, t, id: tt.days[p.day]!.trips[trip]!.id })));
}
const effective = (event: StopEvent) => event.time.predictedMs ?? event.time.scheduledMs;
const scheduled = (event: StopEvent): StopEvent => ({ ...event, time: { scheduledMs: event.time.scheduledMs, source: "scheduled" } });
function position(tt: SearchTimetable, ride: Ride, event: StopEvent): number {
  return [...ride.p.stops].findIndex((stop, i) => tt.stopIds[stop] === event.stopId && ride.p.source.sequences[i] === event.stopSequence);
}

/** Re-read exact saved rides without searching, changing identities, or losing disrupted legs. */
export function trackItinerary(saved: Itinerary, ctx: TrackContext): TrackResult {
  const transits = saved.legs.filter((leg): leg is TransitLeg => leg.kind === "transit");
  for (const leg of transits) {
    if (!AGENCY_IDS.includes(leg.agency) || !["rail", "lightrail", "subway"].includes(leg.mode) || /\(bus\)|\bshuttle bus|\bbus (replacement|service|substitution)|\breplacement bus|\bbuses\b/i.test(leg.headsign)) throw new Error("Cannot track a non-rail journey");
  }
  if (!transits.length) throw new Error("Cannot track a journey without rides");
  const dates = [...new Set(transits.map((leg) => leg.serviceDate))].sort();
  const tt = buildSearchTimetable(ctx.network, dates.flatMap((date) => ctx.days.has(date) ? [ctx.days.get(date)!] : []), dates[0]!);
  const overlaid = ctx.overrides.length ? applyOverrides(tt, ctx.overrides).tt : tt;
  const baseRides = rides(tt), liveRides = rides(overlaid);
  const statuses: (TrackLeg | null)[] = [];
  const legs = saved.legs.map((leg) => {
    if (leg.kind === "transfer") { statuses.push(null); return { ...leg }; }
    let match = baseRides.find((ride) => ride.id === leg.tripId && ride.p.serviceDate === leg.serviceDate);
    let matchedBy: TrackLeg["matchedBy"] = "trip";
    let board = -1, alight = -1;
    if (!match && leg.trainNumber.trim()) {
      const candidates = baseRides.flatMap((ride) => {
        const trip = tt.days[ride.p.day]!.trips[ride.p.source.trips[ride.t]!]!;
        const route = ctx.network.routes[trip.route]!;
        if (ride.p.serviceDate !== leg.serviceDate || route.agency !== leg.agency || route.id !== leg.routeId || trip.trainNumber !== leg.trainNumber) return [];
        const { event } = itineraryEvents(tt, ctx.network, ride.p, ride.t);
        const pairs = [...ride.p.stops].flatMap((stop, b) => {
          if (tt.stopIds[stop] !== leg.board.stopId || Math.abs(event(b, "dep").time.scheduledMs - leg.board.time.scheduledMs) > 60_000) return [];
          return [...ride.p.stops].flatMap((s, a) => a > b && tt.stopIds[s] === leg.alight.stopId ? [{ ride, b, a }] : []);
        });
        return pairs;
      });
      if (candidates.length === 1) {
        const candidate = candidates[0]!;
        match = candidate.ride; board = candidate.b; alight = candidate.a; matchedBy = "train-number";
      }
    }
    // Controls are meaningful even if this generation no longer contains the trip.
    const override = ctx.overrides.find((o) => o.tripId === (match?.id ?? leg.tripId) && o.serviceDate === leg.serviceDate);
    if (!match) {
      statuses.push({ status: override?.canceled ? "canceled" : "not-in-timetable" });
      const kept = override?.canceled ? { ...leg, board: scheduled(leg.board), alight: scheduled(leg.alight), intermediate: leg.intermediate.map(scheduled) } : { ...leg };
      // Alerts are re-attached from the current feeds (worker withAlerts); a withdrawn one must not linger.
      delete kept.alerts;
      return kept;
    }
    if (board < 0) board = position(tt, match, leg.board);
    if (alight < 0) alight = position(tt, match, leg.alight);
    const base = itineraryEvents(tt, ctx.network, match.p, match.t);
    const current = liveRides.find((ride) => ride.id === match.id && ride.p.serviceDate === leg.serviceDate);
    const events = current && itineraryEvents(overlaid, ctx.network, current.p, current.t);
    const bEvent = board >= 0 ? base.event(board, "dep") : scheduled(leg.board);
    const aEvent = alight >= 0 ? base.event(alight, "arr") : scheduled(leg.alight);
    const skipped = (event: StopEvent) => !!override?.stops.some((s) => s.skipped && (s.stopSequence !== undefined ? s.stopSequence === event.stopSequence : s.stopId === event.stopId));
    const b = current ? position(overlaid, current, bEvent) : -1;
    const a = current ? position(overlaid, current, aEvent) : -1;
    const skipBoard = board < 0 || skipped(bEvent) || (!!current && b < 0);
    const skipAlight = alight < 0 || skipped(aEvent) || (!!current && a < 0);
    const canceled = !!override?.canceled;
    // An estimate conflict can remove a whole overlay row; that is schedule-only, not a cancellation.
    const boardEvent = !canceled && !skipBoard && events && b >= 0 ? events.event(b, "dep") : bEvent;
    const alightEvent = !canceled && !skipAlight && events && a >= 0 ? events.event(a, "arr") : aEvent;
    const intermediate: StopEvent[] = [];
    if (!canceled && current && events) {
      const bSeq = bEvent.stopSequence, aSeq = aEvent.stopSequence;
      current.p.source.sequences.forEach((seq, pos) => { if (seq > bSeq && seq < aSeq) intermediate.push(events.event(pos, "dep")); });
    } else if (board >= 0 && alight > board) {
      for (let i = board + 1; i < alight; i++) intermediate.push(base.event(i, "dep"));
    } else intermediate.push(...leg.intermediate.map(scheduled));
    const sources = [boardEvent.time.source, alightEvent.time.source];
    statuses.push({ status: canceled ? "canceled" : skipBoard || skipAlight ? "skipped-stop" : sources.includes("live") ? "live" : sources.includes("live-estimate") ? "live-estimate" : "scheduled", matchedBy, ...(!canceled && (skipBoard || skipAlight) ? { skipped: { board: skipBoard, alight: skipAlight } } : {}) });
    const tracked: TransitLeg = { ...leg, board: { ...leg.board, time: boardEvent.time }, alight: { ...leg.alight, time: alightEvent.time }, intermediate };
    delete tracked.track;
    delete tracked.alerts;
    const track = !canceled && !skipBoard && b >= 0 ? events?.track(b) : undefined;
    if (track) tracked.track = track;
    return tracked;
  });
  const connections: TrackConnection[] = [];
  let minSpareSec = Infinity;
  legs.forEach((leg, i) => {
    if (leg.kind !== "transfer") return;
    const prev = legs[i - 1], next = legs[i + 1];
    if (prev?.kind !== "transit" || next?.kind !== "transit") throw new Error("Transfer must connect saved rides");
    leg.availableSec = (effective(next.board) - effective(prev.alight)) / 1000;
    minSpareSec = Math.min(minSpareSec, leg.availableSec - leg.requiredSec);
    connections.push({ leg: i, availableSec: leg.availableSec, requiredSec: leg.requiredSec, state: leg.availableSec >= leg.requiredSec ? "ok" : leg.availableSec >= leg.walkSec ? "at-risk" : "likely-missed" });
  });
  const first = legs[0], last = legs.at(-1);
  if (first?.kind !== "transit" || last?.kind !== "transit") throw new Error("Journey must start and end with a ride");
  return { itinerary: { ...saved, legs, departureMs: effective(first.board), arrivalMs: effective(last.alight), minSpareSec }, legs: statuses, connections };
}

/**
 * "Find another way" from a ride the rider is on, or just got off (ADR-009 #10). The search runs from
 * that ride's boarding stop at its departure time; this keeps only answers that start with the same
 * train (trip instance), so every change in them is routed and validated like any search (rule 2),
 * and staying on is an option. `alightedAt`: the rider already got off at this stop. Otherwise the
 * train must not have passed the stop where the answer gets off.
 */
export function continuesRide(it: Itinerary, ride: TransitLeg, opts: { nowMs: number; alightedAt?: string }): boolean {
  const first = it.legs[0];
  if (first?.kind !== "transit" || first.tripId !== ride.tripId || first.serviceDate !== ride.serviceDate || first.board.stopId !== ride.board.stopId) return false;
  return opts.alightedAt !== undefined ? first.alight.stopId === opts.alightedAt : effective(first.alight) >= opts.nowMs;
}
