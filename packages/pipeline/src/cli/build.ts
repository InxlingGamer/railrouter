/**
 * Build a data generation: network.json + gzip'd per-feed, per-service-date timetables + manifest.
 * Usage: tsx build.ts [--days 14] [--start YYYYMMDD]
 * Output: data/build/<generation>/… and data/build/manifest.json (written last = atomic switch).
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { addDays, encodeTimetable, localDateOf, type Network } from "@railrouter/core";
import { compileNetwork, type ComplexesConfig, type NamespacedFeed, type RulesConfig } from "../compile/network.ts";
import { compileServiceDay } from "../compile/timetable.ts";
import { compileFares, readFareConfigs, serializeFareTables } from "../compile/fares.ts";
import { loadFeed, tripsOn, type FeedData, type FeedRules } from "../load-feed.ts";
import { buildGeometry, GeometryCollector } from "../geometry/build.ts";
import { parseCuratedShapes } from "../geometry/shapes.ts";
import { rebaseFeed } from "../rebase-feed.ts";
import { codeIndex, conflictingRouteIds, conflictingStopIds, resolveCodeRefs } from "../compile/code-refs.ts";
import { pathWebNoService, pathWebSourceFor, publicSourcesFor } from "../predecessor.ts";
import { isDatedPathService } from "../path-web.ts";

const root = resolve(import.meta.dirname, "../../../..");
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const daysAhead = Number(arg("days") ?? 14);
const start = arg("start") ?? addDays(localDateOf(Date.now()), -1);
const dates = Array.from({ length: daysAhead + 2 }, (_, i) => addDays(start, i));

const readJson = async <T>(p: string) => JSON.parse(await readFile(join(root, p), "utf8")) as T;

/**
 * Digest of the code that shapes the generation's bytes: the pipeline (minus dev CLIs) and
 * `@railrouter/core` (timetable encoding), tests excluded. Line endings are normalized so Windows
 * and CI checkouts agree.
 */
async function compilerDigest(): Promise<string> {
  const files: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const item of await readdir(join(root, dir), { withFileTypes: true })) {
      const path = `${dir}/${item.name}`;
      if (item.isDirectory()) { if (path !== "packages/pipeline/src/cli") await walk(path); }
      else if (item.name.endsWith(".ts") && !item.name.endsWith(".test.ts")) files.push(path);
    }
  };
  await walk("packages/pipeline/src");
  await walk("packages/core/src");
  files.push("packages/pipeline/src/cli/build.ts");
  const hash = createHash("sha256");
  for (const path of files.sort()) hash.update(`${path}\n${(await readFile(join(root, path), "utf8")).replace(/\r\n/g, "\n")}\n`);
  return hash.digest("hex");
}
const agencyCfg = await readJson<{ feeds: Record<string, FeedRules> }>("config/agencies.json");
const rawRules = await readJson<RulesConfig>("config/rules.json");
const rawCurated = await readJson<ComplexesConfig>("config/complexes.json");
const hblrBoard = await readJson<{ codes: Record<string, string> }>("config/hblr-board-codes.json");
// PATH's file has no shapes.txt; these draw its lines on the map (a feed's own shapes win).
const pathShapes = parseCuratedShapes("config/path-shapes.json", await readFile(join(root, "config/path-shapes.json"), "utf8"));

/** feed id → id namespace and rules key */
const SOURCES: { feedId: string; ns: string; optional?: boolean; rules?: string }[] = [
  { feedId: "njt-rail-api", ns: "njt-rail" },
  { feedId: "njt-rail-api-prev", ns: "njt-rail", optional: true },
  { feedId: "njt-rail", ns: "njt-hblr" },
  { feedId: "njt-rail-prev", ns: "njt-hblr", optional: true },
  // Short-notice HBLR schedules, a few days ahead; preferred over the public file where it has service.
  { feedId: "njt-hblr-api", ns: "njt-hblr", optional: true, rules: "njt-hblr-api" },
  { feedId: "path", ns: "path" },
  { feedId: "path-prev", ns: "path", optional: true },
  // PATH's regular schedule converted from panynj.gov (ADR-014); only where the official GTFS has no date.
  { feedId: "path-web", ns: "path", optional: true },
  { feedId: "path-web-prev", ns: "path", optional: true },
  { feedId: "lirr", ns: "lirr" },
  { feedId: "lirr-prev", ns: "lirr", optional: true },
  { feedId: "subway", ns: "subway" },
  { feedId: "subway-prev", ns: "subway", optional: true },
  { feedId: "subway-base", ns: "subway" },
  { feedId: "subway-base-prev", ns: "subway", optional: true },
];

