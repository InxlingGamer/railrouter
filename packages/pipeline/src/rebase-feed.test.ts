import { describe, expect, it } from "vitest";
import type { FeedData, FeedTrip } from "./load-feed.ts";
import { rebaseFeed } from "./rebase-feed.ts";

const route = (routeId: string) => ({ routeId, agency: "njt-hblr", routeType: 0, shortName: "HBLR", longName: "", color: "008080", textColor: "FFFFFF" });
const trip = (routeId: string, stops: number[]): FeedTrip => ({
  tripId: "t1", routeId, serviceId: "s", headsign: "NEWPORT", directionId: 0, trainNumber: "", shapeId: "sh",
  stops: Int32Array.from(stops), sequences: Int32Array.from(stops.map((_, i) => i + 1)), arr: new Int32Array(stops.length), dep: new Int32Array(stops.length), access: new Uint8Array(stops.length),
});
const feed = (feedId: string, routes: string[], stops: [string, Record<string, string>][], stopIds: string[], trips: FeedTrip[]): FeedData => ({
  feedId, routes: new Map(routes.map((r) => [r, route(r)])), stopIds, stops: new Map(stops), trips,
  calendar: [], calendarDates: [], transfers: [], coverage: {}, quarantinedRoutes: [], midnightWrapsRepaired: 0, busTripsExcluded: 0,
});

describe("rebaseFeed (synthetic)", () => {
  const base = feed("njt-rail", ["4"], [["38442", { stop_id: "38442", stop_code: "30827", stop_name: "9TH STREET" }], ["37378", { stop_id: "37378", stop_code: "30830", stop_name: "NEWPORT" }]], [], []);

  it("maps stops by the base feed's stop_code and routes by the given map", () => {
    const api = feed("njt-hblr-api", ["HBLR"], [], ["30827", "30830"], [trip("HBLR", [0, 1])]);
    const r = rebaseFeed(api, base, { HBLR: "4" });
    expect(r.stopIds).toEqual(["38442", "37378"]);
    expect([...r.routes.keys()]).toEqual(["4"]);
    expect(r.trips[0]).toMatchObject({ routeId: "4", headsign: "NEWPORT", shapeId: undefined });
    expect(r.stops).toBe(base.stops);
  });

  it("refuses stops or routes it cannot identify", () => {
    expect(() => rebaseFeed(feed("x", ["HBLR"], [], ["99999"], [trip("HBLR", [0])]), base, { HBLR: "4" })).toThrow(/99999/);
    expect(() => rebaseFeed(feed("x", ["NLR"], [], ["30827"], [trip("NLR", [0])]), base, { HBLR: "4" })).toThrow(/route NLR/);
  });
});
