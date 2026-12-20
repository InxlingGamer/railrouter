import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { serviceDayOriginMs, wallClockToMs, type Network, type ServiceDayTimetable } from "@railrouter/core";
import { matchHblrBoard, matchNjtRailBoard, parseNjtRailTime, parseUsDateTime } from "./njt.ts";

const D = "20261011";
const at = (h: number, m: number) => wallClockToMs(D, h, m);

function network(): Network {
  return {
    version: "t", builtAt: "", agencies: [], feeds: [], floorSec: 300, complexes: [], transfers: [],
    stops: [
      { id: "njt-rail:63", agency: "njt-rail", name: "Hoboken", lat: 0, lon: 0, complex: 0, code: "HB" },
      { id: "njt-rail:50", agency: "njt-rail", name: "Ridgewood", lat: 0, lon: 0, complex: 1, code: "RW" },
      { id: "njt-hblr:38442", agency: "njt-hblr", name: "9th Street", lat: 0, lon: 0, complex: 2, code: "9TH ST." },
      { id: "njt-hblr:37001", agency: "njt-hblr", name: "West Side Avenue", lat: 0, lon: 0, complex: 3, code: "WSIDEAVE" },
    ],
    routes: [
      { id: "njt-rail:6", agency: "njt-rail", mode: "rail", shortName: "Main/Port Jervis", longName: "", color: "FFD411", textColor: "000000" },
      { id: "njt-hblr:4", agency: "njt-hblr", mode: "lightrail", shortName: "HBLR", longName: "", color: "008080", textColor: "FFFFFF" },
    ],
  };
}

function timetable(): ServiceDayTimetable {
  const o = (h: number, m: number) => (at(h, m) - serviceDayOriginMs(D)) / 1000;
  return {
    date: D, networkVersion: "t",
    trips: [
      { id: "njt-rail:2153746", route: 0, headsign: "Ridgewood", trainNumber: "1801", directionId: 1 },
      { id: "njt-hblr:880", route: 1, headsign: "West Side Avenue", trainNumber: "", directionId: 0 },
      { id: "njt-hblr:881", route: 1, headsign: "Tonnelle Avenue", trainNumber: "", directionId: 1 },
    ],
    patterns: [
      { route: 0, stops: Int32Array.from([0, 1]), sequences: Int32Array.from([1, 9]), flags: new Uint8Array(2), trips: Int32Array.of(0), arrivals: Int32Array.from([o(0, 21), o(1, 0)]), departures: Int32Array.from([o(0, 21), o(1, 0)]) },
      { route: 1, stops: Int32Array.from([2, 3]), sequences: Int32Array.from([5, 20]), flags: new Uint8Array(2), trips: Int32Array.of(1), arrivals: Int32Array.from([o(0, 6), o(0, 30)]), departures: Int32Array.from([o(0, 6), o(0, 30)]) },
      { route: 1, stops: Int32Array.from([3, 2]), sequences: Int32Array.from([1, 9]), flags: new Uint8Array(2), trips: Int32Array.of(2), arrivals: Int32Array.from([o(23, 50) - 86400, o(0, 6)]), departures: Int32Array.from([o(23, 50) - 86400, o(0, 6)]) },
    ],
  };
}

describe("NJT time formats", () => {
  it("parses RailData and BUSDV2 timestamps as New York time", () => {
    expect(parseNjtRailTime("11-Oct-2026 12:21:00 AM")).toBe(at(0, 21));
    expect(parseNjtRailTime("11-Oct-2026 1:05:00 PM")).toBe(at(13, 5));
    expect(parseNjtRailTime("11-Oct-2026 1:05:40 PM")).toBe(at(13, 5) + 40_000);
    expect(parseNjtRailTime("11-Oct-2026 1:05 PM")).toBe(at(13, 5));
    expect(parseUsDateTime("10/11/2026 12:06:00 AM")).toBe(at(0, 6));
    expect(parseNjtRailTime("garbage")).toBeUndefined();
  });

  it("parses every departure on the recorded Hoboken board", () => {
    const board = JSON.parse(readFileSync(new URL("../test/fixtures/recorded-20261011/njt-board-HB.json", import.meta.url), "utf8"));
    expect(board.ITEMS.length).toBeGreaterThan(10);
    expect(board.ITEMS.every((i: { SCHED_DEP_DATE: string }) => parseNjtRailTime(i.SCHED_DEP_DATE) !== undefined)).toBe(true);
  });
});