const t0 = performance.now();
const loaded: { feedId: string; ns: string; feed: FeedData; meta: { fetchedAt: string; sha256: string } }[] = [];
for (const s of SOURCES) {
  const t = performance.now();
  if (s.optional && !(await stat(join(root, "data/raw", `${s.feedId}.zip`)).catch(() => undefined))) {
    console.log(`skipped ${s.feedId} (not present)`);
    continue;
  }
  // Required feeds keep their stations after their timetable runs out (see LoadOptions.keepLastWeek);
  // predecessors and the short-horizon HBLR API are optional and age out as before.
  let feed = await loadFeed(s.feedId, join(root, "data/raw", `${s.feedId}.zip`), agencyCfg.feeds[s.rules ?? s.ns]!, dates, { keepLastWeek: !s.optional });
  if (s.feedId === "njt-hblr-api") {
    // The public file numbers routes by position, so look HBLR's current route_id up by line code.
    const base = loaded.find((l) => l.feedId === "njt-rail")!.feed;
    const hblrId = [...base.routes.values()].find((r) => (r.key ?? r.routeId) === "HBLR")?.routeId;
    if (!hblrId) throw new Error(`njt-rail: no HBLR route to rebase ${s.feedId} onto`);
    feed = rebaseFeed(feed, base, { HBLR: hblrId });
  }
  const meta = await readJson<{ fetchedAt: string; sha256: string }>(`data/raw/${s.feedId}.meta.json`);
  loaded.push({ ...s, feed, meta });
  console.log(`loaded ${s.feedId.padEnd(11)} ${String(feed.trips.length).padStart(6)} trips · coverage ${feed.coverage.first}→${feed.coverage.last} · ${Math.round(performance.now() - t)} ms`);
  if (!s.optional && feed.coverage.last && feed.coverage.last < dates.at(-1)!) console.warn(`  ⚠ ${s.feedId}: published service ends ${feed.coverage.last}; later dates have no ${s.ns} timetable ("timetable unavailable"), stations kept from its last week`);
  if (feed.quarantinedRoutes.length) console.warn(`  ⚠ quarantined routes (not on allow-list): ${feed.quarantinedRoutes.join(", ")}`);
  if (feed.midnightWrapsRepaired) console.log(`  repaired ${feed.midnightWrapsRepaired} trips with 00:xx-after-midnight times`);
  if (feed.busTripsExcluded) console.log(`  excluded ${feed.busTripsExcluded} bus trips listed on rail routes (headsign)`);
}

// A predecessor file from before an id renumbering would merge two stations (or two lines) under one
// namespaced id. It only carries yesterday's late trains, so leave it out (2026-11-03: NJT reused
// every stop number; 2026-11-05: its route ids after Meadowlands shifted down by one).
for (const prev of loaded.filter((l) => l.feedId.endsWith("-prev"))) {
  const current = loaded.find((l) => l.feedId === prev.feedId.slice(0, -"-prev".length));
  const stopClash = current ? conflictingStopIds(prev.feed, current.feed) : [];
  const routeClash = current ? conflictingRouteIds(prev.feed, current.feed) : [];
  if (stopClash.length) {
    console.warn(`  ⚠ skipped ${prev.feedId}: ${stopClash.length} stop ids name other stations in ${current!.feedId} (e.g. ${stopClash.slice(0, 5).join(", ")})`);
    loaded.splice(loaded.indexOf(prev), 1);
  } else if (routeClash.length) {
    console.warn(`  ⚠ skipped ${prev.feedId}: route ids ${routeClash.join(", ")} name other lines in ${current!.feedId}`);
    loaded.splice(loaded.indexOf(prev), 1);
  }
}

// Curated config may name NJT stops by station code ("njt-rail@NY"); everything below sees stop ids.
const refErrors: string[] = [];
const refIndex = codeIndex(loaded.map((l) => ({ ns: l.ns, feed: l.feed })));
const rules = resolveCodeRefs(rawRules, refIndex, refErrors);
const curated = resolveCodeRefs(rawCurated, refIndex, refErrors);

