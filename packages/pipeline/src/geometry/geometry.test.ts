import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { lookupSegment, segmentKey, type LatLon, type Network, type ServiceDayTimetable } from "@railrouter/core";
import { compileServiceDay } from "../compile/timetable.ts";
import { loadFeed, type FeedData, type FeedTrip } from "../load-feed.ts";
import { buildGeometry, evaluateSource, finishGeometry, GeometryCollector } from "./build.ts";
import { localPoint, pointSegmentDistance, simplify } from "./math.ts";
import { loadShapes, parseCuratedShapes, projectStops, readShapes, sliceShape, type Shape } from "./shapes.ts";

const fixture = new URL("../../test/fixtures/geometry/", import.meta.url);
const shapes = JSON.parse(readFileSync(new URL("shapes.json", fixture), "utf8").replace(/^\uFEFF/, "")) as Record<string, LatLon[]> & { distanceHints: number[] };
const zipPath = fileURLToPath(new URL("feed.zip", fixture));
const straight: Shape = { points: shapes.straight! };
const curved: Shape = { points: shapes.curved! };
const loop: Shape = { points: shapes.loop! };
function setup(points: LatLon[] = straight.points, shapeId: string | undefined = "s", ids = points.map((_, i) => String(i))) {
  const network: Pick<Network, "stops"> = { stops: points.map(([lat, lon], i) => ({ id: `path:${ids[i]}`, agency: "path", name: ids[i]!, lat, lon, complex: 0 })) };
  const trip: FeedTrip = { tripId: "t", routeId: "r", serviceId: "svc", headsign: "", directionId: 0, trainNumber: "", shapeId,
    stops: Int32Array.from(points, (_, i) => i), sequences: Int32Array.from(points, (_, i) => i + 1),
    arr: Int32Array.from(points, (_, i) => i * 300), dep: Int32Array.from(points, (_, i) => i * 300), access: new Uint8Array(points.length) };
  const feed: FeedData = { feedId: "fixture", routes: new Map(), stopIds: ids, stops: new Map(points.map(([lat, lon], i) => [ids[i]!, { stop_lat: String(lat), stop_lon: String(lon) }])),
    trips: [trip], calendar: [], calendarDates: [], transfers: [], coverage: {}, quarantinedRoutes: [], midnightWrapsRepaired: 0, busTripsExcluded: 0 };
  return { network, trip, feed, collector: new GeometryCollector("path", feed, network) };
}
function timetable(trips: FeedTrip[], positions = Array.from(trips[0]!.stops, (_, i) => i)): ServiceDayTimetable {
  return { date: "20261011", networkVersion: "g", trips: trips.map((t) => ({ id: `path:${t.tripId}`, route: 0, headsign: "", trainNumber: "", directionId: 0 })),
    patterns: [{ route: 0, stops: Int32Array.from(positions), sequences: Int32Array.from(positions, (i) => trips[0]!.sequences[i]!), flags: new Uint8Array(positions.length),
      trips: Int32Array.from(trips, (_, i) => i), arrivals: new Int32Array(positions.length * trips.length), departures: new Int32Array(positions.length * trips.length) }] };
}
function result(s: ReturnType<typeof setup>, map: Map<string, Shape> = new Map([["s", straight]])) {
  return finishGeometry("path", "g", s.collector.pairs, evaluateSource(s.collector, map, s.network));
}

describe("shape projection and slicing", () => {
  it("includes interpolated endpoints on a straight shape", () => {
    const stops: LatLon[] = [[40, -73.9998], [40, -73.9982]];
    const p = projectStops(straight, stops);
    expect(sliceShape(straight, p[0]!, p[1]!)).toEqual([stops[0], straight.points[1], stops[1]]);
  });
  it("keeps curved track rather than connecting stops with a straight chord", () => {
    const s = setup([curved.points[0]!, curved.points.at(-1)!]);
    s.collector.add(timetable([s.trip]));
    expect(lookupSegment(result(s, new Map([["s", curved]])).file, "path:0", "path:1")).toEqual(curved.points);
  });
  it("projects forward onto the second pass of a looping shape", () => {
    const stops = [loop.points[0]!, loop.points[2]!, loop.points[4]!, loop.points[5]!, loop.points[6]!];
    const p = projectStops(loop, stops);
    expect(p.map((x) => x.position)).toEqual([0, 2, 4, 5, 6]);
    expect(sliceShape(loop, p[2]!, p[4]!)).toEqual(loop.points.slice(4));
  });
  it("uses shape_dist_traveled to select a later pass in arbitrary agency units", () => {
    const p = projectStops({ ...loop, distances: shapes.distanceHints }, [loop.points[0]!, loop.points[5]!], [40, 50]);
    expect(p.map((x) => x.position)).toEqual([4, 5]);
  });
  it("interpolates distance hints between shape vertices", () => {
    const p = projectStops({ ...straight, distances: [0, 10, 20] }, [[40, -73.9995], [40, -73.9985]], [5, 15]);
    expect(p.map((x) => x.position)).toEqual([0.5, 1.5]);
  });
  it("falls back for partial, backwards, out-of-range and geographically inconsistent hints", () => {
    for (const hints of [[NaN, 20], [20, 0], [-1, 20], [20, 20]]) {
      expect(projectStops({ ...straight, distances: [0, 10, 20] }, [straight.points[0]!, straight.points[2]!], hints).map((x) => x.position)).toEqual([0, 2]);
    }
  });
  it("supports coincident stops at the last shape vertex", () => {
    expect(projectStops(straight, [straight.points[2]!, straight.points[2]!]).map((p) => p.position)).toEqual([2, 2]);
  });
});

