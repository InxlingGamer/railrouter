import { canAlight, canBoard, serviceDayOriginMs } from "@railrouter/core";
import type { Itinerary, Leg, PlanQuery, StopEvent, TransitLeg, TransferLeg } from "@railrouter/core";
import type { ReferenceContext } from "./context.ts";

/** Enumerate every legal (trip instance, boarding position, alighting position) ride. */
function rides(ctx: ReferenceContext): TransitLeg[] {
  const result: TransitLeg[] = [];
  for (const day of ctx.days) {
    const origin = serviceDayOriginMs(day.date);
    for (const p of day.patterns) {
      for (let row = 0; row < p.trips.length; row++) {
        const trip = day.trips[p.trips[row]!];
        const route = trip && ctx.network.routes[trip.route];
        if (!trip || !route || p.route !== trip.route || !["rail", "lightrail", "subway"].includes(route.mode)) continue;
        const event = (pos: number, departure: boolean): StopEvent => {
          const stop = ctx.network.stops[p.stops[pos]!]!;
          return { stopId: stop.id, stopName: stop.name, stopSequence: p.sequences[pos]!, time: {
            scheduledMs: origin + 1000 * (departure ? p.departures : p.arrivals)[row * p.stops.length + pos]!, source: "scheduled",
          } };
        };
        for (let b = 0; b < p.stops.length; b++) {
          if (!canBoard(p.flags[b]!)) continue;
          for (let a = b + 1; a < p.stops.length; a++) {
            if (!canAlight(p.flags[a]!)) continue;
            result.push({ kind: "transit", agency: route.agency, mode: route.mode, routeId: route.id,
              routeName: route.shortName, routeColor: route.color, tripId: trip.id, serviceDate: day.date,
              headsign: trip.headsign, trainNumber: trip.trainNumber, board: event(b, true), alight: event(a, false),
              intermediate: Array.from({ length: a - b - 1 }, (_, i) => event(b + i + 1, false)),
            });
          }
        }
      }
    }
  }
  return result;
}

/** Exhaustive BFS over ride paths, bounded only by the query's transfer count. No footpath chains. */
export function referenceItinerary(ctx: ReferenceContext, query: PlanQuery): Itinerary | null {
  const segments = rides(ctx);
  const queue: Leg[][] = segments.filter((r) => query.originStops.includes(r.board.stopId)
    && r.board.time.scheduledMs >= (query.departAfterMs ?? -Infinity)).map((r) => [r]);
  let best: Leg[] | null = null;
  let bestArrival = Infinity;
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const path = queue[cursor]!;
    const last = path.at(-1)! as TransitLeg;
    const arrival = last.alight.time.scheduledMs;
    if (query.destinationStops.includes(last.alight.stopId) && arrival <= (query.arriveByMs ?? Infinity) && arrival < bestArrival) {
      best = path;
      bestArrival = arrival;
    }
    if ((path.length - 1) / 2 >= query.maxTransfers) continue;
    for (const edge of ctx.network.transfers) {
      if (ctx.network.stops[edge.from]?.id !== last.alight.stopId) continue;
      const to = ctx.network.stops[edge.to]!;
      const walkExtra = query.walkExtraSec ?? ctx.rules.walkSlackSec ?? 0;
      let required = Math.max(edge.from === edge.to ? ctx.rules.floorSec : edge.walkSec + walkExtra, edge.requiredSec, query.bufferSec);
      let ruleId = edge.rule ?? "floor";
      for (const rule of ctx.rules.pairRules) {
        const forward = rule.a.includes(last.alight.stopId) && rule.b.includes(to.id);
        const reverse = rule.bidirectional && rule.b.includes(last.alight.stopId) && rule.a.includes(to.id);
        const ruleMin = Math.max(rule.minSec ?? 0, rule.walkPlusSec !== undefined ? edge.walkSec + rule.walkPlusSec : 0);
        if ((forward || reverse) && ruleMin >= required) { required = ruleMin; ruleId = rule.id; }
      }
      for (const next of segments) {
        if (next.board.stopId !== to.id || next.board.time.scheduledMs < arrival + 1000 * required) continue;
        const transfer: TransferLeg = { kind: "transfer", fromStopId: last.alight.stopId, toStopId: to.id,
          fromStopName: last.alight.stopName, toStopName: to.name, walkSec: edge.walkSec, requiredSec: required,
          availableSec: (next.board.time.scheduledMs - arrival) / 1000, rule: ruleId,
        };
        queue.push([...path, transfer, next]);
      }
    }
  }
  if (!best) return null;
  const transfers = best.filter((leg): leg is TransferLeg => leg.kind === "transfer");
  const first = best[0]! as TransitLeg;
  return { key: JSON.stringify(best.filter((leg) => leg.kind === "transit").map((leg) =>
    [leg.serviceDate, leg.tripId, leg.board.stopId, leg.board.stopSequence, leg.alight.stopId, leg.alight.stopSequence])),
    legs: best, departureMs: first.board.time.scheduledMs, arrivalMs: bestArrival, transfers: transfers.length,
    walkSec: transfers.reduce((sum, leg) => sum + leg.walkSec, 0),
    minSpareSec: Math.min(...transfers.map((leg) => leg.availableSec - leg.requiredSec)), labels: [],
  };
}

export function referenceEarliestArrival(ctx: ReferenceContext, query: PlanQuery): number | null {
  return referenceItinerary(ctx, query)?.arrivalMs ?? null;
}