const publicCoverage = loaded.map((l) => ({ feedId: l.feedId, coverage: l.feed.coverage }));
const hasTrips = (feedId: string, date: string) => tripsOn(loaded.find((l) => l.feedId === feedId)!.feed, date).length > 0;
/** Which loaded feeds supply each namespace on a date (ADR-003 #7). */
function sourcesFor(date: string) {
  const out: { ns: string; feedId: string; feed: FeedData; coverage: "full" | "regular-schedule" }[] = [];
  const publicIds = publicSourcesFor(date, publicCoverage);
  for (const l of loaded) {
    const inRange = !!l.feed.coverage.first && l.feed.coverage.first <= date && date <= l.feed.coverage.last!;
    if (!inRange) continue;
    if (l.feedId === "njt-rail-api" || l.feedId === "njt-rail-api-prev") {
      // A file generated on day F reliably covers dates ≥ F (NJT drops past dates). For earlier
      // dates prefer the predecessor generated on or before that date, if we have it.
      const generated = (x: (typeof loaded)[number]) => localDateOf(Date.parse(x.meta.fetchedAt));
      const current = loaded.find((x) => x.feedId === "njt-rail-api")!;
      const prev = loaded.find((x) => x.feedId === "njt-rail-api-prev");
      const usePrev = !!prev && date < generated(current) && generated(prev) <= date;
      if ((l.feedId === "njt-rail-api-prev") !== usePrev) continue;
      out.push({ ns: l.ns, feedId: l.feedId, feed: l.feed, coverage: "full" });
    } else if (l.ns === "njt-hblr") {
      // HBLR: the developer API file wherever it has service that day (it carries short-notice
      // changes the public file lacks), otherwise the public rail_data.zip.
      const api = loaded.find((x) => x.feedId === "njt-hblr-api");
      const useApi = !!api && tripsOn(api.feed, date).length > 0;
      if ((l.feedId === "njt-hblr-api") !== useApi) continue;
      if (!useApi && !publicIds.includes(l.feedId)) continue;
      out.push({ ns: l.ns, feedId: l.feedId, feed: l.feed, coverage: "full" });
    } else if (l.feedId === "path-web" || l.feedId === "path-web-prev") {
      // The official GTFS (or its predecessor) wins wherever it has the date. A holiday without a
      // timetable of its own has no trips: it stays "timetable unavailable", never regular times.
      if (pathWebSourceFor(date, publicCoverage, (id) => hasTrips(id, date)) !== l.feedId) continue;
      const dated = tripsOn(l.feed, date).every((t) => isDatedPathService(t.serviceId));
      out.push({ ns: l.ns, feedId: l.feedId, feed: l.feed, coverage: dated ? "full" : "regular-schedule" });
    } else if (publicIds.includes(l.feedId)) out.push({ ns: l.ns, feedId: l.feedId, feed: l.feed, coverage: l.feedId.startsWith("subway-base") ? "regular-schedule" : "full" });
  }
  return out;
}

const feedMeta: Network["feeds"] = loaded.map((l) => ({
  id: l.feedId,
  fetchedAt: l.meta.fetchedAt,
  sha256: l.meta.sha256,
  firstDate: l.feed.coverage.first ?? "",
  lastDate: l.feed.coverage.last ?? "",
}));
const nsFeeds: NamespacedFeed[] = loaded.map((l) => ({ ns: l.ns, feed: l.feed }));
const { network, stopIndex, routeIndex, warnings, errors } = compileNetwork(nsFeeds, rules, curated, feedMeta, hblrBoard.codes);
const fareResult = compileFares(network, await readFareConfigs(join(root, "config/fares")), loaded.filter(l => l.ns === "lirr").map(l => l.feed));
const faresJson = serializeFareTables(fareResult.tables);
for (const warning of fareResult.warnings) console.warn(`  ${warning}`);

