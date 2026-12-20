import type { PlanResult } from "@railrouter/core";
import { describe, expect, it } from "vitest";
import { pinPreview, searchTimeMs } from "./planner.ts";

describe("search date and time", () => {
  it.each([
    ["", "08:00"], ["2026-10-12", ""], ["garbage", "08:00"], ["2026-10-12", "garbage"],
    ["2026-02-30", "08:00"], ["2026-02-29", "08:00"], ["2026-13-01", "08:00"],
    ["2026-00-01", "08:00"], ["2026-10-00", "08:00"], ["0000-10-12", "08:00"],
    ["2026-10-12", "24:00"], ["2026-10-12", "08:60"], ["2026-10-12", "8:00"],
  ])("rejects invalid controls (%s, %s) without throwing", (date, time) => {
    expect(searchTimeMs(date, time)).toBeUndefined();
  });

  it("uses New York wall clock regardless of the device timezone", () => {
    expect(searchTimeMs("2026-10-12", "08:00")).toBe(Date.parse("2026-10-12T12:00:00Z"));
    expect(searchTimeMs("2028-02-29", "23:59")).toBe(Date.parse("2028-03-01T04:59:00Z"));
  });

  it("keeps the core DST policy for repeated and nonexistent times", () => {
    expect(searchTimeMs("2026-11-01", "01:30")).toBe(Date.parse("2026-11-01T05:30:00Z"));
    expect(searchTimeMs("2027-03-14", "02:30")).toBe(Date.parse("2027-03-14T07:30:00Z"));
  });
});

describe("pin preview coverage", () => {
  it.each<PlanResult["status"]>([
    { kind: "ok" }, { kind: "no-service" }, { kind: "timetable-unavailable", agencies: ["path"], dates: ["20261012"] },
  ])("preserves planning status and missing timetables ($kind)", (status) => {
    const missingTimetables: PlanResult["missingTimetables"] = [{ agency: "path", date: "20261012" }];
    expect(pinPreview({ status, missingTimetables, itineraries: [], rejected: [] })).toEqual({ state: "ready", status, missingTimetables, source: "scheduled" });
  });
});
