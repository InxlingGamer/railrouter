import { describe, expect, it } from "vitest";
import type { FeedData, FeedRoute, FeedTrip } from "../load-feed.ts";
import { compileNetwork, type ComplexesConfig, type RulesConfig } from "./network.ts";

// Synthetic feeds (not agency data): an HBLR-like line origin → harborside → exchange, and a
// PATH-like stop "exchange" in the same curated station complex as the light-rail exchange stop.
const stopRow = (id: string, lat: number, lon: number) => ({ stop_id: id, stop_name: id, stop_lat: String(lat), stop_lon: String(lon) });
const route = (routeId: string, agency: string, routeType: number): FeedRoute => ({ routeId, agency, routeType, shortName: routeId, longName: routeId, color: "000000", textColor: "ffffff" });

function feed(feedId: string, r: FeedRoute, stops: ReturnType<typeof stopRow>[], tripStops: string[], dropOffNone: string[] = []): FeedData {
  const stopIds = stops.map((s) => s.stop_id);
  const trip: FeedTrip = {
    tripId: "t1",
    routeId: r.routeId,
    serviceId: "s",
    headsign: "x",
    directionId: 0,
    trainNumber: "",
    stops: Int32Array.from(tripStops, (s) => stopIds.indexOf(s)),
    sequences: Int32Array.from(tripStops, (_, i) => i + 1),
    arr: Int32Array.from(tripStops, (_, i) => i * 120),
    dep: Int32Array.from(tripStops, (_, i) => i * 120),
    // drop-off "none" (code 1) lives in bits 2–3
    access: Uint8Array.from(tripStops, (s) => (dropOffNone.includes(s) ? 1 << 2 : 0)),
  };
  return {
    feedId,
    routes: new Map([[r.routeId, r]]),
    stopIds,
    stops: new Map(stops.map((s) => [s.stop_id, s])),
    trips: [trip],
    calendar: [],
    calendarDates: [],
    transfers: [],
    coverage: {},
    quarantinedRoutes: [],
    midnightWrapsRepaired: 0, busTripsExcluded: 0,
  };
}

const curated: ComplexesConfig = {
  complexes: [{ id: "exchange-place", name: "Exchange Place", locality: "Jersey City, NJ", aliases: [], members: ["njt-hblr:exchange", "path:exchange"] }],
  walks: [
    { a: ["njt-hblr:harborside"], b: ["path:exchange"], walkSec: 360, source: "test" },
    { a: ["njt-hblr:exchange"], b: ["path:exchange"], walkSec: 240, source: "test" },
  ],
};
const rules: RulesConfig = { floorSec: 300, walkSlackSec: 120, earlyAlightSlackSec: 240, pairRules: [] };

function compile(hblrStops: string[], dropOffNone: string[] = []) {
  const hblr = feed("njt-rail", route("hblr", "njt-hblr", 0), [stopRow("origin", 40.7, -74.04), stopRow("harborside", 40.719, -74.034), stopRow("exchange", 40.716, -74.033)], hblrStops, dropOffNone);
  const path = feed("path", route("nwk", "path", 1), [stopRow("exchange", 40.7163, -74.0327), stopRow("newark", 40.73, -74.16)], ["exchange", "newark"]);
  const { network, stopIndex } = compileNetwork([{ ns: "njt-hblr", feed: hblr }, { ns: "path", feed: path }], rules, curated, []);
  const edge = (a: string, b: string) => network.transfers.find((t) => t.from === stopIndex.get(a) && t.to === stopIndex.get(b));
  return { edge, network };
}

describe("walk transfer requirements", () => {
  it("compiles the floor for same-stop changes and the bare walk otherwise; the extra is per search (ADR-008)", () => {
    const { edge, network } = compile(["origin", "harborside", "exchange"]);
    // A walk compiles to the bare walk (no 5-min floor); the engine adds the rider extra per search.
    expect(edge("njt-hblr:exchange", "path:exchange")).toMatchObject({ walkSec: 240, requiredSec: 240, rule: "walk" });
    expect(edge("path:exchange", "path:exchange")).toMatchObject({ requiredSec: 300, rule: "floor" });
    expect(network.walkSlackSec).toBe(120);
  });

  it("needs walk + 4 min to get off early and walk to a station the train still reaches", () => {
    const { edge } = compile(["origin", "harborside", "exchange"]);
    expect(edge("njt-hblr:harborside", "path:exchange")).toMatchObject({ walkSec: 360, requiredSec: 600, rule: "early-alight" });
  });

  it("treats the walk normally when no train continues to that station", () => {
    expect(compile(["origin", "harborside"]).edge("njt-hblr:harborside", "path:exchange")).toMatchObject({ requiredSec: 360, rule: "walk" });
    // A later stop where passengers may not get off does not count as "the train reaches it".
    expect(compile(["origin", "harborside", "exchange"], ["exchange"]).edge("njt-hblr:harborside", "path:exchange")?.rule).not.toBe("early-alight");
  });
});

