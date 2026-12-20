import { describe, expect, it } from "vitest";
import { savedRangeLabel } from "./offline.ts";

describe("savedRangeLabel", () => {
  it("joins consecutive days into a range, across a month end", () => {
    expect(savedRangeLabel(["20261030", "20261031", "20261101"])).toBe("Fri, Oct 30 – Sun, Nov 1");
  });
  it("lists separate runs and single days, sorted and de-duplicated", () => {
    expect(savedRangeLabel(["20261012", "20261009", "20261009"])).toBe("Fri, Oct 9, Mon, Oct 12");
  });
  it("is empty for no dates", () => {
    expect(savedRangeLabel([])).toBe("");
  });
});