// Stop before writing a generation that silently drops lines or mislabels stations. A quarantined
// rail route is either a new line or an agency renumbering its ids (NJT, 2026-11-03: five lines
// vanished and the only symptom was 24 browser tests timing out). Both need a person to review
// config/agencies.json and config/complexes.json; `pnpm feeds:ids` prints the feed's current ids.
const fatal = [
  ...loaded.filter((l) => l.feed.quarantinedRoutes.length).map((l) => `${l.feedId}: rail routes not on the allow-list: ${l.feed.quarantinedRoutes.join(", ")}`),
  ...loaded.filter((l) => l.feed.routeNameMismatches?.length).map((l) => `${l.feedId}: allowed route ids now name other lines: ${l.feed.routeNameMismatches!.join(", ")}`),
  ...refErrors,
  ...errors,
];
if (fatal.length) {
  for (const w of warnings) console.warn(`  ⚠ ${w}`);
  console.error(`\n✖ Feed ids no longer match the curated config (${fatal.length}):`);
  for (const e of fatal) console.error(`  ✖ ${e}`);
  console.error("Review config/agencies.json (allowRoutes, routeNames) and config/complexes.json against `pnpm feeds:ids`; no generation was written.");
  process.exit(1);
}
// Fare revisions get a new generation, preserving the atomic manifest switch for existing tabs.
// Generation files are served as immutable and the service worker keeps them by URL, so anything
// else that changes their bytes must change the generation too: the rules, the curated shapes and the
// compiler itself (C19 S5). Raw feed changes are already covered by the per-feed sha256 inside the network.
const content = JSON.stringify({ ...network, version: "", builtAt: "" }) + faresJson + JSON.stringify(rules) + JSON.stringify([...pathShapes]) + await compilerDigest();
network.version = createHash("sha256").update(content).digest("hex").slice(0, 12);
network.builtAt = new Date().toISOString();
const generation = network.version;
const outDir = join(root, "data/build", generation);
await mkdir(outDir, { recursive: true });
const networkBytes = gzipSync(JSON.stringify(network), { level: 9 });
await writeFile(join(outDir, "network.json.gz"), networkBytes);
await writeFile(join(outDir, "rules.json"), JSON.stringify(rules));
await writeFile(join(outDir, "fares.json"), faresJson);
console.log(
  `network ${generation}: ${network.stops.length} stops · ${network.complexes.length} complexes · ${network.routes.length} routes · ${network.transfers.length} transfers · ${(networkBytes.length / 1024).toFixed(0)} KB gz`,
);
for (const w of warnings) console.warn(`  ⚠ ${w}`);
// The relay only serves boards for allow-listed station codes (apps/edge/src/board-codes.json).
const boardCodes = await readJson<{ njtRail: string[]; hblr: string[] }>("apps/edge/src/board-codes.json");
for (const [agency, list] of [["njt-rail", boardCodes.njtRail], ["njt-hblr", boardCodes.hblr]] as const) {
  const missing = [...new Set(network.stops.filter((s) => s.agency === agency && s.code && !list.includes(s.code)).map((s) => s.code!))];
  if (missing.length) console.warn(`  ⚠ ${agency} board codes missing from apps/edge/src/board-codes.json (relay will refuse them): ${missing.join(", ")}`);
}

