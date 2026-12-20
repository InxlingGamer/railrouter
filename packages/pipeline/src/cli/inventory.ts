/**
 * Feed inventory: answers "what is actually in each agency's GTFS?" before we design the
 * normalizer. Writes data/reports/inventory.md. Read-only over data/raw/*.zip.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { FEEDS } from "../feeds.ts";
import { GtfsZip, type CsvRow } from "../gtfs-zip.ts";
import { activeServices, serviceDateRange } from "../service-calendar.ts";

const root = resolve(import.meta.dirname, "../../../..");
const rawDir = join(root, "data/raw");
const reportDir = join(root, "data/reports");

/** Representative dates: a weekday, Saturday, Sunday, and the DST-end Sunday. */
const SAMPLE_DATES = ["20261013", "20261017", "20261018", "20261101"];
const RAIL_TYPES = new Set(["0", "1", "2"]);

const out: string[] = [`# Feed inventory`, ``, `Generated ${new Date().toISOString()}`, ``];
const log = (s = "") => {
  out.push(s);
  console.log(s);
};
const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${Math.round((100 * n) / d)}%`);

for (const feed of FEEDS) {
  const zipPath = join(rawDir, `${feed.id}.zip`);
  const meta = JSON.parse(await readFile(join(rawDir, `${feed.id}.meta.json`), "utf8")) as { url: string; bytes: number; fetchedAt: string };
  const zip = await GtfsZip.open(zipPath);
  const t0 = performance.now();

  log(`## ${feed.label} (\`${feed.id}\`)`);
  log(`Source: ${meta.url} · ${(meta.bytes / 1e6).toFixed(1)} MB · fetched ${meta.fetchedAt}`);
  log(`Files: ${zip.files().map((f) => `${f} (${(zip.uncompressedSize(f) / 1e6).toFixed(1)}MB)`).join(", ")}`);

  const agencies = await zip.readAll("agency.txt");
  log(`Agencies: ${agencies.map((a) => `${a.agency_name} [${a.agency_id ?? "-"}] tz=${a.agency_timezone}`).join("; ")}`);
  const feedInfo = await zip.readAll("feed_info.txt");
  if (feedInfo[0]) log(`feed_info: version=${feedInfo[0].feed_version ?? "-"} start=${feedInfo[0].feed_start_date ?? "-"} end=${feedInfo[0].feed_end_date ?? "-"}`);

  const routes = await zip.readAll("routes.txt");
  const byType = new Map<string, number>();
  for (const r of routes) byType.set(r.route_type!, (byType.get(r.route_type!) ?? 0) + 1);
  log(`Routes: ${routes.length} · by route_type: ${[...byType].map(([t, n]) => `${t}=${n}`).join(", ")}`);
  const railRoutes = routes.filter((r) => RAIL_TYPES.has(r.route_type!));
  const railRouteIds = new Set(railRoutes.map((r) => r.route_id!));
  log(`Rail-mode routes (type 0/1/2): ${railRoutes.length}`);
  for (const r of railRoutes.slice(0, 60)) {
    log(`  - ${r.route_id} · type ${r.route_type} · "${r.route_short_name ?? ""}" "${r.route_long_name ?? ""}" · color ${r.route_color || "-"} · agency ${r.agency_id ?? "-"}`);
  }
  if (railRoutes.length > 60) log(`  … ${railRoutes.length - 60} more`);

  const calendar = await zip.readAll("calendar.txt");
  const calendarDates = await zip.readAll("calendar_dates.txt");
  const range = serviceDateRange(calendar, calendarDates);
  log(`Service dates: ${range.first ?? "?"} → ${range.last ?? "?"} (calendar rows ${calendar.length}, calendar_dates rows ${calendarDates.length})`);

  // Trips on rail-mode routes only.
  const trips: CsvRow[] = [];
  for await (const t of zip.rows("trips.txt")) if (railRouteIds.has(t.route_id!)) trips.push(t);
  const has = (k: string) => trips.filter((t) => (t[k] ?? "") !== "").length;
  log(
    `Rail trips: ${trips.length} · headsign ${pct(has("trip_headsign"), trips.length)} · trip_short_name ${pct(has("trip_short_name"), trips.length)} · block_id ${pct(has("block_id"), trips.length)} · shape_id ${pct(has("shape_id"), trips.length)} · direction_id ${pct(has("direction_id"), trips.length)}`,
  );
  const sample = trips.slice(0, 3).map((t) => `${t.trip_id} "${t.trip_headsign ?? ""}" #${t.trip_short_name ?? ""} block=${t.block_id ?? ""}`);
  log(`  sample: ${sample.join(" | ")}`);

  // Per-date activity and stop_times volume for rail trips.
  const tripService = new Map(trips.map((t) => [t.trip_id!, t.service_id!]));
  const activeByDate = SAMPLE_DATES.map((d) => activeServices(d, calendar, calendarDates));
  const stopEventsByDate = SAMPLE_DATES.map(() => 0);
  const tripsByDate = SAMPLE_DATES.map((_, i) => trips.filter((t) => activeByDate[i]!.has(t.service_id!)).length);
  let stopTimeRows = 0;
  let maxTime = "00:00:00";
  let missingTimes = 0;
  let timepointCol = false;
  const usedStops = new Set<string>();
  for await (const st of zip.rows("stop_times.txt")) {
    const svc = tripService.get(st.trip_id!);
    if (svc === undefined) continue;
    stopTimeRows++;
    usedStops.add(st.stop_id!);
    if ("timepoint" in st) timepointCol = true;
    const dep = st.departure_time || st.arrival_time || "";
    if (!dep) missingTimes++;
    else if (dep.padStart(8, "0") > maxTime) maxTime = dep.padStart(8, "0");
    for (let i = 0; i < SAMPLE_DATES.length; i++) if (activeByDate[i]!.has(svc)) stopEventsByDate[i]!++;
  }
  log(`Rail stop_times rows: ${stopTimeRows} · latest time ${maxTime} · rows without times ${missingTimes} · timepoint column ${timepointCol}`);
  for (let i = 0; i < SAMPLE_DATES.length; i++) {
    log(`  ${SAMPLE_DATES[i]}: ${activeByDate[i]!.size} services · ${tripsByDate[i]} trips · ${stopEventsByDate[i]} stop events`);
  }

  const stops = await zip.readAll("stops.txt");
  const locTypes = new Map<string, number>();
  for (const s of stops) locTypes.set(s.location_type || "0", (locTypes.get(s.location_type || "0") ?? 0) + 1);
  const withParent = stops.filter((s) => s.parent_station).length;
  log(`Stops: ${stops.length} total · used by rail trips ${usedStops.size} · location_type ${[...locTypes].map(([t, n]) => `${t}=${n}`).join(", ")} · with parent_station ${withParent}`);
  const usedSample = stops.filter((s) => usedStops.has(s.stop_id!)).slice(0, 8).map((s) => `${s.stop_id} "${s.stop_name}"`);
  log(`  sample: ${usedSample.join(" | ")}`);

  for (const f of ["transfers.txt", "pathways.txt", "shapes.txt", "frequencies.txt"]) {
    if (!zip.has(f)) {
      log(`${f}: absent`);
      continue;
    }
    let n = 0;
    for await (const _ of zip.rows(f)) n++;
    log(`${f}: ${n} rows`);
  }
  log(`_inventory time ${Math.round(performance.now() - t0)} ms_`);
  log();
  zip.close();
}

await mkdir(reportDir, { recursive: true });
await writeFile(join(reportDir, "inventory.md"), out.join("\n"));
console.log(`\nWrote ${join(reportDir, "inventory.md")}`);
