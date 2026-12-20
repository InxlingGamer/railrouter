import { describe, expect, it } from "vitest";
import { parseGtfsTime } from "./gtfs-time.ts";
import { repairMidnightWrap } from "./load-feed.ts";

const trip = (times: string[]) => ({
  tripId: "t",
  stopTimes: times.map((t) => ({ arr: parseGtfsTime(t), dep: parseGtfsTime(t) })),
});

describe("repairMidnightWrap", () => {
  it("leaves monotonic trips untouched", () => {
    const t = trip(["23:50:00", "24:05:00", "24:10:00"]);
    expect(repairMidnightWrap("x", t)).toBe(false);
    expect(t.stopTimes.map((s) => s.arr)).toEqual([85800, 86700, 87000]);
  });

  it("adds 24h after a wrap to 00:xx (PATH style)", () => {
    const t = trip(["23:55:00", "23:58:00", "00:01:00", "00:07:00"]);
    expect(repairMidnightWrap("path", t)).toBe(true);
    expect(t.stopTimes.map((s) => s.arr)).toEqual([86100, 86280, 86460, 86820]);
  });

  it("rejects a small backwards step instead of guessing", () => {
    expect(() => repairMidnightWrap("x", trip(["10:05:00", "10:03:00"]))).toThrow(/backwards/);
  });
});

describe("bus substitutions on rail routes", () => {
  it("matches agency bus markers but not station names", async () => {
    const { BUS_HEADSIGN } = await import("./load-feed.ts");
    for (const h of ["West Hempstead (Bus)", "Valley Stream (BUS)", "Shuttle Bus to Hoboken", "Buses replace trains"]) expect(BUS_HEADSIGN.test(h)).toBe(true);
    for (const h of ["Flatbush Av-Brooklyn College", "42 St-Port Authority Bus Terminal", "Bushwick Av", "Hoboken"]) expect(BUS_HEADSIGN.test(h)).toBe(false);
  });
});