const manifest = {
  generation,
  builtAt: network.builtAt,
  network: `${generation}/network.json.gz`,
  // Rules travel with the generation they were compiled into, so a tab never mixes them (C7 M5).
  rules: `${generation}/rules.json`,
  fares: `${generation}/fares.json`,
  coverage: Object.fromEntries(loaded.map((l) => [l.feedId, l.feed.coverage])),
  // Dates inside a converted PATH file's coverage that it supplies nothing on by design (holidays;
  // for path-web-prev also dates path-web has taken over), for the data gate.
  noService: Object.fromEntries(loaded.filter((l) => l.feedId === "path-web" || l.feedId === "path-web-prev").map((l) => [l.feedId, pathWebNoService(dates, l.feedId, publicCoverage, (date) => hasTrips(l.feedId, date))])),
  geometry: {} as Record<string, { file: string; bytes: number; segments: number; missing: number }>,
  days: {} as Record<string, Record<string, { file: string; bytes: number; sha256: string; feedId: string; coverage: string }>>,
};
// The API HBLR file is rebased onto the public stops and carries no shapes; the public file draws HBLR.
const geometryCollectors = new Map(loaded.filter((l) => l.feedId !== "njt-hblr-api").map((l) => [l.feedId, new GeometryCollector(l.ns, l.feed, network, l.ns === "path" ? pathShapes : undefined)]));
let total = 0;
/** complex index → route indices serving it (any day), for autocomplete line badges. */
const complexRoutes = new Map<number, Set<number>>();
for (const date of dates) {
  const day: (typeof manifest.days)[string] = {};
  for (const src of sourcesFor(date)) {
    const { timetable, droppedOccurrences } = compileServiceDay(src.ns, src.feed, tripsOn(src.feed, date), date, generation, stopIndex, routeIndex);
    geometryCollectors.get(src.feedId)?.add(timetable);
    for (const p of timetable.patterns) {
      for (const s of p.stops) {
        const c = network.stops[s]!.complex;
        let set = complexRoutes.get(c);
        if (!set) complexRoutes.set(c, (set = new Set()));
        set.add(p.route);
      }
    }
    const bytes = gzipSync(encodeTimetable(timetable), { level: 9 });
    const file = `${generation}/tt/${date}/${src.ns}.bin.gz`;
    await mkdir(join(root, "data/build", generation, "tt", date), { recursive: true });
    await writeFile(join(root, "data/build", file), bytes);
    day[src.ns] = { file, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), feedId: src.feedId, coverage: src.coverage };
    total += bytes.length;
    if (droppedOccurrences) console.log(`  ${date} ${src.ns}: dropped ${droppedOccurrences} pass-through occurrences`);
  }
  manifest.days[date] = day;
  const summary = Object.entries(day).map(([ns, d]) => `${ns} [${d.feedId}] ${(d.bytes / 1024).toFixed(0)}K${d.coverage === "full" ? "" : "*"}`);
  const missing = ["njt-rail", "njt-hblr", "path", "lirr", "subway"].filter((ns) => !day[ns]);
  console.log(`${date}: ${summary.join(" · ")}${missing.length ? ` · ⚠ no timetable: ${missing.join(", ")}` : ""}`);
}
await mkdir(join(outDir, "geo"), { recursive: true });
for (const ns of [...new Set(loaded.map((l) => l.ns))].sort()) {
  const t = performance.now();
  const sources = loaded.filter((l) => l.ns === ns && geometryCollectors.has(l.feedId)).map((l) => ({ collector: geometryCollectors.get(l.feedId)!, zipPath: join(root, "data/raw", `${l.feedId}.zip`) }));
  const result = await buildGeometry(ns, generation, sources, network);
  const file = `${generation}/geo/${ns}.json.gz`;
  await writeFile(join(root, "data/build", file), result.gzip);
  manifest.geometry[ns] = { file, bytes: result.gzip.length, segments: Object.keys(result.file.segments).length, missing: result.missing.length };
  console.log(`geometry ${ns}: ${manifest.geometry[ns]!.segments} segments · missing ${result.missing.length} ${JSON.stringify(result.reasons)} · ${(result.gzip.length / 1024).toFixed(1)} KB gz · ${Math.round(performance.now() - t)} ms`);
  for (const m of result.missing.slice(0, 10)) console.log(`  ${m.key}: ${m.reason}`);
}
// Small, uncompressed-friendly station index for instant client-side autocomplete.
const stations = network.complexes.map((c, i) => ({
  id: c.id,
  name: c.name,
  locality: c.locality,
  aliases: c.aliases,
  ...(c.formerIds ? { formerIds: c.formerIds } : {}),
  agencies: c.agencies,
  lat: Math.round(c.lat * 1e5) / 1e5,
  lon: Math.round(c.lon * 1e5) / 1e5,
  stops: c.stops.map((s) => network.stops[s]!.id),
  routes: [...(complexRoutes.get(i) ?? [])].map((r) => network.routes[r]!).sort((a, b) => a.agency.localeCompare(b.agency) || a.shortName.localeCompare(b.shortName, "en", { numeric: true })).map((r) => ({ id: r.id, name: r.shortName || r.longName, color: r.color, text: r.textColor, agency: r.agency })),
})).filter((s) => s.routes.length > 0);
const stationsJson = JSON.stringify({ generation, stations });
await writeFile(join(outDir, "stations.json"), stationsJson);
(manifest as Record<string, unknown>).stations = `${generation}/stations.json`;
console.log(`stations.json: ${stations.length} stations, ${(stationsJson.length / 1024).toFixed(0)} KB raw / ${(gzipSync(stationsJson).length / 1024).toFixed(0)} KB gz`);
await writeFile(join(root, "data/build/manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`\nGeneration ${generation}: ${dates.length} days, ${(total / 1024).toFixed(0)} KB gz timetables, built in ${Math.round(performance.now() - t0)} ms (* = regular schedule only)`);
