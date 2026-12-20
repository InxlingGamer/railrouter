import { encodePolyline, segmentKey, type GeometryFile, type Itinerary, type StopEvent, type TransitLeg } from "@railrouter/core";
import { describe, expect, it } from "vitest";
import { buildMapFeatures, namespacesOf, stopIdsOf } from "./map-features.ts";

// Synthetic itinerary and coordinates (not agency data).
const ev = (stopId: string, seq: number): StopEvent => ({ stopId, stopName: stopId, stopSequence: seq, time: { scheduledMs: seq * 60_000, source: "scheduled" } });
const ride = (route: string, color: string, stops: string[]): TransitLeg => ({
  kind: "transit",
  agency: route.startsWith("lirr:") ? "lirr" : "path",
  mode: "subway",
  routeId: route,
  routeName: route,
  routeColor: color,
  tripId: `${route}:t`,
  serviceDate: "20261012",
  headsign: "x",
  trainNumber: "",
  board: ev(stops[0]!, 1),
  intermediate: stops.slice(1, -1).map((s, i) => ev(s, i + 2)),
  alight: ev(stops[stops.length - 1]!, stops.length),
});

const itinerary: Itinerary = {
  key: "k",
  departureMs: 0,
  arrivalMs: 1,
  transfers: 1,
  walkSec: 120,
  minSpareSec: 60,
  labels: [],
  legs: [
    ride("path:A", "ff0000", ["path:1", "path:2", "path:3"]),
    { kind: "transfer", fromStopId: "path:3", toStopId: "lirr:9", fromStopName: "c", toStopName: "n", walkSec: 120, requiredSec: 300, availableSec: 360, rule: "walk" },
    ride("lirr:B", "00ff00", ["lirr:9", "lirr:8"]),
  ],
};
const coords: Record<string, [number, number]> = { "path:1": [40.0, -74.0], "path:2": [40.1, -74.0], "path:3": [40.2, -74.0], "lirr:9": [40.2, -74.01], "lirr:8": [40.3, -74.01] };

describe("buildMapFeatures", () => {
  const geo = new Map<string, GeometryFile>([
    // 1→2 has a curved shape; 2→3 has none (straight fallback). Stored from the smaller id.
    ["path", { version: 1, ns: "path", generation: "g", segments: { [segmentKey("path:2", "path:1")]: encodePolyline([[40.0, -74.0], [40.05, -74.02], [40.1, -74.0]]) } }],
    // LIRR pair stored lexically: lirr:8 < lirr:9, so the leg 9→8 must be reversed.
    ["lirr", { version: 1, ns: "lirr", generation: "g", segments: { [segmentKey("lirr:9", "lirr:8")]: encodePolyline([[40.3, -74.01], [40.25, -74.03], [40.2, -74.01]]) } }],
  ]);
  const f = buildMapFeatures(itinerary, coords, geo);

  it("follows shapes, falls back to straight lines and flags them", () => {
    const rides = f.lines.filter((l) => l.properties.kind === "ride");
    expect(rides).toHaveLength(3);
    expect(rides[0]!.geometry.coordinates).toEqual([[-74, 40], [-74.02, 40.05], [-74, 40.1]]);
    expect(rides[1]!.properties.approx).toBe(true);
    expect(rides[1]!.geometry.coordinates).toEqual([[-74, 40.1], [-74, 40.2]]);
    expect(f.approxSections).toBe(1);
  });

  it("reverses stored segments for the travel direction", () => {
    const lirr = f.lines.find((l) => l.properties.leg === 2)!;
    expect(lirr.geometry.coordinates[0]).toEqual([-74.01, 40.2]);
    expect(lirr.geometry.coordinates.at(-1)).toEqual([-74.01, 40.3]);
  });

  it("draws the walk and marks origin, transfers and destination", () => {
    expect(f.lines.filter((l) => l.properties.kind === "walk")).toHaveLength(1);
    const kinds = Object.fromEntries(f.points.map((p) => [p.properties.name, p.properties.kind]));
    expect(kinds).toEqual({ "path:1": "origin", "path:2": "stop", "path:3": "transfer", "lirr:9": "transfer", "lirr:8": "destination" });
    expect(f.bounds).toEqual([[-74.03, 40], [-74, 40.3]]);
    expect(f.legBounds.get(1)).toEqual([[-74.01, 40.2], [-74, 40.2]]);
  });

  it("labels the trip ends and each change, midway along a walk", () => {
    expect(f.labels.map((l) => [l.kind, l.title, l.detail])).toEqual([
      ["origin", "path:1", undefined],
      ["transfer", "c → n (LIRR)", "Change · 2 min walk"],
      ["destination", "lirr:8", undefined],
    ]);
    expect(f.labels[1]!.at).toEqual([-74.005, 40.2]);
    expect(f.labels[1]!.leg).toBe(1);
  });

  it("skips sections whose stops have no coordinates and reports them", () => {
    const g = buildMapFeatures(itinerary, { ...coords, "path:3": undefined as never }, new Map());
    expect(g.unplaced).toEqual(["path:3"]);
    expect(g.lines.every((l) => !l.geometry.coordinates.some((c) => c === undefined))).toBe(true);
  });

  it("lists stops and namespaces", () => {
    expect(stopIdsOf(itinerary).sort()).toEqual(["lirr:8", "lirr:9", "path:1", "path:2", "path:3"]);
    expect(namespacesOf(itinerary)).toEqual(["path", "lirr"]);
  });
});
