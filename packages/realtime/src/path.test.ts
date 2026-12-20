import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { serviceDayOriginMs, type Network, type ServiceDayTimetable } from "@railrouter/core";
import { matchPath, parseRidePath, pathDeparturesAt, pathStationCode } from "./path.ts";

const D = "20261009";
const at = (sec: number) => serviceDayOriginMs(D) + sec * 1000;

function network(): Network {
  const stop = (id: string, name: string) => ({ id, agency: "path" as const, name, lat: 0, lon: 0, complex: 0 });
  return {
    version: "t", builtAt: "", agencies: [], feeds: [], floorSec: 300, complexes: [], transfers: [],
    stops: [stop("path:hob", "Hoboken"), stop("path:chr", "Christopher Street"), stop("path:33", "33rd Street")],
    routes: [{ id: "path:BLU", agency: "path", mode: "subway", shortName: "HOB–33", longName: "", color: "4D92FB", textColor: "FFFFFF" }],
  };
}

/** HOB → 33rd St trips every `headway` seconds from 13:00. */
function timetable(headway: number, count = 4): ServiceDayTimetable {
  const arr: number[] = [];
  for (let t = 0; t < count; t++) arr.push(46800 + t * headway, 46800 + t * headway + 300, 46800 + t * headway + 900);
  return {
    date: D, networkVersion: "t",
    trips: Array.from({ length: count }, (_, t) => ({ id: `path:t${t}`, route: 0, headsign: "33rd Street", trainNumber: "", directionId: 0 })),
    patterns: [{ route: 0, stops: Int32Array.from([0, 1, 2]), sequences: Int32Array.from([1, 2, 3]), flags: new Uint8Array(3), trips: Int32Array.from({ length: count }, (_, t) => t), arrivals: Int32Array.from(arr), departures: Int32Array.from(arr) }],
  };
}

const countdown = (sec: number, station = "HOB") => ({ station, target: "33S", lineColor: "4D92FB", predictedMs: at(sec), observedAtMs: at(46700) });

describe("PATH ridepath.json", () => {
  it("parses the recorded snapshot", () => {
    const json = JSON.parse(readFileSync(new URL("../test/fixtures/recorded-20261009/path-ridepath.json", import.meta.url), "utf8"));
    const c = parseRidePath(json);
    expect(c.length).toBeGreaterThan(20);
    expect(new Set(c.map((x) => x.station)).size).toBeGreaterThanOrEqual(12);
    expect(c.every((x) => x.predictedMs >= x.observedAtMs)).toBe(true);
  });

  it("matches a countdown to the scheduled trip and only adjusts that departure", () => {
    const r = matchPath([countdown(46800 + 120)], [timetable(900)], network());
    expect(r.updates).toHaveLength(1);
    expect(r.updates[0]).toMatchObject({ feed: "path", tripId: "path:t0", stops: [{ stopId: "path:hob", stopSequence: 1, departureMs: at(46920) }] });
  });

  it("matches the same train at several stations into one update", () => {
    const r = matchPath([countdown(46800 + 60), countdown(47100 + 60, "CHR")], [timetable(900)], network());
    expect(r.updates).toHaveLength(1);
    expect(r.updates[0]!.stops.map((s) => s.stopId)).toEqual(["path:hob", "path:chr"]);
  });

  it("refuses ambiguous matches when trains are close together", () => {
    // 4-minute headway: a countdown 2 minutes after one train is also 2 minutes before the next.
    const r = matchPath([countdown(46800 + 120)], [timetable(240)], network());
    expect(r.updates).toHaveLength(0);
    expect(r.ambiguous).toBe(1);
  });

  it("refuses a countdown on a later train's time when the earlier one could be running late (C7 H7)", () => {
    // 5-minute headway: a countdown at exactly the second train's time may be the first train 5 min late.
    const r = matchPath([countdown(46800 + 300)], [timetable(300)], network());
    expect(r.updates).toHaveLength(0);
    expect(r.ambiguous).toBe(1);
  });

  it("ignores wrong line colours and destinations", () => {
    const r = matchPath([{ ...countdown(46800), lineColor: "D93A30" }, { ...countdown(46800), target: "WTC" }], [timetable(900)], network());
    expect(r.updates).toHaveLength(0);
    expect(r.unmatched).toBe(2);
  });
});

describe("PATH live departures board (no timetable, ADR-014 #5)", () => {
  // Synthetic countdowns; only their order and times matter.
  const now = at(46800);
  const c = (station: string, target: string, sec: number, color = "4D92FB") => ({ station, target, lineColor: color, predictedMs: at(sec), observedAtMs: at(46790) });
  it("lists a station's next departures soonest first, without past or duplicate entries", () => {
    const list = [c("HOB", "33S", 47100), c("HOB", "WTC", 46900, "65C100"), c("HOB", "33S", 46700), c("JSQ", "33S", 46850), c("HOB", "33S", 47110), c("HOB", "33S", 46770)];
    const deps = pathDeparturesAt(list, "HOB", now);
    expect(deps.map((d) => [d.target, d.predictedMs - now])).toEqual([["33S", -30_000], ["WTC", 100_000], ["33S", 300_000]]);
    expect(pathDeparturesAt(list, "HOB", now, 1)).toHaveLength(1);
    expect(pathDeparturesAt(list, "NWK", now)).toEqual([]);
  });
  it("maps station names to PATH codes", () => {
    expect(pathStationCode("Journal Square")).toBe("JSQ");
    expect(pathStationCode("Secaucus")).toBeUndefined();
  });
});
