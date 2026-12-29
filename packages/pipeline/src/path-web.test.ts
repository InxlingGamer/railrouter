import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPathGtfs, isDatedPathService, keepForHolidayTimetables, parseCell, parseDatedTitle, parsePathHolidayPages, parsePathSchedule, pathHolidays, stationName, unwrapRow, type OfficialPathGtfs } from "./path-web.ts";
import { loadFeed, tripsOn, type FeedRules } from "./load-feed.ts";
import { lookupSegment, type LatLon, type Network } from "@railrouter/core";
import { compileServiceDay } from "./compile/timetable.ts";
import { buildGeometry, GeometryCollector } from "./geometry/build.ts";
import { zipBytes } from "./zip-write.ts";

// Everything below is synthetic: page structure mirrors panynj.gov's page model, but the stations'
// stop ids and every time are made up for the tests.

const accordion = (label: string, header: string[], rows: string[][]) => ({
  ":type": "portauthority/components/Accordion",
  accordionLabel: `<p>${label}</p>`,
  ":itemsOrder": ["text"],
  ":items": {
    text: {
      ":type": "portauthority/components/Text",
      text: `<p>Note above the table.</p><table><tbody><tr>${header.map((h) => `<td><b>${h}</b></td>`).join("")}</tr><tr></tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`,
    },
  },
});
const list = (title: string | undefined, accordions: ReturnType<typeof accordion>[]) => ({
  ":type": "portauthority/components/AccordionList",
  ...(title ? { title } : {}),
  ":items": Object.fromEntries(accordions.map((a, i) => [`acc${i}`, a])),
});
const page = (date: string, intro: string, lists: ReturnType<typeof list>[]) => ({
  ":type": "portauthority/components/page",
  date,
  ":items": { root: { ":items": { intro: { ":type": "portauthority/components/TextBlock", text: intro }, ...Object.fromEntries(lists.map((l, i) => [`list${i}`, l])) } } },
});

const EAST = ["Newark Departure", "Harrison Departure", "JSQ Departure"];
const WEST = ["JSQ Departure", "Harrison Departure", "Arrival at Newark"];
const eastRows = [["5:00 AM", "5:02 AM", "5:13 AM"], ["11:58 PM", "---", "12:09&nbsp;AM"]];
const westRows = [["6:00 AM", "6:11 AM", "6:13 AM"]];
const weekdayPage = page("2026-11-20T19:52:00Z", "<p>Effective November 16, 2026 Trains may leave up to three minutes earlier or later.</p>", [
  list(undefined, [accordion("Newark - Journal Square", EAST, eastRows), accordion("Journal Square - Newark", WEST, westRows)]),
]);
const weekendPage = page("2026-11-20T19:24:18Z", "<p>Weekend service.</p>", [
  list("Saturday Schedule:", [accordion("Newark - Journal Square", EAST, [eastRows[0]!]), accordion("Journal Square - Newark", WEST, westRows)]),
  list("Sunday Schedule:", [accordion("Newark - Journal Square", EAST, [eastRows[0]!]), accordion("Journal Square - Newark", WEST, westRows)]),
]);

