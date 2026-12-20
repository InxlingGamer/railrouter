import { serviceDayOriginMs } from "@railrouter/core";
import type { Network, Pattern, PlanQuery, ServiceDayTimetable } from "@railrouter/core";
import type { ValidationContext } from "../../src/context.ts";

export function network(ids = ["path:origin", "path:change", "path:destination"]): Network {
  return { version: "synthetic", builtAt: "2026-10-09T00:00:00Z", agencies: [], feeds: [], floorSec: 300,
    stops: ids.map((id, i) => ({ id, agency: "path", name: id, lat: 0, lon: 0, complex: i })),
    complexes: ids.map((id, i) => ({ id, name: id, locality: "Test", aliases: [], agencies: ["path"], lat: 0, lon: 0, stops: [i] })),
    routes: [{ id: "path:route", agency: "path", mode: "subway", shortName: "Test", longName: "Test", color: "000000", textColor: "ffffff" }],
    transfers: ids.map((_, i) => ({ from: i, to: i, walkSec: 0, requiredSec: 300, kind: "same-stop", source: "synthetic" })),
  };
}

export function timetable(date = "20261013"): ServiceDayTimetable {
  return { date, networkVersion: "synthetic", trips: [], patterns: [] };
}

export function addTrip(day: ServiceDayTimetable, stops: number[], times: number[], flags = stops.map(() => 0), id = `path:trip-${day.trips.length}`): Pattern {
  const index = day.trips.length;
  day.trips.push({ id, route: 0, headsign: "Test", trainNumber: "", directionId: 0 });
  const pattern: Pattern = { route: 0, stops: Int32Array.from(stops), sequences: Int32Array.from(stops.map((_, i) => i + 1)),
    flags: Uint8Array.from(flags), trips: Int32Array.from([index]), arrivals: Int32Array.from(times), departures: Int32Array.from(times) };
  day.patterns.push(pattern);
  return pattern;
}

export function query(net: Network, date: string, departure = 0): PlanQuery {
  return { originStops: [net.stops[0]!.id], destinationStops: [net.stops.at(-1)!.id],
    departAfterMs: serviceDayOriginMs(date) + departure * 1000, maxTransfers: 2, bufferSec: 0, windowSec: 3600 };
}

/** 02:15 arrival, 02:18 infeasible train, 02:20 feasible train. */
export function fiveMinute(): ValidationContext {
  const net = network();
  const day = timetable();
  addTrip(day, [0, 1], [7200, 8100]);
  addTrip(day, [1, 2], [8280, 8880]);
  addTrip(day, [1, 2], [8400, 9000]);
  return { network: net, days: [day], rules: { floorSec: 300, pairRules: [] }, query: query(net, day.date, 7200) };
}

export function penn(reverse = false): ValidationContext {
  const ids = reverse ? ["lirr:origin", "lirr:237", "path:781740", "path:destination"] : ["path:origin", "path:781740", "lirr:237", "lirr:destination"];
  const net = network(ids);
  net.transfers.push({ from: 1, to: 2, walkSec: 120, requiredSec: 300, kind: "street", source: "synthetic" });
  const day = timetable();
  addTrip(day, [0, 1], [0, 600]);
  addTrip(day, [2, 3], [1140, 1500]);
  addTrip(day, [2, 3], [1200, 1800]);
  return { network: net, days: [day], query: query(net, day.date), rules: { floorSec: 300,
    pairRules: [{ id: "path-33st-ny-penn", minSec: 600, bidirectional: true, a: ["path:781740"], b: ["lirr:237"] }] } };
}

export function crossDate(dst = false): ValidationContext {
  const net = network();
  const previous = timetable(dst ? "20261031" : "20261013");
  const next = timetable(dst ? "20261101" : "20261014");
  addTrip(previous, [0, 1], [85800, dst ? 90600 : 87000], undefined, "path:overnight");
  addTrip(next, [1, 2], [780, 1200], undefined, "path:too-soon");
  addTrip(next, [1, 2], [900, 1500], undefined, "path:connection");
  return { network: net, days: [next, previous], rules: { floorSec: 300, pairRules: [] }, query: query(net, previous.date, 85800) };
}
