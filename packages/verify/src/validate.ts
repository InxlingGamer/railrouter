import { canAlight, canBoard, serviceDayOriginMs } from "@railrouter/core";
import type { Itinerary, TransitLeg } from "@railrouter/core";
import type { ValidationContext } from "./context.ts";

/** Re-check public identities, occurrences and times against unshifted timetables. */
export function validateItinerary(itinerary: Itinerary, ctx: ValidationContext): string[] {
  const errors: string[] = [];
  const { legs } = itinerary;
  const transit = legs.filter((leg): leg is TransitLeg => leg.kind === "transit");
  if (!transit.length) errors.push("Structure: at least one transit leg is required");
  legs.forEach((leg, i) => {
    if (leg.kind !== (i % 2 === 0 ? "transit" : "transfer")) errors.push(`Structure: leg ${i} must alternate transit / transfer`);
  });
  if (legs.at(-1)?.kind !== "transit") errors.push("Structure: itinerary must end with transit");
  const count = legs.filter((leg) => leg.kind === "transfer").length;
  if (itinerary.transfers !== count) errors.push("Structure: transfers does not equal transfer leg count");
  if (count > ctx.query.maxTransfers || itinerary.transfers > ctx.query.maxTransfers) errors.push("Query: too many transfers");

  /** Station complexes each ride's trip still serves (alighting allowed) after the rider gets off. */
  const continuesTo = new Map<TransitLeg, Set<number>>();
  for (const leg of transit) {
    const label = `Trip ${leg.tripId} (${leg.serviceDate})`;
    const day = ctx.days.find((d) => d.date === leg.serviceDate);
    const tripIndex = day?.trips.findIndex((t) => t.id === leg.tripId) ?? -1;
    const trip = day?.trips[tripIndex];
    if (!day || !trip) { errors.push(`${label}: trip not found on service date`); continue; }
    const route = ctx.network.routes[trip.route];
    if (!route || route.id !== leg.routeId) errors.push(`${label}: route not found or routeId mismatch`);
    if (!route || !["rail", "lightrail", "subway"].includes(route.mode) || !["rail", "lightrail", "subway"].includes(leg.mode)) errors.push(`${label}: prohibited mode`);
    if (route && (route.mode !== leg.mode || route.agency !== leg.agency)) errors.push(`${label}: route mode/agency mismatch`);
    // Bus substitutions can hide on rail routes, marked only in the headsign (LIRR "… (Bus)").
    if (/\(bus\)|\bshuttle bus|\bbus (replacement|service|substitution)|\breplacement bus|\bbuses\b/i.test(trip.headsign)) errors.push(`${label}: prohibited mode (bus by headsign)`);
    const patterns = day.patterns.filter((p) => p.trips.includes(tripIndex));
    if (patterns.length !== 1) { errors.push(`${label}: expected exactly one trip pattern`); continue; }
    const p = patterns[0]!;
    if (p.route !== trip.route) errors.push(`${label}: pattern route mismatch`);
    const board = [...p.stops].findIndex((s, i) => ctx.network.stops[s]?.id === leg.board.stopId && p.sequences[i] === leg.board.stopSequence);
    const alight = [...p.stops].findIndex((s, i) => ctx.network.stops[s]?.id === leg.alight.stopId && p.sequences[i] === leg.alight.stopSequence);
    if (board < 0 || alight < 0 || board >= alight) errors.push(`${label}: boarding occurrence must precede alighting occurrence`);
    const row = p.trips.indexOf(tripIndex) * p.stops.length;
    if (alight >= 0) {
      const later = new Set<number>();
      for (let x = alight + 1; x < p.stops.length; x++) if (canAlight(p.flags[x]!)) later.add(ctx.network.stops[p.stops[x]!]!.complex);
      continuesTo.set(leg, later);
    }
    const origin = serviceDayOriginMs(day.date);
    if (board >= 0) {
      if (!canBoard(p.flags[board]!)) errors.push(`${label}: boarding forbidden at occurrence`);
      if (leg.board.time.scheduledMs !== origin + 1000 * p.departures[row + board]!) errors.push(`${label}: board scheduled time differs from timetable`);
    }
    if (alight >= 0) {
      if (!canAlight(p.flags[alight]!)) errors.push(`${label}: alighting forbidden at occurrence`);
      if (leg.alight.time.scheduledMs !== origin + 1000 * p.arrivals[row + alight]!) errors.push(`${label}: alight scheduled time differs from timetable`);
    }
  }

  legs.forEach((leg, i) => {
    if (leg.kind !== "transfer") return;
    const prev = legs[i - 1];
    const next = legs[i + 1];
    if (prev?.kind !== "transit" || next?.kind !== "transit") { errors.push(`Transfer ${i}: missing adjacent transit legs`); return; }
    const from = prev.alight.stopId;
    const to = next.board.stopId;
    if (leg.fromStopId !== from || leg.toStopId !== to) errors.push(`Transfer ${i}: endpoints do not match adjacent events`);
    const edges = ctx.network.transfers.filter((e) => ctx.network.stops[e.from]?.id === from && ctx.network.stops[e.to]?.id === to);
    if (!edges.length) { errors.push(`Transfer ${i}: no explicit network edge`); return; }
    const pairs = ctx.rules.pairRules.filter((rule) => (rule.a.includes(from) && rule.b.includes(to)) || (rule.bidirectional && rule.b.includes(from) && rule.a.includes(to)));
    const pairMin = (e: { walkSec: number }) => Math.max(0, ...pairs.map((r) => Math.max(r.minSec ?? 0, r.walkPlusSec !== undefined ? e.walkSec + r.walkPlusSec : 0)));
    // Walk rules, recomputed from the raw walking time rather than trusted from the network:
    // any walk between different stops needs walk + walkSlackSec, and getting off before a
    // station the same train still reaches, to walk there, needs walk + earlyAlightSlackSec.
    const complexOf = (id: string) => ctx.network.stops.find((s) => s.id === id)?.complex ?? -1;
    const toComplex = complexOf(to);
    const early = !!ctx.rules.earlyAlightSlackSec && toComplex >= 0 && toComplex !== complexOf(from) && !!continuesTo.get(prev)?.has(toComplex);
    const walkExtra = ctx.query.walkExtraSec ?? ctx.rules.walkSlackSec ?? 0;
    const walkMin = (e: { walkSec: number }) => Math.max(from === to ? e.walkSec : e.walkSec + walkExtra, early ? e.walkSec + ctx.rules.earlyAlightSlackSec! : 0);
    // Parallel edges represent alternative permitted walks; use the least demanding edge.
    // The floor applies to same-stop changes only; walks need walk + the rider's extra time (ADR-008).
    const required = Math.min(...edges.map((e) => Math.max(from === to ? ctx.rules.floorSec : 0, pairMin(e), e.requiredSec, walkMin(e), ctx.query.bufferSec)));
    if (!Number.isFinite(leg.requiredSec) || leg.requiredSec < required) errors.push(`Transfer ${i}: declared requiredSec below required ${required}s`);
    const scheduledGap = next.board.time.scheduledMs - prev.alight.time.scheduledMs;
    const hasPrediction = prev.alight.time.predictedMs !== undefined || next.board.time.predictedMs !== undefined;
    if (!hasPrediction) {
      if (scheduledGap < required * 1000) errors.push(`Transfer ${i}: scheduled gap below required ${required}s`);
    } else {
      const arrival = prev.alight.time.predictedMs ?? prev.alight.time.scheduledMs;
      const departure = next.board.time.predictedMs ?? next.board.time.scheduledMs;
      if (!Number.isFinite(arrival) || !Number.isFinite(departure) || departure - arrival < required * 1000) errors.push(`live: Transfer ${i}: predicted gap below required ${required}s`);
      // A delay may make a tight connection possible only when the agency itself predicts it;
      // an inferred estimate (PATH/HBLR countdown matching) may never rescue a connection (ADR-003 #5).
      else if (scheduledGap < required * 1000) {
        const sources = [prev.alight.time.source, next.board.time.source];
        if (sources.includes("live-estimate") || !sources.includes("live")) errors.push(`Transfer ${i}: scheduled gap below required ${required}s and not rescued by an agency prediction`);
      }
    }
  });

  // Itinerary-level times and query bounds use effective times: the live prediction where one
  // exists (that is what the user experiences and what was routed on), otherwise the schedule.
  const effective = (t: { scheduledMs: number; predictedMs?: number }) => t.predictedMs ?? t.scheduledMs;
  let previous = -Infinity;
  let previousEffective = -Infinity;
  for (const leg of transit) {
    for (const event of [leg.board, ...leg.intermediate, leg.alight]) {
      const time = event.time.scheduledMs;
      if (!Number.isFinite(time) || time < previous) errors.push("Time order: scheduled events must be finite and non-decreasing");
      previous = time;
      // What the rider is shown must also run forwards: a live departure later than a scheduled
      // arrival further down the same itinerary is a contradiction, never a journey (C7 H1).
      const shown = effective(event.time);
      if (!Number.isFinite(shown) || shown < previousEffective) errors.push("Time order: displayed events must be finite and non-decreasing");
      previousEffective = shown;
    }
  }
  const first = transit[0];
  const last = transit.at(-1);
  if (first && last) {
    if (!ctx.query.originStops.includes(first.board.stopId)) errors.push("Query: first boarding stop is not an origin");
    if (!ctx.query.destinationStops.includes(last.alight.stopId)) errors.push("Query: last alighting stop is not a destination");
    if (itinerary.departureMs !== effective(first.board.time)) errors.push("Time: departureMs does not equal first board");
    if (itinerary.arrivalMs !== effective(last.alight.time)) errors.push("Time: arrivalMs does not equal last alight");
    if (ctx.query.departAfterMs !== undefined && effective(first.board.time) < ctx.query.departAfterMs) errors.push("Query: boards before departAfterMs");
    if (ctx.query.arriveByMs !== undefined && effective(last.alight.time) > ctx.query.arriveByMs) errors.push("Query: arrives after arriveByMs");
    for (const leg of transit) for (const ev of [leg.board, leg.alight]) {
      if (ev.time.source === "scheduled" && ev.time.predictedMs !== undefined) errors.push("Provenance: predicted time on a scheduled event");
      if (ev.time.source !== "scheduled" && ev.time.predictedMs === undefined) errors.push("Provenance: live event without a prediction");
    }
  }
  return errors;
}
