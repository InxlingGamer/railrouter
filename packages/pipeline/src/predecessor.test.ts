import { describe, expect, it } from "vitest";
import { addDays, localDateOf } from "@railrouter/core";
import { keepPredecessor, pathWebNoService, pathWebSourceFor, publicSourcesFor, sourceForDate, stalePredecessor, type CoveredSource } from "./predecessor.ts";
import { serviceDateRange } from "./service-calendar.ts";

// Synthetic coverage and trip identities, never imported by production code.
const source = (feedId: string, first: string, last: string): CoveredSource => ({ feedId, coverage: { first, last } });
const outgoing = source("path-prev", "20261001", "20261031");
const replacement = source("path", "20261101", "20261130");

describe("public feed predecessor retention", () => {
  it("keeps the outgoing file when the replacement starts in the future", () => {
    expect(keepPredecessor(replacement.coverage, outgoing.coverage, "20261028")).toBe(true);
  });

  it("does not rotate when the new file covers today (including its first day)", () => {
    expect(keepPredecessor(replacement.coverage, outgoing.coverage, "20261101")).toBe(false);
    expect(keepPredecessor(outgoing.coverage, outgoing.coverage, "20261028")).toBe(false);
  });

  it("does not preserve an expired or empty outgoing file", () => {
    expect(keepPredecessor(replacement.coverage, outgoing.coverage, "20261031")).toBe(true);
    expect(keepPredecessor(replacement.coverage, source("old", "20261001", "20261027").coverage, "20261028")).toBe(false);
    expect(keepPredecessor(replacement.coverage, {}, "20261028")).toBe(false);
    expect(keepPredecessor({}, outgoing.coverage, "20261028")).toBe(false);
  });

  it("keeps the active predecessor through repeated future-file refreshes", () => {
    expect(keepPredecessor(replacement.coverage, replacement.coverage, "20261028", outgoing.coverage)).toBe(false);
    expect(keepPredecessor(source("path", "20261201", "20261231").coverage, replacement.coverage, "20261028", outgoing.coverage)).toBe(false);
  });

  it("replaces an older predecessor when the current file has become active", () => {
    expect(keepPredecessor(source("path", "20261201", "20261231").coverage, replacement.coverage, "20261115", outgoing.coverage)).toBe(true);
  });

  it("uses the ET date after UTC midnight and across the fall DST transition", () => {
    const today = localDateOf(Date.parse("2026-11-01T02:00:00Z"));
    expect(today).toBe("20261031");
    expect(keepPredecessor(replacement.coverage, outgoing.coverage, today)).toBe(true);
    expect(localDateOf(Date.parse("2026-11-01T06:00:00Z"))).toBe("20261101");
  });

  it("uses both calendar files, including exception-only feeds", () => {
    const calendar = [{ service_id: "s", start_date: "20261101", end_date: "20261130" }];
    const additions = [{ service_id: "s", date: "20261031", exception_type: "1" }];
    const removals = [{ service_id: "s", date: "20261001", exception_type: "2" }];
    expect(serviceDateRange(calendar, [...additions, ...removals])).toEqual({ first: "20261031", last: "20261130" });
    expect(keepPredecessor(serviceDateRange([], additions), outgoing.coverage, "20261028")).toBe(true);
    expect(keepPredecessor(serviceDateRange(calendar, additions), outgoing.coverage, "20261031")).toBe(false);
  });
});

describe("stale predecessor cleanup", () => {
  it("removes only files ending before yesterday", () => {
    expect(stalePredecessor({ last: "20261029" }, "20261031")).toBe(true);
    expect(stalePredecessor({ last: "20261030" }, "20261031")).toBe(false);
    expect(stalePredecessor({ last: "20261031" }, "20261031")).toBe(false);
    expect(stalePredecessor({ last: "20261130" }, "20261031")).toBe(false);
    expect(stalePredecessor({}, "20261031")).toBe(false);
  });

  it("handles month/year boundaries and DST as calendar days", () => {
    expect(stalePredecessor({ last: "20261230" }, "20270101")).toBe(true);
    expect(stalePredecessor({ last: "20261231" }, "20270101")).toBe(false);
    expect(stalePredecessor({ last: "20261031" }, "20261102")).toBe(true);
    expect(stalePredecessor({ last: "20261101" }, "20261102")).toBe(false);
  });
});

