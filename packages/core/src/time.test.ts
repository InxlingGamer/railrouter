import { describe, expect, it } from "vitest";
import { addDays, fromServiceSeconds, localDateOf, serviceDayOriginMs, toServiceSeconds, wallClockToMs } from "./time.ts";

const iso = (ms: number) => new Date(ms).toISOString();

describe("service day origin (noon minus 12h, America/New_York)", () => {
  it("equals local midnight on an ordinary EDT day", () => {
    expect(iso(serviceDayOriginMs("20261013"))).toBe("2026-10-13T04:00:00.000Z");
  });
  it("equals local midnight on an ordinary EST day", () => {
    expect(iso(serviceDayOriginMs("20261110"))).toBe("2026-11-10T05:00:00.000Z");
  });
  it("is 23:00 local the previous evening on DST-end day (2026-11-01)", () => {
    // Noon EST = 17:00Z; minus 12 h = 05:00Z = 01:00 EDT on Nov 1 → GTFS 01:00:00 is 1 h after origin.
    expect(iso(serviceDayOriginMs("20261101"))).toBe("2026-11-01T05:00:00.000Z");
    // A GTFS time of 13:00:00 on DST-end day is 1:00 PM EST.
    expect(iso(fromServiceSeconds("20261101", 13 * 3600))).toBe("2026-11-01T18:00:00.000Z");
  });
  it("handles DST start (2027-03-14)", () => {
    expect(iso(fromServiceSeconds("20270314", 13 * 3600))).toBe("2027-03-14T17:00:00.000Z"); // 1 PM EDT
  });
  it("supports times past 24:00", () => {
    // 25:21:00 on Oct 13 = 01:21 EDT on Oct 14
    expect(iso(fromServiceSeconds("20261013", 25 * 3600 + 21 * 60))).toBe("2026-10-14T05:21:00.000Z");
    expect(toServiceSeconds("20261013", Date.parse("2026-10-14T05:21:00Z"))).toBe(25 * 3600 + 21 * 60);
  });
});

describe("date helpers", () => {
  it("adds days across month and year boundaries", () => {
    expect(addDays("20261031", 1)).toBe("20261101");
    expect(addDays("20270101", -1)).toBe("20261231");
  });
  it("finds the local date of an instant", () => {
    expect(localDateOf(Date.parse("2026-10-14T03:30:00Z"))).toBe("20261013"); // 11:30 PM EDT
  });
});

describe("wallClockToMs", () => {
  it("converts ordinary times", () => {
    expect(iso(wallClockToMs("20261013", 8, 0))).toBe("2026-10-13T12:00:00.000Z");
    expect(iso(wallClockToMs("20261215", 23, 30))).toBe("2026-12-16T04:30:00.000Z");
  });
  it("resolves the repeated 1:30 AM on DST-end night to the first (EDT) occurrence", () => {
    expect(iso(wallClockToMs("20261101", 1, 30))).toBe("2026-11-01T05:30:00.000Z");
  });
  it("moves a nonexistent spring-forward time forward", () => {
    expect(iso(wallClockToMs("20270314", 2, 30))).toBe("2027-03-14T07:30:00.000Z"); // 3:30 EDT
  });
});
