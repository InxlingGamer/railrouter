import { CONDITIONAL_DROP_OFF, CONDITIONAL_PICKUP, NO_DROP_OFF, NO_PICKUP, type Pattern, type ServiceDayTimetable, type TripMeta } from "@railrouter/core";
import type { FeedData, FeedTrip } from "../load-feed.ts";
import { displayHeadsign } from "./names.ts";

function flagsFor(access: number): number {
  const pickup = access & 3;
  const drop = (access >> 2) & 3;
  return (pickup === 1 ? NO_PICKUP : pickup === 2 ? CONDITIONAL_PICKUP : 0) | (drop === 1 ? NO_DROP_OFF : drop === 2 ? CONDITIONAL_DROP_OFF : 0);
}

interface PreparedTrip {
  meta: TripMeta;
  route: number;
  stops: number[];
  sequences: number[];
  flags: number[];
  arr: number[];
  dep: number[];
}

/** True when trip `b` never arrives or departs earlier than trip `a` at any position. */
function noOvertake(a: PreparedTrip, b: PreparedTrip): boolean {
  for (let i = 0; i < a.arr.length; i++) if (b.arr[i]! < a.arr[i]! || b.dep[i]! < a.dep[i]!) return false;
  return true;
}

/**
 * Build one feed's timetable for one service date. Trips are grouped into patterns of identical
 * stop/sequence/access lists; a pattern is split whenever trips would overtake each other so the
 * engine's "earliest catchable trip" scan stays correct (ADR-003 #6).
 */
export function compileServiceDay(
  ns: string,
  feed: FeedData,
  trips: FeedTrip[],
  date: string,
  networkVersion: string,
  stopIndex: Map<string, number>,
  routeIndex: Map<string, number>,
): { timetable: ServiceDayTimetable; droppedOccurrences: number } {
  let droppedOccurrences = 0;
  const prepared: PreparedTrip[] = [];
  for (const t of trips) {
    const route = routeIndex.get(`${ns}:${t.routeId}`);
    if (route === undefined) throw new Error(`Route ${ns}:${t.routeId} missing from network`);
    const p: PreparedTrip = {
      meta: { id: `${ns}:${t.tripId}`, route, headsign: displayHeadsign(ns, t.headsign), trainNumber: t.trainNumber, directionId: t.directionId },
      route,
      stops: [],
      sequences: [],
      flags: [],
      arr: [],
      dep: [],
    };
    for (let i = 0; i < t.stops.length; i++) {
      const idx = stopIndex.get(`${ns}:${feed.stopIds[t.stops[i]!]}`);
      if (idx === undefined) {
        droppedOccurrences++; // pass-through only stop with no passenger service anywhere
        continue;
      }
      p.stops.push(idx);
      p.sequences.push(t.sequences[i]!);
      p.flags.push(flagsFor(t.access[i]!));
      p.arr.push(t.arr[i]!);
      p.dep.push(t.dep[i]!);
    }
    if (p.stops.length >= 2) prepared.push(p);
  }

  const groups = new Map<string, PreparedTrip[]>();
  for (const p of prepared) {
    const key = `${p.route}|${p.stops.join(",")}|${p.sequences.join(",")}|${p.flags.join(",")}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(p);
  }

  const tripsOut: TripMeta[] = [];
  const patterns: Pattern[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) => a.dep[0]! - b.dep[0]! || a.arr.at(-1)! - b.arr.at(-1)!);
    const lanes: PreparedTrip[][] = [];
    for (const p of g) {
      const lane = lanes.find((l) => noOvertake(l.at(-1)!, p));
      if (lane) lane.push(p);
      else lanes.push([p]);
    }
    for (const lane of lanes) {
      const first = lane[0]!;
      const n = first.stops.length;
      const arrivals = new Int32Array(n * lane.length);
      const departures = new Int32Array(n * lane.length);
      const tripIdx = new Int32Array(lane.length);
      lane.forEach((p, t) => {
        tripIdx[t] = tripsOut.length;
        tripsOut.push(p.meta);
        arrivals.set(p.arr, t * n);
        departures.set(p.dep, t * n);
      });
      patterns.push({
        route: first.route,
        stops: Int32Array.from(first.stops),
        sequences: Int32Array.from(first.sequences),
        flags: Uint8Array.from(first.flags),
        trips: tripIdx,
        arrivals,
        departures,
      });
    }
  }
  return { timetable: { date, networkVersion, patterns, trips: tripsOut }, droppedOccurrences };
}