describe("per-date public source choice", () => {
  it("uses the predecessor up to the handover, then the current file", () => {
    expect(sourceForDate("20261031", replacement, outgoing)).toBe(outgoing);
    expect(sourceForDate("20261101", replacement, outgoing)).toBe(replacement);
    expect(sourceForDate("20261130", replacement, outgoing)).toBe(replacement);
  });

  it("always prefers current within overlapping coverage", () => {
    const overlap = source("path-prev", "20261001", "20261215");
    expect(sourceForDate("20261115", replacement, overlap)).toBe(replacement);
    expect(sourceForDate("20261201", replacement, overlap)).toBeUndefined();
  });

  it("never extends coverage, fills a gap, or treats a missing predecessor as service", () => {
    expect(sourceForDate("20260930", replacement, outgoing)).toBeUndefined();
    expect(sourceForDate("20261201", replacement, outgoing)).toBeUndefined();
    expect(sourceForDate("20261031", replacement)).toBeUndefined();
    expect(sourceForDate("20261031", replacement, source("path-prev", "20261001", "20261030"))).toBeUndefined();
    expect(sourceForDate("20261031", { feedId: "path", coverage: {} }, outgoing)).toBeUndefined();
  });

  it("applies the same handover to all five public feeds", () => {
    for (const id of ["path", "lirr", "njt-rail", "subway", "subway-base"]) {
      const feeds = [source(id, "20261101", "20261130"), source(`${id}-prev`, "20261001", "20261031")];
      expect(publicSourcesFor("20261031", feeds)).toEqual([`${id}-prev`]);
      expect(publicSourcesFor("20261101", feeds)).toEqual([id]);
    }
  });

  const subway = [
    source("subway", "20261101", "20261107"),
    source("subway-prev", "20261001", "20261031"),
    source("subway-base", "20261101", "20261130"),
    source("subway-base-prev", "20261001", "20261115"),
  ];

  it("chooses supplemented-prev for Oct 28–31, supplemented for Nov 1+", () => {
    for (let date = "20261028"; date <= "20261107"; date = addDays(date, 1)) {
      expect(publicSourcesFor(date, subway)).toEqual([date < "20261101" ? "subway-prev" : "subway"]);
    }
  });

  it("uses base only after supplemented coverage, with its own handover", () => {
    const feeds = subway.map((s) => s.feedId === "subway-base" ? source(s.feedId, "20261110", "20261130") : s);
    expect(publicSourcesFor("20261107", feeds)).toEqual(["subway"]);
    expect(publicSourcesFor("20261108", feeds)).toEqual(["subway-base-prev"]);
    expect(publicSourcesFor("20261109", feeds)).toEqual(["subway-base-prev"]);
    expect(publicSourcesFor("20261110", feeds)).toEqual(["subway-base"]);
    expect(publicSourcesFor("20261201", feeds)).toEqual([]);
  });

  it("does not use base before a future supplemented file when no supplemented predecessor exists", () => {
    expect(publicSourcesFor("20261031", subway.filter((s) => s.feedId !== "subway-prev"))).toEqual([]);
  });

  it("cannot duplicate trips on a date, including overlaps and subway base/predecessor combinations", () => {
    const feeds = [...subway, replacement, source("path-prev", "20261001", "20261130"), source("lirr", "20261101", "20261130"), source("lirr-prev", "20261001", "20261130")];
    for (let date = "20261028"; date <= "20261130"; date = addDays(date, 1)) {
      const selected = publicSourcesFor(date, feeds);
      // Each source carries the same synthetic trip id within its namespace.
      const tripKeys = selected.map((id) => `${id.startsWith("subway") ? "subway" : id.replace(/-prev$/, "")}:same-trip:${date}`);
      expect(new Set(tripKeys).size).toBe(tripKeys.length);
      expect(selected.filter((id) => id.startsWith("subway"))).toHaveLength(1);
      expect(selected.filter((id) => id.startsWith("path"))).toHaveLength(1);
      expect(selected.filter((id) => id.startsWith("lirr"))).toHaveLength(1);
    }
  });
});

describe("converted PATH pages handover", () => {
  // The outgoing conversion runs 30 days past its own fetch, well beyond the switch on Jan 24.
  const web = [source("path", "20260720", "20261114"), source("path-web-prev", "20261116", "20270207"), source("path-web", "20270124", "20270223")];
  const holidays = new Set(["20270118"]);
  const hasTrips = (date: string) => () => !holidays.has(date);
  const chosen = (date: string, sources = web) => pathWebSourceFor(date, sources, hasTrips(date));

  it("uses the outgoing file up to the switch and the current one from it, also where they overlap", () => {
    expect(chosen("20261228")).toBe("path-web-prev");
    expect(chosen("20270123")).toBe("path-web-prev");
    expect(chosen("20270124")).toBe("path-web");
    expect(chosen("20270207")).toBe("path-web");
    expect(chosen("20270208")).toBe("path-web");
    expect(chosen("20270224")).toBe(undefined);
    expect(chosen("20261115")).toBe(undefined);
  });

  it("keeps a holiday without trips empty, and yields to the official feed", () => {
    expect(chosen("20270118")).toBe(undefined);
    const official = [...web.filter((s) => s.feedId !== "path"), source("path", "20270101", "20270131")];
    expect(chosen("20270120", official)).toBe(undefined);
    expect(chosen("20261231", official)).toBe("path-web-prev");
    expect(chosen("20270201", official)).toBe("path-web");
  });

  it("supplies nothing from the outgoing file without a current one", () => {
    expect(chosen("20261228", web.filter((s) => s.feedId !== "path-web"))).toBe(undefined);
  });

  it("lists as deliberate gaps exactly the covered dates a file can never supply", () => {
    const dates = ["20261115", "20270118", "20270123", "20270124", "20270207", "20270208"];
    const noService = (id: string) => pathWebNoService(dates, id, web, (date) => !holidays.has(date));
    expect(noService("path-web-prev")).toEqual(["20270118", "20270124", "20270207"]);
    expect(noService("path-web")).toEqual([]);
    expect(pathWebNoService(dates, "path-web", [source("path-web", "20261116", "20270207")], (date) => !holidays.has(date))).toEqual(["20270118"]);
  });
});
