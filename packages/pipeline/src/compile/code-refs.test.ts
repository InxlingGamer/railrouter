import { describe, expect, it } from "vitest";
import { codeIndex, conflictingRouteIds, conflictingStopIds, resolveCodeRefs } from "./code-refs.ts";

// Synthetic stops (not agency data): codes stay, numbers move, as in NJT's 2026-11-03 renumbering.
const stops = (rows: [string, string, string][]) => ({ stops: new Map(rows.map(([id, code, name]) => [id, { stop_id: id, stop_code: code, stop_name: name }])) });
const before = stops([["109", "NY", "New York Penn Station"], ["40", "EZ", "Elizabeth"]]);
const after = stops([["105", "NY", "NEW YORK PENN STATION"], ["41", "EZ", "ELIZABETH"], ["40", "EL", "ELBERON"]]);

describe("station code references", () => {
  it("resolve strings and object keys to the current stop ids", () => {
    const errors: string[] = [];
    const out = resolveCodeRefs({ members: ["njt-rail@NY", "lirr:237"], stopNames: { "njt-rail@EZ": "Elizabeth" } }, codeIndex([{ ns: "njt-rail", feed: after }]), errors);
    expect(out).toEqual({ members: ["njt-rail:105", "lirr:237"], stopNames: { "njt-rail:41": "Elizabeth" } });
    expect(errors).toEqual([]);
  });

  it("report codes that are missing or shared by several stops", () => {
    const errors: string[] = [];
    const index = codeIndex([{ ns: "njt-rail", feed: after }, { ns: "njt-rail", feed: stops([["900", "NY", "Duplicate"]]) }]);
    expect(resolveCodeRefs(["njt-rail@NY", "njt-rail@ZZ", "njt-rail@ZZ"], index, errors)).toEqual(["njt-rail@NY", "njt-rail@ZZ", "njt-rail@ZZ"]);
    expect(errors).toEqual(["Code reference njt-rail@NY is ambiguous (stops 105, 900)", "Code reference njt-rail@ZZ matches no stop_code in the feed"]);
  });

  it("find ids a predecessor file used for a different station", () => {
    expect(conflictingStopIds(before, after)).toEqual(["40"]);
    expect(conflictingStopIds(after, after)).toEqual([]);
  });
});

describe("predecessor route ids", () => {
  // Synthetic routes: NJT numbers lines by position, so one line dropping out shifts the ids after it.
  const routes = (rows: [string, string, string][]) => ({ routes: new Map(rows.map(([routeId, key, longName]) => [routeId, { routeId, key, agency: "njt-rail", routeType: 2, shortName: key, longName, color: "000000", textColor: "FFFFFF" }])) });
  const before = routes([["8", "MNEG", "Gladstone Branch"], ["9", "MRL", "Meadowlands Rail Line"], ["14", "PASC", "Pascack Valley Line"]]);
  const after = routes([["8", "MNEG", "Gladstone Branch"], ["13", "PASC", "Pascack Valley Line"], ["14", "PRIN", "Princeton Shuttle"]]);

  it("find ids a predecessor file used for a different line", () => {
    expect(conflictingRouteIds(before, after)).toEqual(["14"]);
    expect(conflictingRouteIds(after, after)).toEqual([]);
  });
});