describe("geometry selection and output", () => {
  it("collects the union of emitted pairs, including express pairs", () => {
    const s = setup();
    s.collector.add(timetable([s.trip]));
    s.collector.add(timetable([s.trip], [0, 2]));
    expect(Object.keys(result(s).file.segments)).toEqual(["path:0>path:1", "path:0>path:2", "path:1>path:2"]);
  });
  it("stores canonical direction and lookupSegment reverses it", () => {
    const s = setup([straight.points[0]!, straight.points[2]!], "s", ["z", "a"]);
    s.collector.add(timetable([s.trip]));
    const file = result(s).file;
    expect(Object.keys(file.segments)).toEqual([segmentKey("path:z", "path:a")]);
    expect(lookupSegment(file, "path:z", "path:a")).toEqual([straight.points[0], straight.points[2]]);
    expect(lookupSegment(file, "path:a", "path:z")).toEqual([straight.points[2], straight.points[0]]);
  });
  it("orients reused shapes monotonically along a reverse-direction trip", () => {
    const s = setup([curved.points.at(-1)!, curved.points[0]!]);
    s.collector.add(timetable([s.trip]));
    expect(lookupSegment(result(s, new Map([["s", curved]])).file, "path:0", "path:1")).toEqual([...curved.points].reverse());
  });
  it("reports a stop over 100 m from the shape", () => {
    const s = setup([[40.002, -74], straight.points[2]!]);
    s.collector.add(timetable([s.trip]));
    expect(result(s).reasons).toEqual({ "off-shape": 1 });
  });
  it("reports trips without shapes and missing shapes", () => {
    const s = setup(undefined, "");
    s.collector.add(timetable([s.trip]));
    expect(result(s).reasons).toEqual({ "no-shape": 2 });
    s.trip.shapeId = "absent";
    s.collector.add(timetable([s.trip]));
    expect(result(s).reasons).toEqual({ "missing-or-invalid-shape": 2 });
  });
  it("rejects implausibly long detours", () => {
    const s = setup([straight.points[0]!, straight.points[2]!]);
    s.collector.add(timetable([s.trip]));
    expect(result(s, new Map([["s", { points: shapes.detour! }]])).reasons).toEqual({ "too-long": 1 });
  });
  it("chooses the most-travelled pattern then lexically smaller shape id", () => {
    const s = setup([straight.points[0]!, straight.points[2]!]);
    const other = { ...s.trip, tripId: "other", shapeId: "a" };
    const third = { ...other, tripId: "third" };
    s.feed.trips.push(other, third);
    const collector = new GeometryCollector("path", s.feed, s.network);
    collector.add(timetable([s.trip]));
    collector.add(timetable([other, third]));
    const map = new Map([["s", straight], ["a", curved]]);
    let output = finishGeometry("path", "g", collector.pairs, evaluateSource(collector, map, s.network));
    expect(lookupSegment(output.file, "path:0", "path:1")).toEqual(curved.points);
    const tied = new GeometryCollector("path", s.feed, s.network);
    tied.add(timetable([s.trip])); tied.add(timetable([other]));
    output = finishGeometry("path", "g", tied.pairs, evaluateSource(tied, map, s.network));
    expect(lookupSegment(output.file, "path:0", "path:1")).toEqual(curved.points);
  });
  it("a rejected popular candidate does not hide a valid alternative", () => {
    const s = setup([straight.points[0]!, straight.points[2]!]);
    const other = { ...s.trip, tripId: "other", shapeId: "bad" };
    const third = { ...other, tripId: "third" };
    s.feed.trips.push(other, third);
    const collector = new GeometryCollector("path", s.feed, s.network);
    collector.add(timetable([other, third])); collector.add(timetable([s.trip]));
    const output = finishGeometry("path", "g", collector.pairs, evaluateSource(collector, new Map([["s", straight], ["bad", { points: shapes.detour! }]]), s.network));
    expect(Object.keys(output.file.segments)).toHaveLength(1);
    expect(output.missing).toEqual([]);
  });
  it("produces identical JSON and gzip regardless of input iteration order", () => {
    const s = setup();
    s.collector.add(timetable([s.trip])); s.collector.add(timetable([s.trip], [0, 2]));
    const reversed = setup();
    reversed.collector.add(timetable([reversed.trip], [0, 2])); reversed.collector.add(timetable([reversed.trip]));
    expect(result(s).json).toBe(result(reversed).json);
    expect(result(s).gzip.equals(result(reversed).gzip)).toBe(true);
    expect(gunzipSync(result(s).gzip).toString()).toBe(result(s).json);
  });
});

