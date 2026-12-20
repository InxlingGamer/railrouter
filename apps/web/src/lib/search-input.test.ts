import { describe, expect, it } from "vitest";
import { isAmbiguousTime, outsideTimetableRange, searchTimeMs, timetableBounds, timetableRangeHint, timetableUnavailableMessage } from "./search-input.ts";

describe("repeated New York wall clocks", () => {
  it.each(["01:00", "01:30", "01:59"])("selects both occurrences of %s on DST-end night", (time) => {
    const first = searchTimeMs("2026-11-01", time)!;
    expect(isAmbiguousTime("2026-11-01", time)).toBe(true);
    expect(searchTimeMs("2026-11-01", time, "first")).toBe(first);
    expect(searchTimeMs("2026-11-01", time, "second")).toBe(first + 3600_000);
  });

  it("maps the first to EDT and the second to EST", () => {
    expect(searchTimeMs("2026-11-01", "01:30")).toBe(Date.parse("2026-11-01T05:30:00Z"));
    expect(searchTimeMs("2026-11-01", "01:30", "second")).toBe(Date.parse("2026-11-01T06:30:00Z"));
    expect(isAmbiguousTime("2027-11-07", "01:30")).toBe(true);
  });

  it.each([
    ["2026-11-01", "00:59"], ["2026-11-01", "02:00"], ["2026-10-31", "01:30"],
    ["2026-11-02", "01:30"], ["2027-03-14", "02:30"], ["2026-02-30", "01:30"], ["", ""],
  ])("does not offer or apply a second occurrence for %s %s", (date, time) => {
    expect(isAmbiguousTime(date, time)).toBe(false);
    expect(searchTimeMs(date, time, "second")).toBe(searchTimeMs(date, time));
  });
});

describe("loaded timetable dates", () => {
  const dates = ["20261010", "20261012", "20261025"];
  it("bounds inputs using the first and last built dates, inclusively", () => {
    expect(timetableBounds(dates)).toEqual({ min: "2026-10-10", max: "2026-10-25" });
    expect(timetableBounds([])).toBeUndefined();
    expect(outsideTimetableRange("2026-10-10", dates)).toBe(false);
    expect(outsideTimetableRange("2026-10-25", dates)).toBe(false);
    expect(outsideTimetableRange("2026-10-09", dates)).toBe(true);
    expect(outsideTimetableRange("2026-10-26", dates)).toBe(true);
  });
  it("uses New York calendar labels for both range ends", () => {
    expect(timetableRangeHint("2026-10-26", dates)).toBe("Timetables are loaded through Sun, Oct 25.");
    expect(timetableRangeHint("2026-10-09", dates)).toBe("Timetables are loaded from Sat, Oct 10 through Sun, Oct 25.");
    expect(timetableRangeHint("2026-10-12", [])).toBe("No timetables are loaded yet.");
  });
  it("distinguishes build limits, gaps, and missing agency feeds", () => {
    expect(timetableUnavailableMessage("2026-10-26", dates, [{ date: "20261025" }], []))
      .toBe("Timetables for that date aren't loaded yet — RailRouter covers through Sun, Oct 25.");
    expect(timetableUnavailableMessage("2026-10-11", dates, [{ date: "20261010" }], []))
      .toContain("aren't loaded yet");
    expect(timetableUnavailableMessage("2026-10-12", dates, [{ date: "20261012" }], []))
      .toContain("agencies haven't published");
    expect(timetableUnavailableMessage("2026-10-10", dates, [{ date: "20261009" }], []))
      .toContain("aren't loaded yet");
    expect(timetableUnavailableMessage("2026-10-12", dates, [], ["subway"]))
      .toContain("Only regular schedules");
    expect(timetableUnavailableMessage("2026-10-12", dates, [], []))
      .not.toContain("haven't published");
    expect(timetableUnavailableMessage("2026-10-12", [], [], []))
      .not.toContain("haven't published");
  });
});