/** A synthetic official PATH GTFS: one line, one stop id per station and direction. */
const official: OfficialPathGtfs = {
  agency: [{ agency_id: "PATH", agency_name: "Synthetic PATH", agency_url: "https://example.test", agency_timezone: "America/New_York" }],
  routes: [{ route_id: "RED", agency_id: "PATH", route_short_name: "", route_long_name: "Newark - Journal Square", route_type: "1", route_color: "D93A30", route_text_color: "FFFFFF" }],
  stops: [["s1", "Newark"], ["s2", "Newark"], ["s3", "Harrison"], ["s4", "Harrison"], ["s5", "Journal Square"], ["s6", "Journal Square"]].map(([stop_id, stop_name], i) => ({ stop_id: stop_id!, stop_name: stop_name!, stop_lat: String(40.7 + i / 100), stop_lon: "-74.1" })),
  trips: [
    { route_id: "RED", service_id: "X", trip_id: "e1", trip_headsign: "Journal Square", direction_id: "0", shape_id: "E" },
    { route_id: "RED", service_id: "X", trip_id: "w1", trip_headsign: "Newark", direction_id: "1", shape_id: "W" },
  ],
  stopTimes: [
    ...["s1", "s3", "s5"].map((stop_id, i) => ({ trip_id: "e1", arrival_time: `08:0${i}:00`, departure_time: `08:0${i}:00`, stop_id, stop_sequence: String(i + 1) })),
    ...["s6", "s4", "s2"].map((stop_id, i) => ({ trip_id: "w1", arrival_time: `09:0${i}:00`, departure_time: `09:0${i}:00`, stop_id, stop_sequence: String(i + 1) })),
  ],
  shapes: [],
};
const NO_FLOORS = { weekday: 1, saturday: 1, sunday: 1 };
const RULES: FeedRules = { defaultAgency: "path", routeTypes: [1], allowRoutes: ["RED"] };

describe("PATH schedule page parsing", () => {
  it("reads station columns, times, skipped stops and midnight", () => {
    assert.equal(stationName("Grove St Departure"), "Grove Street");
    assert.equal(stationName("Arrival at 33 St"), "33rd Street");
    assert.equal(stationName("Grove St. Departure"), "Grove Street");
    assert.throws(() => stationName("Secaucus Departure"), /unknown station/);
    assert.equal(parseCell("12:26 AM"), 26 * 60);
    assert.equal(parseCell("12:05 PM"), 12 * 3600 + 5 * 60);
    assert.equal(parseCell("11:58 PM"), 23 * 3600 + 58 * 60);
    assert.equal(parseCell("---"), null);
    assert.throws(() => parseCell("13:00 PM"), /unreadable/);
    assert.throws(() => parseCell("noon"), /unreadable/);
    assert.deepEqual(unwrapRow([parseCell("11:58 PM"), null, parseCell("12:09 AM")], "t"), [86_280, null, 86_400 + 540]);
    assert.throws(() => unwrapRow([parseCell("8:10 AM"), parseCell("8:05 AM")], "t"), /backwards/);
  });

  it("finds the weekday, Saturday and Sunday tables and the effective date", () => {
    const s = parsePathSchedule(weekdayPage, weekendPage);
    assert.deepEqual(s.weekday, { modified: "2026-11-20T19:52:00Z", effective: "20261116" });
    assert.deepEqual(s.weekend, { modified: "2026-11-20T19:24:18Z" });
    assert.deepEqual(s.tables.map((t) => [t.day, t.label, t.rows.length]), [
      ["weekday", "Newark - Journal Square", 2], ["weekday", "Journal Square - Newark", 1],
      ["saturday", "Newark - Journal Square", 1], ["saturday", "Journal Square - Newark", 1],
      ["sunday", "Newark - Journal Square", 1], ["sunday", "Journal Square - Newark", 1],
    ]);
    assert.deepEqual(s.tables[0]!.stations, ["Newark", "Harrison", "Journal Square"]);
    assert.deepEqual(s.tables[0]!.rows[1], [86_280, null, 86_940]);
  });

  it("fails closed on a page it can't read completely", () => {
    const noSunday = page("x", "", [list("Saturday Schedule:", [accordion("a", EAST, eastRows)])]);
    assert.throws(() => parsePathSchedule(weekdayPage, noSunday), /one sunday schedule list/);
    const shortRow = page("x", "", [list(undefined, [accordion("a", EAST, [["5:00 AM", "5:02 AM"]])])]);
    assert.throws(() => parsePathSchedule(shortRow, weekendPage), /2 cells for 3 stations/);
    const oneStop = page("x", "", [list(undefined, [accordion("a", EAST, [["5:00 AM", "---", "---"]])])]);
    assert.throws(() => parsePathSchedule(oneStop, weekendPage), /fewer than two stops/);
    const empty = page("x", "", [list(undefined, [accordion("a", EAST, [])])]);
    assert.throws(() => parsePathSchedule(empty, weekendPage), /no trains/);
  });
});

