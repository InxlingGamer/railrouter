/**
 * Plan a trip from the command line against the latest data build.
 * Usage: tsx plan.ts "<from>" "<to>" [--at "2026-10-13 08:00"] [--arrive-by] [--buffer 0] [--walk-extra 120] [--window 120] [--json]
 * <from>/<to> match station complex ids, names or aliases (case-insensitive).
 */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  decodeTimetable,
  formatClock,
  mergeTimetables,
  serviceDayOriginMs,
  type AgencyId,
  type Network,
  type ServiceDayTimetable,
  type PlanQuery,
  type StationComplex,
  wallClockToMs,
} from "@railrouter/core";
import { plan } from "@railrouter/engine";
import { validateItinerary } from "@railrouter/verify";

const root = resolve(import.meta.dirname, "../../../..");
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const positional = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1]!.startsWith("--") && !["--arrive-by", "--json"].includes(args[i - 1]!)));
const [fromQ, toQ] = positional;
if (!fromQ || !toQ) throw new Error('Usage: plan.ts "<from>" "<to>" [--at "YYYY-MM-DD HH:MM"] [--arrive-by]');

const manifest = JSON.parse(await readFile(join(root, "data/build/manifest.json"), "utf8"));
const network = JSON.parse(gunzipSync(await readFile(join(root, "data/build", manifest.network))).toString()) as Network;

function findComplex(q: string): StationComplex {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const nq = norm(q);
  const exact = network.complexes.filter((c) => c.id === q || norm(c.name) === nq || c.aliases.some((a) => norm(a) === nq));
  const hits = exact.length ? exact : network.complexes.filter((c) => norm(c.name).includes(nq));
  if (hits.length === 0) throw new Error(`No station matches "${q}"`);
  if (hits.length > 1) console.warn(`"${q}" is ambiguous; using ${hits[0]!.name} [${hits[0]!.id}] (also: ${hits.slice(1, 6).map((c) => `${c.name} [${c.id}]`).join(", ")})`);
  return hits[0]!;
}

/** Parse "YYYY-MM-DD HH:MM" as New York wall-clock time. */
function parseLocal(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/.exec(s);
  if (!m) throw new Error(`Bad --at "${s}"`);
  // Same civil-time resolution as the web app (C7 L3: the noon-anchor shortcut was an hour off on
  // the fall-back date; the repeated 1 AM hour resolves to its first occurrence, ADR-003).
  return wallClockToMs(`${m[1]}${m[2]}${m[3]}`, Number(m[4]), Number(m[5]));
}

const from = findComplex(fromQ);
const to = findComplex(toQ);
const atMs = opt("at") ? parseLocal(opt("at")!) : Date.now();

const days = new Map<string, ServiceDayTimetable>();
const missing: { agency: AgencyId; date: string }[] = [];
const AGENCY_FILES: Record<string, AgencyId[]> = { "njt-rail": ["njt-rail"], "njt-hblr": ["njt-hblr"], path: ["path"], lirr: ["lirr"], subway: ["subway"] };
for (const [date, entry] of Object.entries(manifest.days as Record<string, Record<string, { file: string }>>)) {
  const parts: ServiceDayTimetable[] = [];
  for (const ns of Object.keys(AGENCY_FILES)) {
    const e = entry[ns];
    if (!e) {
      for (const a of AGENCY_FILES[ns]!) missing.push({ agency: a, date });
      continue;
    }
    parts.push(decodeTimetable(gunzipSync(await readFile(join(root, "data/build", e.file)))));
  }
  if (parts.length) days.set(date, mergeTimetables(parts));
}

// The generation's rules (code references such as njt-rail@NY resolved to stop ids, ADR-012).
const rules = JSON.parse(await readFile(join(root, "data/build", manifest.rules), "utf8"));
const query: PlanQuery = {
  originStops: from.stops.map((s) => network.stops[s]!.id),
  destinationStops: to.stops.map((s) => network.stops[s]!.id),
  ...(flag("arrive-by") ? { arriveByMs: atMs } : { departAfterMs: atMs }),
  bufferSec: Number(opt("buffer") ?? 0),
  // Seconds added to walks (the site's setting); omitted = the default from rules.json (ADR-008).
  ...(opt("walk-extra") !== undefined ? { walkExtraSec: Number(opt("walk-extra")) } : {}),
  maxTransfers: Number(opt("max-transfers") ?? 4),
  windowSec: Number(opt("window") ?? 120) * 60,
};
const t0 = performance.now();
const result = plan(
  // Every itinerary is re-checked by the independent validator (packages/verify) before display.
  { network, days, missing, validate: (it, used) => validateItinerary(it, { network, days: used, rules, query }) },
  query,
);
const ms = performance.now() - t0;

if (flag("json")) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const clock = (t: number) => formatClock(t).padStart(8);
  console.log(`\n${from.name} → ${to.name}  ·  ${flag("arrive-by") ? "arrive by" : "depart after"} ${new Date(atMs).toLocaleString("en-US", { timeZone: "America/New_York" })}  ·  ${result.status.kind}  ·  ${ms.toFixed(0)} ms`);
  if (result.missingTimetables.length) console.log(`  ⚠ missing timetables: ${[...new Set(result.missingTimetables.map((m) => `${m.agency} ${m.date}`))].join(", ")}`);
  for (const it of result.itineraries) {
    const dur = Math.round((it.arrivalMs - it.departureMs) / 60000);
    console.log(`\n■ ${clock(it.departureMs)} → ${clock(it.arrivalMs)}  ${dur} min · ${it.transfers} transfer(s) · walk ${Math.round(it.walkSec / 60)} min · min spare ${Number.isFinite(it.minSpareSec) ? Math.round(it.minSpareSec / 60) + " min" : "—"}  ${it.labels.map((l) => `[${l}]`).join(" ")}`);
    for (const leg of it.legs) {
      if (leg.kind === "transit") {
        const num = leg.trainNumber ? ` #${leg.trainNumber}` : "";
        console.log(`   ${clock(leg.board.time.scheduledMs)}  ${leg.agency.toUpperCase().padEnd(8)} ${leg.routeName}${num} → ${leg.headsign}`);
        console.log(`             board ${leg.board.stopName}  ·  alight ${leg.alight.stopName} at ${formatClock(leg.alight.time.scheduledMs)}  (${leg.intermediate.length} stops between)`);
      } else {
        console.log(`             ↳ change ${leg.fromStopName} → ${leg.toStopName}: walk ~${Math.round(leg.walkSec / 60)} min, need ${+(leg.requiredSec / 60).toFixed(1)} min (${leg.rule}), have ${Math.round(leg.availableSec / 60)} min`);
      }
    }
  }
  if (result.rejected.length) {
    console.log(`\n⚠ ${result.rejected.length} itineraries rejected by the independent validator:`);
    for (const r of result.rejected.slice(0, 5)) console.log(`   ${r.itinerary.key}\n     ${r.violations.join("\n     ")}`);
  } else console.log(`\n✓ all ${result.itineraries.length} itineraries passed the independent validator`);
}