describe("curated shapes for a feed without its own", () => {
  const curated = new Map([["r", curved]]);
  const ends = [straight.points[0]!, straight.points[2]!];
  function run(s: ReturnType<typeof setup>, lines: ReadonlyMap<string, Shape>, own = new Map<string, Shape>(), trips = [[s.trip]]) {
    const collector = new GeometryCollector("path", s.feed, s.network, lines);
    for (const group of trips) collector.add(timetable(group));
    return finishGeometry("path", "g", collector.pairs, evaluateSource(collector, own, s.network));
  }
  it("draws a trip without a shape from its line's curated one", () => {
    const output = run(setup(ends, ""), curated);
    expect(lookupSegment(output.file, "path:0", "path:1")).toEqual(curved.points);
    expect(output.missing).toEqual([]);
  });
  it("allows a curated shape a wider station offset than a feed's own, in both directions", () => {
    // About 110 m north of the track, like Journal Square in PATH's current file.
    const north: LatLon = [straight.points[0]![0] + 0.001, straight.points[1]![1]];
    const stops = [straight.points[0]!, north, straight.points[2]!];
    for (const points of [stops, [...stops].reverse()]) {
      const output = run(setup(points, ""), new Map([["r", straight]]));
      expect(output.missing).toEqual([]);
      expect(Object.keys(output.file.segments)).toHaveLength(2);
      expect(run(setup(points, "s"), new Map(), new Map([["s", straight]])).reasons).toMatchObject({ "off-shape": expect.any(Number) });
    }
  });
  it("also covers a shape the feed names but doesn't carry", () => {
    expect(lookupSegment(run(setup(ends, "absent"), curated).file, "path:0", "path:1")).toEqual(curved.points);
  });
  it("lets the feed's own shape win, even over a busier curated pattern", () => {
    const s = setup(ends, "s");
    const bare = [{ ...s.trip, tripId: "a", shapeId: undefined }, { ...s.trip, tripId: "b", shapeId: undefined }];
    s.feed.trips.push(...bare);
    const output = run(s, curated, new Map([["s", straight]]), [bare, [s.trip]]);
    expect(lookupSegment(output.file, "path:0", "path:1")).toEqual(ends);
  });
  it("reports a line it has no curated shape for, or one that misses the stops, as missing", () => {
    expect(run(setup(ends, ""), new Map([["other", curved]])).reasons).toEqual({ "no-shape": 1 });
    expect(run(setup([[40.002, -74], ends[1]!], ""), curated).reasons).toEqual({ "off-shape": 1 });
  });
  it("reads the curated file, and refuses a malformed one", () => {
    expect(parseCuratedShapes("f.json", JSON.stringify({ lines: { r: ends } }))).toEqual(new Map([["r", { points: ends }]]));
    for (const [text, why] of [["{", /f\.json: not valid JSON/], ["null", /non-empty "lines"/], ['{"lines":[]}', /non-empty "lines"/], ['{"lines":{}}', /non-empty "lines"/],
      ['{"lines":{"r":[[40,-74]]}}', /line r needs at least two points/], ['{"lines":{"r":[[40,-74],[91,-74]]}}', /line r point 2/], ['{"lines":{"r":[[40,-74],["40",-74]]}}', /line r point 2/]] as const) {
      expect(() => parseCuratedShapes("f.json", text)).toThrow(why);
    }
  });
  it("has a committed shape for every PATH line", () => {
    const read = (name: string) => readFileSync(new URL(`../../../../config/${name}`, import.meta.url), "utf8");
    const { feeds } = JSON.parse(read("agencies.json")) as { feeds: { path: { allowRoutes: string[] } } };
    expect([...parseCuratedShapes("path-shapes.json", read("path-shapes.json")).keys()].sort()).toEqual([...feeds.path.allowRoutes].sort());
  });
});

