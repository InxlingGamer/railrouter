import { describe, expect, it } from "vitest";
import { daysAfter, laterDayLabel, zoneIfChanging } from "./day";

const ny = (iso: string) => Date.parse(iso); // ISO with explicit offset

describe("day markers", () => {
  it("counts New York calendar days, not 24 h spans", () => {
    expect(daysAfter(ny("2026-10-12T01:41:00-04:00"), ny("2026-10-11T23:30:00-04:00"))).toBe(1);
    expect(daysAfter(ny("2026-10-11T23:59:00-04:00"), ny("2026-10-11T00:01:00-04:00"))).toBe(0);
  });

  it("labels later days", () => {
    const now = ny("2026-10-11T23:30:00-04:00");
    expect(laterDayLabel(ny("2026-10-11T23:45:00-04:00"), now)).toBe("");
    expect(laterDayLabel(ny("2026-10-12T05:21:00-04:00"), now)).toBe("Tomorrow");
    expect(laterDayLabel(ny("2026-10-13T08:00:00-04:00"), now)).toBe("Tue, Oct 13");
  });

  it("shows EDT/EST only around a clock change", () => {
    expect(zoneIfChanging(ny("2026-10-12T08:00:00-04:00"))).toBe("");
    expect(zoneIfChanging(ny("2026-10-31T23:00:00-04:00"))).toBe("");
    expect(zoneIfChanging(ny("2026-11-01T01:30:00-04:00"))).toBe("EDT");
    expect(zoneIfChanging(ny("2026-11-01T01:30:00-05:00"))).toBe("EST");
  });
});
