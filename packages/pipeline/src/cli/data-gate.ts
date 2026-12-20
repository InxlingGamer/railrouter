/** Pre-deploy checks against the manifest's immutable generation; never fetches feeds. */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import {
  AGENCY_IDS, addDays, decodeTimetable, localDateOf, mergeTimetables, wallClockToMs,
  type AgencyId, type Network, type PlanQuery, type ServiceDayTimetable,
} from "@railrouter/core";
import { plan } from "@railrouter/engine";
import { validateItinerary, type TransferRules } from "@railrouter/verify";
import { weekdayOf } from "../service-calendar.ts";

// Cached official feeds compiled 2026-10-12: normal Tue 20261013 counts, then the
// lower of Sat/Sun 20261017/18 counts. Floors are rounded down to about 30%.
// agency       weekday  weekend   floors (weekday/weekend)
// njt-rail         771      493       230 / 145
// njt-hblr         506      238       150 / 70
// path            952      512       280 / 150
// lirr            932      724       275 / 210
// subway         8569     5770      2500 / 1700
export const TRIP_FLOORS: Record<AgencyId, { weekday: number; weekend: number }> = {
  "njt-rail": { weekday: 230, weekend: 145 },
  "njt-hblr": { weekday: 150, weekend: 70 },
  path: { weekday: 280, weekend: 150 },
  lirr: { weekday: 275, weekend: 210 },
  subway: { weekday: 2500, weekend: 1700 },
};

// Passenger stops per agency in the network, from the 2026-11-02 build (njt-rail 164, njt-hblr 24,
// path 28, lirr 125, subway 991), floors about 88% of that. Unlike daily trip counts, the set of
// stations barely moves between releases; NJT renumbering its route ids on 2026-11-03 dropped
// njt-rail to 127 stops while every trip floor still passed.
export const STOP_FLOORS: Record<AgencyId, number> = {
  "njt-rail": 145,
  "njt-hblr": 21,
  path: 24,
  lirr: 110,
  subway: 870,
};

/**
 * Exact complex ids observed in the generation's stations.json, not name guesses. The check passes
 * if any pair has a validated journey: planned weekend closures (e.g. PATH's 33 St branch) must not
 * block every deploy, while an empty or broken agency still fails all of them.
 */
export const JOURNEY_PAIRS: Record<AgencyId, readonly (readonly [string, string])[]> = {
  "njt-rail": [["newark-penn", "ny-penn"], ["njt-tr", "newark-penn"]],
  "njt-hblr": [["njt-hblr-38579", "njt-hblr-38578"], ["hoboken", "exchange-place"]],
  path: [["hoboken", "path-33rd"], ["path-name-journal-square", "wtc"], ["newark-penn", "wtc"]],
  lirr: [["jamaica", "ny-penn"], ["jamaica", "atlantic"], ["lirr-27", "jamaica"]],
  subway: [["subway-127", "grand-central"], ["subway-635", "wtc"]],
};

export interface GateManifest {
  generation: string;
  network: string;
  rules: string;
  stations: string;
  coverage: Record<string, { first?: string; last?: string }>;
  /** Dates inside a feed's coverage it deliberately has no service on (path-web: PATH holidays). */
  noService?: Record<string, string[]>;
  days: Record<string, Partial<Record<AgencyId, { file: string; feedId: string; coverage: string }>>>;
}
export interface GateData {
  manifest: GateManifest;
  network: Network;
  stations: { id: string; stops: string[] }[];
  rules: TransferRules;
  timetables: Map<string, Map<AgencyId, ServiceDayTimetable>>;
}
export interface GateReport {
  errors: string[];
  warnings: string[];
  observations: string[];
}

export function tripFloor(agency: AgencyId, date: string): number {
  const day = weekdayOf(date);
  return TRIP_FLOORS[agency][day === 0 || day === 6 ? "weekend" : "weekday"];
}

