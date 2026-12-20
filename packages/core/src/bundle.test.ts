import { describe, expect, it } from "vitest";
import { decodeTimetable, encodeTimetable, mergeTimetables } from "./bundle.ts";
import type { ServiceDayTimetable } from "./model.ts";
import { VarintReader, VarintWriter } from "./varint.ts";

const tt = (): ServiceDayTimetable => ({
  date: "20261013",
  networkVersion: "test",
  trips: [
    { id: "lirr:A", route: 0, headsign: "Babylon", trainNumber: "1601", directionId: 0 },
    { id: "lirr:B", route: 0, headsign: "Babylon", trainNumber: "1603", directionId: 0 },
  ],
  patterns: [
    {
      route: 0,
      stops: Int32Array.from([5, 2, 9]),
      sequences: Int32Array.from([1, 2, 4]),
      flags: Uint8Array.from([0, 2, 1]),
      trips: Int32Array.from([0, 1]),
      // trip A starts on the previous service day (negative) and crosses 24:00 in trip B
      arrivals: Int32Array.from([-600, 300, 900, 85800, 86700, 87300]),
      departures: Int32Array.from([-600, 360, 900, 85800, 86760, 87300]),
    },
  ],
});

describe("varint", () => {
  it("round-trips unsigned, signed and strings", () => {
    const w = new VarintWriter();
    const nums = [0, 1, 127, 128, 300, 86_400, 2 ** 40];
    nums.forEach((n) => w.uint(n));
    [-1, 0, 5, -86_400].forEach((n) => w.int(n));
    w.string("Hoboken–Terminal ✓");
    const r = new VarintReader(w.bytes());
    expect(nums.map(() => r.uint())).toEqual(nums);
    expect([r.int(), r.int(), r.int(), r.int()]).toEqual([-1, 0, 5, -86_400]);
    expect(r.string()).toBe("Hoboken–Terminal ✓");
    expect(r.done).toBe(true);
  });
});

describe("timetable bundle", () => {
  it("round-trips exactly, including negative and >24h times", () => {
    const original = tt();
    const decoded = decodeTimetable(encodeTimetable(original));
    expect(decoded).toEqual(original);
  });

  it("refuses non-monotonic trips", () => {
    const bad = tt();
    bad.patterns[0]!.arrivals[2] = 100;
    expect(() => encodeTimetable(bad)).toThrow(/non-monotonic/);
  });

  it("merges agency parts with trip index offsets", () => {
    const merged = mergeTimetables([tt(), tt()]);
    expect(merged.trips).toHaveLength(4);
    expect([...merged.patterns[1]!.trips]).toEqual([2, 3]);
  });
});