describe("PATH holidays", () => {
  it("lists the days PATH runs special timetables, with observed weekdays", () => {
    // 2026: July 4 is a Saturday (observed Fri Jul 3); 2027: Dec 25 is a Saturday (observed Fri Dec 24).
    assert.deepEqual(pathHolidays(2026), ["20260101", "20260119", "20260216", "20260525", "20260703", "20260704", "20260907", "20261126", "20261127", "20261225", "20261231"]);
    assert.deepEqual(pathHolidays(2027).filter((d) => d >= "20271201"), ["20271224", "20271225", "20271231"]);
    assert.ok(pathHolidays(2027).includes("20270118") && pathHolidays(2027).includes("20270531"));
  });
});

describe("PATH GTFS from the schedule pages", () => {
  it("builds a feed with the official stop ids, lines and directions, without holidays", async () => {
    const result = buildPathGtfs(parsePathSchedule(weekdayPage, weekendPage), official, "20270105", NO_FLOORS);
    assert.deepEqual(result.tripsByDay, { weekday: 3, saturday: 2, sunday: 2 });
    assert.deepEqual(result.coverage, { first: "20261116", last: "20270105" });
    assert.deepEqual(result.holidays, ["20261126", "20261127", "20261225", "20261231", "20270101"]);
    const dir = await mkdtemp(join(tmpdir(), "path-web-"));
    try {
      await writeFile(join(dir, "path-web.zip"), zipBytes(result.files));
      const feed = await loadFeed("path-web", join(dir, "path-web.zip"), RULES, ["20261203", "20261205", "20261206", "20261225", "20261115"]);
      assert.deepEqual(feed.coverage, { first: "20261116", last: "20270105" });
      assert.equal(tripsOn(feed, "20261203").length, 3);
      assert.equal(tripsOn(feed, "20261205").length, 2);
      assert.equal(tripsOn(feed, "20261206").length, 2);
      assert.equal(tripsOn(feed, "20261225").length, 0, "holiday: no regular timetable");
      assert.equal(tripsOn(feed, "20261115").length, 0, "before the effective date");
      const late = tripsOn(feed, "20261203").find((t) => t.tripId === "web-weekday-RED-0-2358")!;
      assert.deepEqual([...late.stops].map((i) => feed.stopIds[i]), ["s1", "s5"], "the skipped Harrison stop is left out");
      assert.deepEqual([...late.dep], [86_280, 86_940]);
      const west = tripsOn(feed, "20261203").find((t) => t.directionId === 1)!;
      assert.deepEqual([...west.stops].map((i) => feed.stopIds[i]), ["s6", "s4", "s2"]);
      assert.equal(west.headsign, "Newark");
      assert.equal(west.shapeId, "W");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("has map lines from the curated shapes, or from the official file's own when it has them", async () => {
    const network: Pick<Network, "stops"> = { stops: official.stops.map((s) => ({ id: `path:${s.stop_id}`, agency: "path" as const, name: s.stop_name!, lat: Number(s.stop_lat), lon: Number(s.stop_lon), complex: 0 })) };
    const curated = new Map([["RED", { points: [[40.7, -74.1], [40.75, -74.1]] as LatLon[] }]]);
    const bend: LatLon = [40.71, -74.1005];
    const rows = (shapeId: string, points: LatLon[]) => points.map(([lat, lon], i) => ({ shape_id: shapeId, shape_pt_lat: String(lat), shape_pt_lon: String(lon), shape_pt_sequence: String(i + 1) }));
    const own = [...rows("E", [[40.7, -74.1], bend, [40.72, -74.1], [40.74, -74.1]]), ...rows("W", [[40.75, -74.1], [40.71, -74.1]])];
    const dir = await mkdtemp(join(tmpdir(), "path-web-"));
    try {
      for (const shapes of [[], own]) {
        // A file without shapes.txt also leaves trips.shape_id empty.
        const source = { ...official, shapes, trips: shapes.length ? official.trips : official.trips.map((t) => ({ ...t, shape_id: "" })) };
        const result = buildPathGtfs(parsePathSchedule(weekdayPage, weekendPage), source, "20270105", NO_FLOORS);
        assert.equal("shapes.txt" in result.files, shapes.length > 0);
        const zipPath = join(dir, "path-web.zip");
        await writeFile(zipPath, zipBytes(result.files));
        const feed = await loadFeed("path-web", zipPath, RULES, ["20261203"]);
        const collector = new GeometryCollector("path", feed, network, curated);
        collector.add(compileServiceDay("path", feed, tripsOn(feed, "20261203"), "20261203", "g", new Map(network.stops.map((s, i) => [s.id, i])), new Map([["path:RED", 0]])).timetable);
        const geometry = await buildGeometry("path", "g", [{ collector, zipPath }], network);
        assert.deepEqual(geometry.missing, []);
        assert.ok(Object.keys(geometry.file.segments).length >= 4);
        assert.equal(lookupSegment(geometry.file, "path:s1", "path:s3")!.some(([lat, lon]) => lat === bend[0] && lon === bend[1]), shapes.length > 0);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("refuses tables that match no line of the official file, and thin days", () => {
    const schedule = parsePathSchedule(weekdayPage, weekendPage);
    const reversed = { ...schedule, tables: [{ ...schedule.tables[0]!, stations: ["Harrison", "Newark", "Journal Square"] }, ...schedule.tables.slice(1)] };
    assert.throws(() => buildPathGtfs(reversed, official, "20270105", NO_FLOORS), /no line in the official PATH GTFS stops at Harrison → Newark → Journal Square/);
    assert.throws(() => buildPathGtfs(schedule, official, "20270105"), /below the floor/);
    assert.throws(() => buildPathGtfs({ ...schedule, weekday: {} }, official, "20270105", NO_FLOORS), /no "Effective <date>"/);
    assert.throws(() => buildPathGtfs(schedule, official, "20261101", NO_FLOORS), /takes effect 20261116, after 20261101/);
  });
});

/** A holiday page as the section's page model embeds it, with one list of tables per date. */
const holidayPage = (name: string, lists: ReturnType<typeof list>[]) => ({
  ...page("2026-12-23T17:21:02Z", "<p>Holiday service.</p>", lists),
  ":path": `/path/en/schedules-maps/holidays/${name}`,
});
const index = (...pages: ReturnType<typeof holidayPage>[]) => ({
  ":path": "/path/en/schedules-maps",
  ":children": {
    "/path/en/schedules-maps/weekday-schedules": { ":path": "/path/en/schedules-maps/weekday-schedules", ":items": weekdayPage[":items"] },
    "/path/en/schedules-maps/holidays": { ":path": "/path/en/schedules-maps/holidays", ":children": Object.fromEntries(pages.map((p) => [p[":path"], p])) },
  },
});
const dated = (title: string, east: string[][] = [["7:00 AM", "7:02 AM", "7:13 AM"]], west: string[][] | null = westRows) =>
  list(title, [accordion("Newark - Journal Square", EAST, east), ...(west ? [accordion("Journal Square - Newark", WEST, west)] : [])]);
const regular = () => parsePathSchedule(weekdayPage, weekendPage);
const read = (...pages: ReturnType<typeof holidayPage>[]) => parsePathHolidayPages(index(...pages), regular(), 2);

describe("PATH holiday pages", () => {
  it("reads a date only from a title that states it completely and correctly", () => {
    assert.equal(parseDatedTitle("Friday, January 1, 2027"), "20270101");
    assert.equal(parseDatedTitle("Monday, May 25, 2026:"), "20260525");
    assert.throws(() => parseDatedTitle("Thursday, January 1, 2027"), /don't match/);
    assert.throws(() => parseDatedTitle("Tuesday, February 30, 2027"), /don't match/);
    assert.throws(() => parseDatedTitle("Friday, January 1"), /is not/);
    assert.throws(() => parseDatedTitle("Saturday Schedule:"), /is not/);
  });

  it("takes complete lists from every holiday page under the index", () => {
    const { specials, notes } = read(
      holidayPage("new-years-schedule", [dated("Thursday, December 31, 2026"), dated("Friday, January 1, 2027")]),
      holidayPage("memorial-day", [dated("Monday, May 25, 2026:")]),
    );
    assert.deepEqual(notes, []);
    assert.deepEqual(specials.map((s) => [s.date, s.page, s.modified, s.tables.length]), [
      ["20260525", "memorial-day", "2026-12-23T17:21:02Z", 2],
      ["20261231", "new-years-schedule", "2026-12-23T17:21:02Z", 2],
      ["20270101", "new-years-schedule", "2026-12-23T17:21:02Z", 2],
    ]);
  });

  it("drops only the date it can't use, and says why", () => {
    const { specials, notes } = read(
      holidayPage("a", [
        dated("Friday, December 25, 2026"),
        dated("Tuesday, May 26, 2026:", undefined, null), // only one of the lines: a partial change
        dated("Thursday, December 31, 2026", [["7:00 AM", "soon", "7:13 AM"]]),
        dated("Monday, January 1, 2027"),
        dated("Saturday, January 2"),
        list("Sunday, January 3, 2027", [accordion("a", EAST, eastRows), accordion("b", EAST, eastRows), accordion("c", WEST, westRows)]),
        list("Monday, January 4, 2027", [accordion("a", ["Newark Departure", "JSQ Departure"], [["1:00 AM", "1:10 AM"], ["2:00 AM", "2:10 AM"]]), accordion("b", WEST, westRows)]),
      ]),
      holidayPage("empty", []),
    );
    assert.deepEqual(specials.map((s) => s.date), ["20261225"]);
    assert.equal(notes.length, 7);
    for (const [date, reason] of [["20260526", /partial/], ["20261231", /unreadable time/], ["Monday, January 1", /don't match/], ["Saturday, January 2", /is not/], ["20270103", /listed twice/], ["20270104", /partial or changed/], ["empty", /no schedule list/]] as const) {
      assert.ok(notes.some((n) => n.startsWith("holiday ") && n.includes(date) && reason.test(n)), `${date}: ${notes.join(" | ")}`);
    }
    assert.match(parsePathHolidayPages(index(holidayPage("a", [dated("Friday, December 25, 2026")])), regular(), 4).notes[0]!, /below the floor of 4/);
  });

  it("uses a date given twice only when both lists agree", () => {
    const same = read(holidayPage("a", [dated("Friday, December 25, 2026")]), holidayPage("b", [dated("Friday, December 25, 2026")]));
    assert.deepEqual([same.specials.length, same.notes.length], [1, 0]);
    for (const other of [dated("Friday, December 25, 2026", [["8:00 AM", "8:02 AM", "8:13 AM"]]), dated("Friday, December 25, 2026", undefined, null)]) {
      const differ = read(holidayPage("a", [dated("Friday, December 25, 2026")]), holidayPage("b", [other]));
      assert.deepEqual(differ.specials, []);
      assert.match(differ.notes.join(), /20261225 \(a, b\) not used: two lists for this date differ/);
    }
  });

  it("never throws on an index it doesn't recognise", () => {
    for (const bad of [undefined, null, {}, "<html>"]) {
      const { specials, notes } = parsePathHolidayPages(bad, regular());
      assert.deepEqual(specials, []);
      assert.match(notes.join(), /none found/);
    }
  });

  it("keeps a copy with upcoming holiday timetables only when no holiday page can be read", () => {
    const meta = { specials: [{ date: "20261225" }, { date: "20261231" }, { date: "20270101" }] };
    for (const bad of [undefined, {}, "<html>", index()]) {
      const { pages } = parsePathHolidayPages(bad, regular(), 2);
      assert.equal(pages, 0);
      assert.equal(keepForHolidayTimetables(pages, meta, "20261229"), true);
    }
    // From yesterday on: trains after midnight still belong to it.
    assert.equal(keepForHolidayTimetables(0, meta, "20270102"), true);
    assert.equal(keepForHolidayTimetables(0, meta, "20270103"), false, "only past dates left");
    for (const none of [undefined, null, {}, { specials: [] }, { specials: "20270101" }]) assert.equal(keepForHolidayTimetables(0, none, "20261229"), false);
    const rejected = read(holidayPage("new-years-schedule", [dated("Friday, January 1, 2027", undefined, null)]));
    assert.deepEqual([rejected.pages, rejected.specials.length], [1, 0]);
    assert.equal(keepForHolidayTimetables(rejected.pages, meta, "20261229"), false, "a date that was read and rejected is dropped");
  });

  it("builds a one-day service per date in place of the regular one, within the regular coverage", async () => {
    const { specials } = read(holidayPage("h", [
      dated("Thursday, November 12, 2026"), // before the schedule takes effect
      dated("Tuesday, December 1, 2026"), // not a holiday: PATH's own page still replaces the regular tables
      dated("Friday, December 25, 2026"),
      dated("Friday, January 8, 2027"), // past the last date
    ]));
    const result = buildPathGtfs({ ...regular(), specials }, official, "20270105", NO_FLOORS);
    assert.deepEqual(result.coverage, { first: "20261116", last: "20270105" });
    assert.deepEqual(result.tripsByDay, { weekday: 3, saturday: 2, sunday: 2 });
    assert.deepEqual(result.holidays, ["20261126", "20261127", "20261231", "20270101"]);
    assert.deepEqual(result.specials.map((s) => [s.date, s.page, s.trains]), [["20261201", "h", 2], ["20261225", "h", 2]]);
    assert.deepEqual(result.files["calendar_dates.txt"]!.trim().split("\n").slice(1), [
      "WEB-weekday,20261126,2", "WEB-weekday,20261127,2", "WEB-weekday,20261201,2", "WEB-weekday,20261225,2", "WEB-weekday,20261231,2", "WEB-weekday,20270101,2",
      "WEB-20261201,20261201,1", "WEB-20261225,20261225,1",
    ]);
    const dir = await mkdtemp(join(tmpdir(), "path-web-"));
    try {
      await writeFile(join(dir, "path-web.zip"), zipBytes(result.files));
      const feed = await loadFeed("path-web", join(dir, "path-web.zip"), RULES, ["20261201", "20261202", "20261225", "20261231"]);
      assert.deepEqual(feed.coverage, { first: "20261116", last: "20270105" });
      for (const date of ["20261201", "20261225"]) {
        const trips = tripsOn(feed, date);
        assert.deepEqual(trips.map((t) => t.tripId), [`web-${date}-RED-0-0700`, `web-${date}-RED-1-0600`]);
        assert.ok(trips.every((t) => isDatedPathService(t.serviceId)));
      }
      assert.equal(tripsOn(feed, "20261202").length, 3);
      assert.ok(tripsOn(feed, "20261202").every((t) => !isDatedPathService(t.serviceId)));
      assert.equal(tripsOn(feed, "20261231").length, 0, "a holiday without its own list stays empty");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("tells dated services from regular ones", () => {
    assert.equal(isDatedPathService("WEB-20270101"), true);
    for (const id of ["WEB-weekday", "WEB-saturday", "20270101", "WEB-2027010"]) assert.equal(isDatedPathService(id), false, id);
  });
});