// Feed ids differ from namespaces (public njt-rail supplies HBLR). Predecessors
// and the regular subway schedule count as coverage for their namespace too.
const FEED_IDS: Record<AgencyId, string[]> = {
  "njt-rail": ["njt-rail-api"], "njt-hblr": ["njt-rail", "njt-hblr-api"],
  path: ["path", "path-web"], lirr: ["lirr"], subway: ["subway", "subway-base"],
};
function ranges(manifest: GateManifest, agency: AgencyId): { first: string; last: string }[] {
  return FEED_IDS[agency].flatMap((id) => [id, `${id}-prev`])
    .map((key) => manifest.coverage[key])
    .filter((r): r is { first: string; last: string } => !!r?.first && !!r.last);
}
function covered(manifest: GateManifest, agency: AgencyId, date: string): boolean {
  return FEED_IDS[agency].flatMap((id) => [id, `${id}-prev`]).some((key) => {
    const r = manifest.coverage[key];
    return !!r?.first && !!r.last && r.first <= date && date <= r.last && !manifest.noService?.[key]?.includes(date);
  });
}

/** Pure checks: explicit clock for deterministic tests and New York service dates. */
export function checkDataGate(data: GateData, nowMs: number): GateReport {
  const { network, manifest } = data;
  const report: GateReport = { errors: [], warnings: [], observations: [] };
  const today = localDateOf(nowMs);
  const tomorrow = addDays(today, 1);
  if (network.version !== manifest.generation) report.errors.push("Network generation differs from manifest");
  for (const agency of AGENCY_IDS) {
    const stops = network.stops.filter((s) => s.agency === agency).length;
    const routes = network.routes.filter((r) => r.agency === agency).length;
    report.observations.push(`${agency}: ${stops} stops, ${routes} routes`);
    if (!stops || !routes) report.errors.push(`${agency}: zero stops or routes`);
    else if (stops < STOP_FLOORS[agency]) report.errors.push(`${agency}: ${stops} stops below floor ${STOP_FLOORS[agency]} (lines or stations missing from the feed or the allow-list)`);
    for (const date of [today, tomorrow]) {
      const tt = data.timetables.get(date)?.get(agency);
      const count = tt?.trips.length ?? 0;
      report.observations.push(`${agency} ${date}: ${count} trips${date === tomorrow ? ` (floor ${tripFloor(agency, date)})` : ""}`);
      if (!tt || !tt.patterns.length || !count) {
        const message = `${agency} ${date}: no nonempty timetable`;
        if (covered(manifest, agency, date)) report.errors.push(`${message} within feed coverage`);
        else report.warnings.push(`${message}; outside feed coverage`);
      }
      if (tt && (tt.date !== date || tt.networkVersion !== manifest.generation)) report.errors.push(`${agency} ${date}: timetable date/generation mismatch`);
      if (date === tomorrow && tt && count < tripFloor(agency, date)) report.errors.push(`${agency} ${date}: ${count} trips below floor ${tripFloor(agency, date)}`);
      if (manifest.days[date]?.[agency]?.coverage === "regular-schedule") report.warnings.push(`${agency} ${date}: regular schedule only`);
    }
    // An agency that has not yet published its next timetable must not block every other
    // agency's deploy (PATH 2026-11-14). feed-health raises the alarm for that case; a feed
    // with no dates at all is still a build failure.
    if (!ranges(manifest, agency).length) { report.errors.push(`${agency}: no feed has service dates`); continue; }
    if (!covered(manifest, agency, tomorrow)) { report.warnings.push(`${agency}: journey check skipped; ${tomorrow} is outside feed coverage`); continue; }
    const stationStops = (id: string) => data.stations.find((s) => s.id === id)?.stops.filter((id) => network.stops.some((s) => s.id === id && s.agency === agency)) ?? [];
    // Isolate the agency so another railway cannot mask a broken timetable.
    const days = new Map<string, ServiceDayTimetable>();
    const missing: { agency: AgencyId; date: string }[] = [];
    for (const date of [today, tomorrow, addDays(tomorrow, 1)]) {
      const tt = data.timetables.get(date)?.get(agency);
      if (tt) days.set(date, mergeTimetables([tt]));
      else missing.push({ agency, date });
    }
    let passed = false;
    let resolved = 0;
    for (const [fromId, toId] of JOURNEY_PAIRS[agency]) {
      const originStops = stationStops(fromId);
      const destinationStops = stationStops(toId);
      if (!originStops.length || !destinationStops.length) {
        report.warnings.push(`${agency}: journey stations ${fromId} -> ${toId} missing agency stops`);
        continue;
      }
      resolved++;
      const query: PlanQuery = { originStops, destinationStops, departAfterMs: wallClockToMs(tomorrow, 10, 0), bufferSec: 0, maxTransfers: 4, windowSec: 7200 };
      try {
        const result = plan({ network, days, missing, validate: (it, used) => validateItinerary(it, { network, days: used, rules: data.rules, query }) }, query);
        const positive = result.itineraries.filter((it) => it.legs.some((leg) => leg.kind === "transit" && leg.agency === agency && leg.serviceDate === tomorrow));
        report.observations.push(`${agency}: ${fromId} -> ${toId}, ${positive.length} validated itineraries for ${tomorrow} 10:00`);
        if (result.rejected.length) report.warnings.push(`${agency}: validator rejected ${result.rejected.length} candidate itineraries`);
        if (positive.length) { passed = true; break; }
        report.warnings.push(`${agency}: no journey ${fromId} -> ${toId} (closure?), trying the next pair`);
      } catch (error) {
        report.errors.push(`${agency}: positive journey check threw: ${(error as Error).message}`);
      }
    }
    if (!resolved) report.errors.push(`${agency}: journey stations missing agency stops for every check pair`);
    else if (!passed) report.errors.push(`${agency}: positive journey check failed (no validated journey for any check pair)`);
  }
  return report;
}

