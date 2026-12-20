import { describe, expect, it } from "vitest";
import { decodeSearch, encodeSearch, type SharedSearch } from "./share-search.ts";
import { DEFAULT_SETTINGS } from "./storage.ts";
import { searchTimeMs } from "./search-input.ts";

const initial = { date: "2026-10-12", time: "08:00" };
const hasStation = (id: string) => ["ninth-st-congress", "ny-penn"].includes(id);
const decode = (query: string) => decodeSearch(new URLSearchParams(query), hasStation, initial);
const base: SharedSearch = {
  fromId: "ninth-st-congress", toId: "ny-penn", mode: "now", ...initial,
  occurrence: "first", settings: { ...DEFAULT_SETTINGS },
};

describe("shared searches", () => {
  it("keeps default leave-now links short and accepts legacy station-only links", () => {
    expect(encodeSearch(base).toString()).toBe("from=ninth-st-congress&to=ny-penn");
    expect(decode(encodeSearch(base).toString())).toEqual(base);
    expect(encodeSearch({ ...base, date: "2026-11-01", time: "01:30", occurrence: "second" }).has("fold")).toBe(false);
  });

  it.each(["now", "depart", "arrive"] as const)("round trips %s and all non-default result options", (mode) => {
    const search: SharedSearch = { ...base, mode, settings: { ...DEFAULT_SETTINGS, walkExtraMin: 10, maxTransfers: 2, maxWalkMin: 7 } };
    const params = encodeSearch(search);
    expect(decode(params.toString())).toEqual(search);
    expect(params.get("wx")).toBe("10");
    expect(params.get("xfer")).toBe("2");
    expect(params.get("walk")).toBe("7");
    expect(params.has("at")).toBe(mode !== "now");
  });

  it("keeps zero transfers and slider limits", () => {
    expect(decode("wx=15&xfer=0&walk=3").settings).toEqual({ ...DEFAULT_SETTINGS, walkExtraMin: 15, maxTransfers: 0, maxWalkMin: 3 });
    expect(decode("wx=0&walk=15").settings.walkExtraMin).toBe(0);
  });

  it.each([
    "wx=-1&xfer=5&walk=16", "wx=16&xfer=-1&walk=2", "wx=1.5&xfer=2.5&walk=7.5",
    "wx=Infinity&xfer=NaN&walk=1e1", "wx=10junk&xfer=2junk&walk=7junk",
    "wx=&xfer=&walk=", "wx=10&wx=12&xfer=1&xfer=2&walk=3&walk=4", "buf=10",
  ])("ignores invalid or duplicated options: %s", (query) => {
    expect(decode(query).settings).toEqual(DEFAULT_SETTINGS);
  });

  it("accepts 0 to 15 extra walking minutes (default 2, ADR-008); old buf links fall back", () => {
    expect(decode("wx=0").settings.walkExtraMin).toBe(0);
    expect(decode("wx=15").settings.walkExtraMin).toBe(15);
    expect(decode("").settings.walkExtraMin).toBe(2);
    expect(decode("buf=10").settings.walkExtraMin).toBe(2);
  });

  it("validates stations and modes, ignoring unknown and duplicate params", () => {
    expect(decode("from=unknown&to=%3Cscript%3E&mode=tomorrow&other=anything"))
      .toEqual({ ...base, fromId: undefined, toId: undefined });
    expect(decode("from=ninth-st-congress&from=ny-penn&mode=arrive&mode=depart").fromId).toBeUndefined();
    expect(decode("mode=arrive&mode=depart").mode).toBe("now");
  });

  it.each(["2026-02-30T08:00", "2026-10-12T24:00", "2026-10-12T08:60", "2026-10-12T8:00", "2026-10-12T08:00Z", "2026-10-12T08:00:00", "garbage"])("ignores invalid wall clocks: %s", (at) => {
    expect(decode(`mode=arrive&at=${at}`).date).toBe(initial.date);
    expect(decode(`mode=arrive&at=${at}`).time).toBe(initial.time);
  });

  it("preserves either repeated hour and its actual search instant", () => {
    for (const occurrence of ["first", "second"] as const) {
      const search: SharedSearch = { ...base, mode: "arrive", date: "2026-11-01", time: "01:30", occurrence };
      const params = encodeSearch(search);
      const restored = decode(params.toString());
      expect(params.get("fold")).toBe(occurrence === "second" ? "2" : null);
      expect(restored).toEqual(search);
      expect(searchTimeMs(restored.date, restored.time, restored.occurrence)).toBe(searchTimeMs(search.date, search.time, occurrence));
    }
    expect(decode("mode=depart&at=2026-10-12T01:30&fold=2").occurrence).toBe("first");
    expect(decode("mode=depart&at=2026-11-01T01:30&fold=3").occurrence).toBe("first");
    expect(decode("mode=now&at=2026-11-01T01:30&fold=2").occurrence).toBe("first");
  });
});
