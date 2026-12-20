import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GtfsZip, type GtfsLimits } from "./gtfs-zip.ts";
import { loadFeed } from "./load-feed.ts";
import { zipBytes } from "./zip-write.ts";

const { gtfs } = JSON.parse(await readFile(new URL("./test/fixtures/c21.json", import.meta.url), "utf8")) as { gtfs: Record<string, string> };

async function withZip(files: Record<string, string>, run: (path: string) => Promise<void>, declared?: { file: string; bytes: number }) {
  const dir = await mkdtemp(join(tmpdir(), "railrouter-c21-zip-"));
  try {
    const path = join(dir, "synthetic.zip");
    await writeFile(path, zipBytes(files, declared));
    await run(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
async function readRows(path: string, file: string, limits: Partial<GtfsLimits> = {}) {
  const zip = await GtfsZip.open(path, limits);
  try { return await zip.readAll(file); } finally { zip.close(); }
}

describe("required GTFS tables and bounded parsing", () => {
  for (const file of ["routes.txt", "trips.txt", "stops.txt", "stop_times.txt"]) {
    it(`rejects a feed missing ${file} at load time`, async () => {
      const files = { ...gtfs }; delete files[file];
      await withZip(files, async (path) => {
        await assert.rejects(loadFeed("synthetic", path, { defaultAgency: "njt-rail", routeTypes: [2], allowRoutes: ["r"] }), new RegExp(`Missing required GTFS table ${file}`));
      });
    });
  }
  it("requires at least one calendar table", async () => {
    const files = { ...gtfs }; delete files["calendar_dates.txt"];
    await withZip(files, async (path) => { await assert.rejects(GtfsZip.open(path, { feed: true }), /calendar.txt or calendar_dates.txt/); });
  });
  it("keeps an expired feed's stations by loading its last published week, never extra dates in range", async () => {
    // Synthetic feed whose only service day (20261013) is before the build window.
    const rules = { defaultAgency: "path", routeTypes: [2], allowRoutes: ["r"] };
    const window = ["20261015", "20261016"];
    await withZip(gtfs, async (path) => {
      assert.equal((await loadFeed("synthetic", path, rules, window)).trips.length, 0);
      const kept = await loadFeed("synthetic", path, rules, window, { keepLastWeek: true });
      assert.deepEqual(kept.stopIds, ["a", "b"]);
      assert.deepEqual(kept.coverage, { first: "20261013", last: "20261013" }, "coverage still says when service really ends");
    });
    // A second service after the window ends: the feed outlasts the window, so nothing is added.
    await withZip({ ...gtfs, "calendar_dates.txt": "service_id,date,exception_type\ns,20261013,1\nu,20261030,1\n", "trips.txt": "route_id,service_id,trip_id\nr,s,t\nr,u,v\n",
      "stop_times.txt": gtfs["stop_times.txt"]! + "v,10:01:00,10:01:00,a,1\nv,10:05:00,10:05:00,b,2\n" }, async (path) => {
      assert.equal((await loadFeed("synthetic", path, rules, window, { keepLastWeek: true })).trips.length, 0);
    });
  });
  it("accepts calendar_dates alone and missing optional tables", async () => {
    await withZip(gtfs, async (path) => {
      const feed = await loadFeed("synthetic", path, { defaultAgency: "njt-rail", routeTypes: [2], allowRoutes: ["r"] }, ["20261013"]);
      assert.equal(feed.trips.length, 1);
      assert.deepEqual(feed.calendar, []);
      assert.deepEqual(await readRows(path, "transfers.txt"), []);
    });
  });
  it("reports an allowed route id whose name now belongs to another line (renumbering guard)", async () => {
    // Synthetic routes.txt: id "r" still allowed, but now named for a different line.
    const files = { ...gtfs, "routes.txt": "route_id,route_type,route_short_name,route_long_name\nr,2,R,Meadowlands Rail Line\n" };
    await withZip(files, async (path) => {
      const rules = { defaultAgency: "njt-rail", routeTypes: [2], allowRoutes: ["r"] };
      assert.deepEqual((await loadFeed("synthetic", path, { ...rules, expectRouteNames: { r: "meadowlands" } })).routeNameMismatches, []);
      assert.deepEqual((await loadFeed("synthetic", path, { ...rules, expectRouteNames: { r: "northeast corridor" } })).routeNameMismatches,
        ['r is now "Meadowlands Rail Line" (expected /northeast corridor/i)']);
    });
  });
  it("keys routes by line code when routeKey is route_short_name, keeping the feed's route_id", async () => {
    // Synthetic positional numbering, as NJT's file uses: a seasonal line dropping out shifts the ids.
    const routes = (rows: string) => ({ ...gtfs, "routes.txt": `route_id,route_type,route_short_name,route_long_name\n${rows}`});
    const rules = { defaultAgency: "njt-rail", routeTypes: [2], routeKey: "route_short_name" as const, allowRoutes: ["PASC"], knownExcluded: { NLR: "out of scope" },
      routeNames: { PASC: "Pascack Valley" }, expectRouteNames: { PASC: "pascack" } };
    await withZip(routes("r,2,PASC,Pascack Valley Line\nq,2,NLR,Newark Light Rail\n"), async (path) => {
      const feed = await loadFeed("synthetic", path, rules);
      assert.deepEqual([...feed.routes.keys()], ["r"]);
      assert.equal(feed.routes.get("r")!.key, "PASC");
      assert.equal(feed.routes.get("r")!.shortName, "Pascack Valley");
      assert.deepEqual(feed.quarantinedRoutes, []);
      assert.deepEqual(feed.routeNameMismatches, []);
      assert.equal(feed.trips.length, 1);
    });
    await withZip(routes("r,2,PRIN,Princeton Shuttle\n"), async (path) => {
      // Same route_id, other line code: not allowed, reported by code and id.
      assert.deepEqual((await loadFeed("synthetic", path, rules)).quarantinedRoutes, ["PRIN [route_id r] (Princeton Shuttle)"]);
    });
  });
  it("accepts calendar alone", async () => {
    const files: Record<string, string> = { ...gtfs, "calendar.txt": gtfs["calendar_dates.txt"]! }; delete files["calendar_dates.txt"];
    await withZip(files, async (path) => { const zip = await GtfsZip.open(path, { feed: true }); zip.close(); });
  });
  it("opens a non-feed zip (e.g. tools/otp-check output) without the passenger-table check", async () => {
    await withZip({ "stops.txt": gtfs["stops.txt"]! }, async (path) => { const zip = await GtfsZip.open(path); assert.deepEqual(zip.files(), ["stops.txt"]); zip.close(); });
  });
  it("rejects an oversized declared uncompressed entry before decompression", async () => {
    await withZip(gtfs, async (path) => { await assert.rejects(GtfsZip.open(path, { maxEntryBytes: 200 }), /stop_times.txt: uncompressed size exceeds 200/); }, { file: "stop_times.txt", bytes: 201 });
  });
  it("accepts an entry exactly at the ceiling", async () => {
    const ceiling = Math.max(...Object.values(gtfs).map((s) => Buffer.byteLength(s)));
    await withZip(gtfs, async (path) => { assert.equal((await readRows(path, "stop_times.txt", { maxEntryBytes: ceiling })).length, 2); });
  });
  it("propagates decompression/size errors instead of hanging or crashing", async () => {
    await withZip(gtfs, async (path) => { await assert.rejects(readRows(path, "stop_times.txt"), /byte count|size|bytes/); }, { file: "stop_times.txt", bytes: 1 });
  });
  it("caps CSV records at the exact boundary", async () => {
    await withZip(gtfs, async (path) => {
      assert.equal((await readRows(path, "stop_times.txt", { maxCsvRecords: 2 })).length, 2);
      await assert.rejects(readRows(path, "stop_times.txt", { maxCsvRecords: 1 }), /CSV records exceed 1 record limit/);
    });
  });
  it("cleans up a row stream when a consumer stops early", async () => {
    await withZip(gtfs, async (path) => {
      const zip = await GtfsZip.open(path);
      try {
        let count = 0;
        for await (const row of zip.rows("stop_times.txt")) { assert.equal(row.trip_id, "t"); count++; break; }
        assert.equal(count, 1);
        assert.equal((await zip.readAll("stop_times.txt")).length, 2);
      } finally { zip.close(); }
    });
  });
  it("preserves BOM, whitespace, quoted commas, empty-line and ragged-row behavior", async () => {
    await withZip({ ...gtfs, "transfers.txt": '\uFEFF a , b \n "hello, world" , yes \n\nlast\nextra,ok,ignored\n' }, async (path) => {
      assert.deepEqual(await readRows(path, "transfers.txt"), [{ a: "hello, world", b: "yes" }, { a: "last" }, { a: "extra", b: "ok" }]);
    });
  });
});
