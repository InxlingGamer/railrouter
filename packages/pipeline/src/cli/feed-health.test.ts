import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { assessFeeds, issueBody, issueTitle, rehearsalDate } from "./feed-health.ts";

// Synthetic coverage ranges; only the dates matter.
const today = "20261110";
const ok = { first: "20260101", last: "20270301" };

describe("feed health", () => {
  it("is ok with no alert when every feed has 14+ days", () => {
    const h = assessFeeds({ path: ok, lirr: ok, subway: ok, "subway-base": ok }, today);
    assert.equal(h.level, "ok");
    assert.equal(h.signature, "");
  });
  it("classifies warn / soon / ended / no dates and ignores predecessors", () => {
    const h = assessFeeds({
      lirr: { last: "20261120" }, path: { last: "20261114" }, "njt-rail": { last: "20261109" },
      "njt-rail-api": {}, "path-prev": { last: "20260101" },
    }, today);
    assert.deepEqual(h.rows.map((r) => [r.feed, r.status]), [["lirr", "warn"], ["path", "soon"], ["njt-rail", "ended"], ["njt-rail-api", "no-dates"]]);
    assert.equal(h.level, "warn");
  });
  it("judges the subway by the later of the supplemented and base files", () => {
    const h = assessFeeds({ subway: { last: "20261112" }, "subway-base": { last: "20270101" } }, today);
    assert.equal(h.level, "ok");
  });
  it("never alerts for the short-horizon HBLR API", () => {
    const h = assessFeeds({ "njt-hblr-api": { last: "20261101" } }, today);
    assert.equal(h.rows[0]!.status, "info");
    assert.equal(h.level, "ok");
  });
  it("reports lapsed PATH GTFS as info while path-web carries PATH, and alarms when path-web runs low", () => {
    const h = assessFeeds({ path: { last: "20261014" }, "path-web": { last: "20261210" } }, today);
    assert.deepEqual(h.rows.map((r) => [r.feed, r.status]), [["path", "info"], ["path-web", "ok"]]);
    assert.equal(h.level, "ok");
    const low = assessFeeds({ path: { last: "20261014" }, "path-web": { last: "20261112" } }, today);
    assert.deepEqual(low.rows.map((r) => [r.feed, r.status]), [["path", "ended"], ["path-web", "soon"]]);
    assert.match(issueBody(low, "g", "u"), /PATH \(panynj\.gov schedule pages\)/);
  });
  it("changes the signature only when a status or end date changes", () => {
    const a = assessFeeds({ path: { last: "20261114" } }, "20261110");
    const sameDayLater = assessFeeds({ path: { last: "20261114" } }, "20261110");
    const nextStage = assessFeeds({ path: { last: "20261114" } }, "20261115");
    const newFileStillShort = assessFeeds({ path: { last: "20261120" } }, "20261110");
    assert.equal(a.signature, sameDayLater.signature);
    assert.notEqual(a.signature, nextStage.signature);
    assert.notEqual(a.signature, newFileStillShort.signature);
  });
  it("writes an issue that names the feed, its source and the signature", () => {
    const h = assessFeeds({ path: { last: "20261114" }, lirr: ok }, today);
    assert.equal(issueTitle(h), "Timetable running out: PATH (service through 2026-11-14)");
    const body = issueBody(h, "e1f5affdd189", "https://example.invalid/run");
    assert.ok(body.startsWith("<!-- feed-health-signature: path:soon:20261114 -->"));
    assert.ok(body.includes("www.panynj.gov/content/dam/path/gtfs/PATH_GTFS.zip"));
    assert.ok(!body.includes("rrgtfsfeeds"), "only alerting feeds are listed as sources");
  });
  it("rehearses two days after the soonest required feed ends, never in the past", () => {
    const coverage = { path: { last: "20261114" }, lirr: ok, subway: { last: "20261112" }, "subway-base": { last: "20270101" },
      "njt-hblr-api": { last: "20261111" }, "path-prev": { last: "20261001" } };
    assert.equal(rehearsalDate(coverage, today), "20261116");
    assert.equal(rehearsalDate({ path: { last: "20261101" } }, today), "20261111");
  });
  it("rehearses PATH's run-out from whichever of its GTFS and schedule pages lasts longer", () => {
    const path = (official: string, web: string) => ({ path: { last: official }, "path-web": { last: web }, "path-web-prev": { last: "20261111" }, lirr: ok });
    assert.equal(rehearsalDate(path("20261014", "20261210"), today), "20261212", "lapsed GTFS: the pages' end");
    assert.equal(rehearsalDate(path("20270101", "20261210"), today), "20270103", "a new GTFS outlasting the pages");
    assert.equal(rehearsalDate(path("20261120", "20261210"), today), "20261212", "the GTFS ending first is not a run-out");
  });
  it("skips feeds that have already ended, and falls back to tomorrow when all have", () => {
    assert.equal(rehearsalDate({ lirr: { last: "20261101" }, subway: { last: "20261120" } }, today), "20261122");
    assert.equal(rehearsalDate({ lirr: { last: today }, subway: ok }, today), "20261112", "its last day is still running");
    assert.equal(rehearsalDate({ path: { last: "20261014" }, "path-web": { last: "20261101" }, lirr: { last: "20261109" } }, today), "20261111");
  });
});