describe("RailData station board", () => {
  const board = (extra: Record<string, string> = {}) => ({ STATION_2CHAR: "HB", ITEMS: [{ SCHED_DEP_DATE: "11-Oct-2026 12:21:00 AM", TRAIN_ID: "1801", TRACK: "11", STATUS: " ", LAST_MODIFIED: "11-Oct-2026 12:01:46 AM", ...extra }] });

  it("attaches the track to the exact train", () => {
    const r = matchNjtRailBoard(board(), [timetable()], network());
    expect(r.matched).toBe(1);
    expect(r.updates[0]).toMatchObject({ feed: "njt-rail", tripId: "njt-rail:2153746", stops: [{ stopId: "njt-rail:63", stopSequence: 1, track: "11" }] });
  });

  it("marks cancelled trains", () => {
    const r = matchNjtRailBoard(board({ STATUS: "CANCELLED", TRACK: "" }), [timetable()], network());
    expect(r.updates[0]!.status).toBe("canceled");
  });

  it("emits a running row without TRACK and keeps full observation precision for reinstatement", () => {
    const canceled = matchNjtRailBoard(board({ STATUS: "CANCELLED", LAST_MODIFIED: "11-Oct-2026 12:01:10 AM" }), [timetable()], network()).updates[0]!;
    const running = matchNjtRailBoard(board({ STATUS: "ON TIME", TRACK: "", LAST_MODIFIED: "11-Oct-2026 12:01:40 AM" }), [timetable()], network()).updates[0]!;
    expect(running.status).toBe("scheduled");
    expect(running.stops[0]).not.toHaveProperty("track");
    expect(running.observedAtMs - canceled.observedAtMs).toBe(30_000);
    expect(matchNjtRailBoard({ STATION_2CHAR: "HB", ITEMS: [] }, [timetable()], network()).updates).toEqual([]);
  });

  it("refuses a train number at the wrong time", () => {
    const r = matchNjtRailBoard(board({ SCHED_DEP_DATE: "11-Oct-2026 12:41:00 AM" }), [timetable()], network());
    expect(r.updates).toEqual([]);
    expect(r.unmatched).toBe(1);
  });
});

describe("HBLR stop board", () => {
  const dv = (vehicle: string, status: string, header = "WEST SIDE AVENUE") => ({ DVTrip: [{ header, sched_dep_time: "10/11/2026 12:06:00 AM", departurestatus: status, vehicle_id: vehicle }] });

  it("uses a countdown only when a vehicle is assigned", () => {
    expect(matchHblrBoard(dv("EMPTY", "12:06 AM"), "9TH ST.", [timetable()], network(), at(0, 0)).updates).toEqual([]);
    const r = matchHblrBoard(dv("123", "12:09 AM"), "9TH ST.", [timetable()], network(), at(0, 0));
    expect(r.updates[0]).toMatchObject({ feed: "njt-hblr", tripId: "njt-hblr:880", stops: [{ stopId: "njt-hblr:38442", departureMs: at(0, 9) }] });
  });

  it("distinguishes trains at the same minute by destination", () => {
    const r = matchHblrBoard(dv("123", "12:08 AM", "TONNELLE AVENUE"), "9TH ST.", [timetable()], network(), at(0, 0));
    expect(r.updates[0]!.tripId).toBe("njt-hblr:881");
  });

  it("ignores destinations it cannot match", () => {
    const r = matchHblrBoard(dv("123", "12:08 AM", "BAYONNE"), "9TH ST.", [timetable()], network(), at(0, 0));
    expect(r.updates).toEqual([]);
    expect(r.unmatched).toBe(1);
  });
});