describe("simplification", () => {
  it("keeps endpoints and stays within 4 local metres on a densely sampled curve", () => {
    const points: LatLon[] = Array.from({ length: 501 }, (_, i) => [40 + 0.0004 * Math.sin(i / 500 * Math.PI * 3), -74 + i / 500 * 0.01]);
    const kept = simplify(points);
    expect(kept[0]).toEqual(points[0]); expect(kept.at(-1)).toEqual(points.at(-1));
    expect(kept.length).toBeLessThan(points.length / 5);
    const origin: LatLon = [points.reduce((sum, p) => sum + p[0], 0) / points.length, points[0]![1]];
    const localKept = kept.map((p) => localPoint(p, origin));
    for (const p of points) {
      const local = localPoint(p, origin);
      const min = Math.min(...localKept.slice(1).map((b, i) => pointSegmentDistance(local, localKept[i]!, b)));
      expect(min).toBeLessThanOrEqual(4 + 1e-8);
    }
  });
  it("removes collinear points and handles degenerate endpoints", () => {
    expect(simplify(straight.points)).toEqual([straight.points[0], straight.points[2]]);
    expect(simplify([[40, -74], [40, -74], [40, -74]])).toEqual([[40, -74], [40, -74]]);
    expect(simplify([])).toEqual([]);
    expect(() => simplify(straight.points, -1)).toThrow();
  });
});

describe("streaming GTFS integration", () => {
  it("loads only referenced shapes and sorts shape point sequence", async () => {
    const map = await loadShapes(zipPath, new Set(["rail"]));
    expect([...map.keys()]).toEqual(["rail"]);
    expect(map.get("rail")).toEqual({ points: straight.points, distances: [0, 10, 20] });
  });
  it("carries shape metadata additively and builds exactly compiler-emitted pairs", async () => {
    const feed = await loadFeed("fixture", zipPath, { defaultAgency: "path", routeTypes: [2], allowRoutes: ["r", "b"], nonPassengerStops: ["x"] }, ["20261011"]);
    expect(feed.trips).toHaveLength(1);
    expect(feed.trips[0]!.shapeId).toBe("rail");
    expect(Array.from(feed.trips[0]!.sequences)).toEqual([1, 3, 4]);
    expect(Array.from(feed.trips[0]!.shapeDistances!)).toEqual([0, 10, 20]);
    expect(Array.from(feed.trips[0]!.arr)).toEqual([36000, 36120, 36180]);
    const network = setup([straight.points[0]!, straight.points[2]!], "rail", ["a", "c"]).network;
    const compiled = compileServiceDay("path", feed, feed.trips, "20261011", "g", new Map([["path:a", 0], ["path:c", 1]]), new Map([["path:r", 0]]));
    expect(compiled.droppedOccurrences).toBe(1);
    const collector = new GeometryCollector("path", feed, network);
    collector.add(compiled.timetable);
    const output = await buildGeometry("path", "g", [{ collector, zipPath }], network);
    expect(Object.keys(output.file.segments)).toEqual(["path:a>path:c"]);
    expect(output.missing).toEqual([]);
    expect(lookupSegment(output.file, "path:a", "path:c")).toEqual([straight.points[0], straight.points[2]]);
  });
  it("rejects malformed geometry and ignores inconsistent shape distance units", async () => {
    async function* rows() {
      yield { shape_id: "bad", shape_pt_lat: "", shape_pt_lon: "0", shape_pt_sequence: "1" };
      yield { shape_id: "bad", shape_pt_lat: "0", shape_pt_lon: "1", shape_pt_sequence: "2" };
      yield { shape_id: "ok", shape_pt_lat: "40", shape_pt_lon: "-74", shape_pt_sequence: "1", shape_dist_traveled: "10" };
      yield { shape_id: "ok", shape_pt_lat: "40", shape_pt_lon: "-73.998", shape_pt_sequence: "2", shape_dist_traveled: "0" };
    }
    const map = await readShapes(rows(), new Set(["bad", "ok"]));
    expect(map.has("bad")).toBe(false);
    expect(map.get("ok")!.distances).toBeUndefined();
  });
});
