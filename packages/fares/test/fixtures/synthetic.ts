import type { AgencyId, Itinerary, Leg, Network, TransitLeg } from "@railrouter/core";
import type { FareTables } from "../../src/types.ts";
import type { FareConfigs } from "../../../pipeline/src/compile/fares.ts";
import type { FeedData, FeedTrip } from "../../../pipeline/src/load-feed.ts";

export const metadata = { effectiveFrom: "2026-01-04", source: "https://example.invalid/synthetic-fares" };
export function tables(): FareTables {
  return { version: 1, currency: "USD", flat: { path: { ...metadata, single: 325 }, subway: { ...metadata, single: 300 } },
    njtRail: { ...metadata, symmetric: true, stations: { "njt-rail:A": "A", "njt-rail:B": "B", "njt-rail:C": "C" }, fares: { "njt-rail:A": { "njt-rail:B": 250, "njt-rail:C": 500 } } },
    lirr: { ...metadata, terminals: ["lirr:city"], zones: { "lirr:city": "1", "lirr:jamaica": "3", "lirr:outer": "4", "lirr:far": "10" },
      fares: { "1|4": { peak: 1350, offPeak: 1000 }, "4|10": { peak: 825, offPeak: 825 } },
      peakTrips: ["lirr:am", "lirr:pm"], offPeakHolidays: ["2026-11-26", "2026-11-27"], gaps: [] },
  };
}
export function ride(agency: AgencyId, from: string, to: string, trip = "midday", date = "20261012"): TransitLeg {
  const stop = (s: string) => ({ stopId: `${agency}:${s}`, stopName: s, stopSequence: 1, time: { scheduledMs: 0, source: "scheduled" as const } });
  return { kind: "transit", agency, mode: agency === "njt-hblr" ? "lightrail" : "rail", routeId: `${agency}:route`, routeName: "synthetic", routeColor: "000000", tripId: `${agency}:${trip}`, serviceDate: date,
    headsign: to, trainNumber: "", board: stop(from), alight: stop(to), intermediate: [] };
}
export function transfer(): Leg {
  return { kind: "transfer", fromStopId: "lirr:jamaica", toStopId: "lirr:jamaica", fromStopName: "synthetic", toStopName: "synthetic", walkSec: 0, requiredSec: 300, availableSec: 600, rule: "floor" };
}
export function journey(...legs: Leg[]): Itinerary {
  return { key: "synthetic", legs, departureMs: 0, arrivalMs: 0, transfers: 0, walkSec: 0, minSpareSec: Infinity, labels: [] };
}
export function network(): Pick<Network, "stops"> {
  return { stops: ["lirr:city", "lirr:jamaica", "lirr:outer", "lirr:far", "njt-rail:A", "njt-rail:B", "njt-rail:C"].map(id => ({ id, agency: id.startsWith("lirr:") ? "lirr" : "njt-rail", name: id, lat: 0, lon: 0, complex: 0, ...(id.startsWith("njt-rail:") ? { code: id.slice(-1) } : {}) })) };
}
export function configs(): FareConfigs {
  const t = tables();
  return { flat: { currency: "USD", agencies: { path: { ...metadata, single: 3.25 }, subway: { ...metadata, single: 3 } } },
    lirr: { ...t.lirr, fares: { "1|4": { peak: 13.5, offPeak: 10 }, "4|10": { peak: 8.25, offPeak: 8.25 } } },
    njtRail: { ...t.njtRail, agency: "njt-rail", currency: "USD", fares: { "njt-rail:A": { "njt-rail:B": 2.5, "njt-rail:C": 5 } } },
  };
}
/**
 * Synthetic tariff config: zones Z1 = A, Z2 = B and C, Z3 = D; hub H (unzoned) with a hub table
 * (zones 1–3) and a Waterfront continuation to W; an exception row A–B; a route-limited row D–W.
 */
export function tariffConfig(): Record<string, unknown> {
  return {
    agency: "njt-rail", currency: "USD", effectiveFrom: "2026-07-01", source: "https://example.invalid/synthetic-tariff",
    sources: { "synthetic tariff": "https://example.invalid/synthetic-tariff.pdf" },
    zones: { "1": ["njt-rail@A"], "2": ["njt-rail@B", "njt-rail@C"], "3": ["njt-rail@D"] },
    intermediate: { page: 4, fares: { "1": { "1": 2.65 }, "2": { "1": 3.65, "2": 2.65 }, "3": { "1": 5.05, "2": 3.65, "3": 2.65 } } },
    hubTables: [
      { page: 1, hub: "njt-rail@H", stations: "zoned", fares: { "1": 5.05, "2": 6.3, "3": 8.15 } },
      { page: 2, hub: "njt-rail@C", stations: ["njt-rail@D"], waterfrontHub: "njt-rail@W", fares: { "3": 4.2 } },
    ],
    pairFares: [
      { page: 7, fares: [["njt-rail@A", "njt-rail@B", 2.5], ["njt-rail@B", "njt-rail@D", 1.8], ["njt-rail@A", "njt-rail@H", 4.5]] },
      { page: 15, fares: [["njt-rail@D", "njt-rail@W", 9.75, "secaucus"]] },
    ],
  };
}
export function tariffNetwork(): Pick<Network, "stops"> {
  return { stops: ["A", "B", "C", "D", "H", "W", "NP", "TS", "SE"].map((code) => ({ id: `njt-rail:${code.toLowerCase()}`, agency: "njt-rail", name: code, lat: 0, lon: 0, complex: 0, code })) };
}
export function trip(tripId: string, stops: number[], seconds: number[], departures = seconds): FeedTrip {
  return { tripId, routeId: "route", serviceId: "weekday", headsign: "synthetic", directionId: 0, trainNumber: "", stops: Int32Array.from(stops), sequences: Int32Array.from(stops.map((_, i) => i + 1)), arr: Int32Array.from(seconds), dep: Int32Array.from(departures), access: new Uint8Array(stops.length) };
}
export function feed(trips: FeedTrip[]): FeedData {
  return { feedId: "lirr", routes: new Map(), stopIds: ["city", "outer", "jamaica", "far"], stops: new Map(), trips, calendar: [], calendarDates: [], transfers: [], coverage: {}, quarantinedRoutes: [], midnightWrapsRepaired: 0, busTripsExcluded: 0 };
}