/** Reject references outside the generation selected by the atomic manifest. */
export function generationFile(buildDir: string, generation: string, file: string): string {
  if (!/^[a-f0-9]{12}$/.test(generation) || !file.startsWith(`${generation}/`) || file.includes("\\") || file.split("/").some((s) => s === ".." || s === "." || !s)) throw new Error("Invalid generation asset path");
  return join(buildDir, file);
}

export async function readGateData(buildDir: string, nowMs: number): Promise<GateData> {
  const json = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, "utf8")) as T;
  const manifest = await json<GateManifest>(join(buildDir, "manifest.json"));
  const file = (path: string) => generationFile(buildDir, manifest.generation, path);
  const network = JSON.parse(gunzipSync(await readFile(file(manifest.network))).toString()) as Network;
  const rules = await json<TransferRules>(file(manifest.rules));
  const stations = await json<{ generation: string; stations: GateData["stations"] }>(file(manifest.stations));
  if (stations.generation !== manifest.generation) throw new Error("Station index generation differs from manifest");
  const today = localDateOf(nowMs);
  const timetables: GateData["timetables"] = new Map();
  for (const date of [today, addDays(today, 1), addDays(today, 2)]) {
    const parts = new Map<AgencyId, ServiceDayTimetable>();
    for (const agency of AGENCY_IDS) {
      const entry = manifest.days[date]?.[agency];
      if (entry) parts.set(agency, decodeTimetable(gunzipSync(await readFile(file(entry.file)))));
    }
    timetables.set(date, parts);
  }
  return { manifest, network, rules, stations: stations.stations, timetables };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    // --date YYYYMMDD: judge as of noon New York time that day (CI expiry rehearsal).
    const at = process.argv.indexOf("--date");
    const date = at >= 0 ? process.argv[at + 1] : undefined;
    if (date !== undefined && !/^\d{8}$/.test(date)) throw new Error(`--date wants YYYYMMDD, got ${date}`);
    const nowMs = date ? wallClockToMs(date, 12, 0) : Date.now();
    const data = await readGateData(resolve(import.meta.dirname, "../../../../data/build"), nowMs);
    const report = checkDataGate(data, nowMs);
    for (const observation of report.observations) console.log(observation);
    for (const warning of report.warnings) console.warn(`WARNING: ${warning}`);
    for (const error of report.errors) console.error(`FAIL: ${error}`);
    console.log(`Data gate: ${report.errors.length ? "FAILED" : "PASSED"} (${data.manifest.generation})`);
    if (report.errors.length) process.exitCode = 1;
  } catch (error) {
    console.error(`Data gate failed to load: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