describe("subway station complexes (C7 M7)", () => {
  // Synthetic: parents A and B share a name and are linked in transfers.txt (like the four Times Sq
  // parents); C shares the name but is not linked; D is linked but differently named.
  const row = (id: string, name: string, parent?: string) => ({ stop_id: id, stop_name: name, stop_lat: "40.75", stop_lon: "-73.98", ...(parent ? { parent_station: parent } : {}) });
  const stops = [row("A", "Times Sq"), row("AN", "Times Sq", "A"), row("B", "Times Sq"), row("BN", "Times Sq", "B"), row("C", "Times Sq"), row("CN", "Times Sq", "C"), row("D", "Port Authority"), row("DN", "Port Authority", "D")];
  const sub = feed("subway", route("1", "subway", 1), stops, ["AN", "BN", "CN", "DN"]);
  sub.transfers = [{ from_stop_id: "A", to_stop_id: "B", transfer_type: "2", min_transfer_time: "180" }, { from_stop_id: "A", to_stop_id: "D", transfer_type: "2", min_transfer_time: "300" }];
  const { network } = compileNetwork([{ ns: "subway", feed: sub }], rules, { complexes: [], walks: [] }, []);
  const complexOf = (id: string) => network.complexes[network.stops.find((s) => s.id === id)!.complex]!;

  it("joins same-named parents the feed links, and records the merged ids", () => {
    expect(complexOf("subway:AN")).toBe(complexOf("subway:BN"));
    expect(complexOf("subway:AN")).toMatchObject({ id: "subway-a", formerIds: ["subway-b"] });
  });

  it("keeps unlinked namesakes and differently named neighbours separate", () => {
    expect(complexOf("subway:CN")).not.toBe(complexOf("subway:AN"));
    expect(complexOf("subway:DN")).not.toBe(complexOf("subway:AN"));
  });
});

describe("curated id drift guards", () => {
  // Synthetic: the feed now uses "exchange" for a different station, as NJT did with its ids on 2026-11-03.
  const hblr = () => feed("njt-rail", route("hblr", "njt-hblr", 0), [stopRow("origin", 40.7, -74.04), stopRow("exchange", 40.716, -74.033)], ["origin", "exchange"]);
  const path = () => feed("path", route("nwk", "path", 1), [stopRow("exchange", 40.7163, -74.0327), stopRow("newark", 40.73, -74.16)], ["exchange", "newark"]);
  const build = (c: ComplexesConfig) => compileNetwork([{ ns: "njt-hblr", feed: hblr() }, { ns: "path", feed: path() }], rules, c, []);

  it("passes when every curated id resolves and matches its expected name", () => {
    const names = { "njt-hblr:exchange": "^exchange$", "path:exchange": "exch" };
    // "$comment" keys document the config and are never stop ids.
    expect(build({ ...curated, walks: [], expectNames: { $comment: "x", ...names }, stopNames: { $comment: "x", "path:exchange": "Exchange Pl" } }).errors).toEqual([]);
    expect(build({ ...curated, walks: [], stopNames: { "path:gone": "x" } }).errors).toEqual(["stopNames: path:gone matches no passenger stop"]);
  });

  it("fails when a curated id now names another station", () => {
    const { errors } = build({ ...curated, walks: [], expectNames: { "njt-hblr:exchange": "harborside" } });
    expect(errors).toEqual([expect.stringContaining('Curated stop njt-hblr:exchange is now "exchange"')]);
  });

  it("fails when a curated id no longer exists", () => {
    const { errors } = build({ ...curated, walks: [{ a: ["njt-hblr:harborside"], b: ["path:exchange"], walkSec: 360, source: "test" }], expectNames: { "path:gone": "x" } });
    expect(errors.sort()).toEqual([
      "Curated reference njt-hblr:harborside matches no passenger stop",
      "Curated stop path:gone (expected /x/i) matches no passenger stop",
    ]);
  });
});

describe("former station ids", () => {
  const hblr = () => feed("njt-rail", route("hblr", "njt-hblr", 0), [stopRow("origin", 40.7, -74.04), stopRow("exchange", 40.716, -74.033)], ["origin", "exchange"]);
  const path = () => feed("path", route("nwk", "path", 1), [stopRow("exchange", 40.7163, -74.0327), stopRow("newark", 40.73, -74.16)], ["exchange", "newark"]);
  const build = (formerIds: Record<string, string[]>) => compileNetwork([{ ns: "njt-hblr", feed: hblr() }, { ns: "path", feed: path() }], rules, { ...curated, walks: [], formerIds }, []);

  it("are attached to the station so saved links keep resolving", () => {
    const { network, errors } = build({ "exchange-place": ["njt-rail-40"] });
    expect(errors).toEqual([]);
    expect(network.complexes.find((c) => c.id === "exchange-place")!.formerIds).toEqual(["njt-rail-40"]);
  });

  it("must not name a current station", () => {
    const { errors } = build({ "exchange-place": ["path-name-newark"] });
    expect(errors).toEqual(["formerIds: path-name-newark (listed for exchange-place) are current station ids"]);
  });

  it("only warn for a station with no service in this timetable (suspended or seasonal line)", () => {
    const { errors, warnings } = build({ gone: ["x"] });
    expect(errors).toEqual([]);
    expect(warnings).toContain("formerIds: station gone has no service in this timetable; its former ids are unused");
  });
});
