/**
 * Dev check: fetch an HBLR stop board through the deployed relay and compare it with the timetable.
 * Usage: tsx hblr-check.ts [stop-name-substring=9th] [--relay https://...]
 */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { decodeTimetable, type Network, type ServiceDayTimetable } from "@railrouter/core";
import { matchHblrBoard } from "@railrouter/realtime";
import { parseFrame } from "../../../../apps/edge/src/relay.ts";

const root = resolve(import.meta.dirname, "../../../..");
const args = process.argv.slice(2);
const ri = args.indexOf("--relay");
const relay = ri >= 0 ? args[ri + 1]! : "https://rt.railrouter.app";
const q = (args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--relay") ?? "9th").toLowerCase();

const manifest = JSON.parse(await readFile(join(root, "data/build/manifest.json"), "utf8"));
const network = JSON.parse(gunzipSync(await readFile(join(root, "data/build", manifest.network))).toString()) as Network;
const nyDate = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(ms).replace(/-/g, "");
const now = Date.now();
const dates = [nyDate(now - 86_400_000), nyDate(now)];
const timetables: ServiceDayTimetable[] = [];
for (const d of dates) {
  const e = manifest.days[d]?.["njt-hblr"];
  if (e) timetables.push(decodeTimetable(gunzipSync(await readFile(join(root, "data/build", e.file)))));
}

const stop = network.stops.find((s) => s.id.startsWith("njt-hblr:") && s.code && s.name.toLowerCase().includes(q));
if (!stop) throw new Error(`No HBLR stop with a board code matching "${q}"`);
const feed = `hblr-board-${stop.code}`;
const res = await fetch(`${relay}/rt?feeds=${feed}`, { headers: { origin: "https://railrouter.app" } });
console.log(`${stop.name} (${stop.id}, code ${stop.code}) · relay HTTP ${res.status}`);
const part = parseFrame(new Uint8Array(await res.arrayBuffer())).find((p) => p.name === feed);
if (!part) throw new Error("Board missing from relay frame");
const text = new TextDecoder().decode(part.body);
if (part.status !== 200) throw new Error(`Board status ${part.status}: ${text.slice(0, 200)}`);
const json = JSON.parse(text);
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

console.log(`\nBoard rows (now ${clock(now)}):`);
for (const d of json.DVTrip ?? []) console.log(`  ${String(d.header).padEnd(32)} sched ${String(d.sched_dep_time).padEnd(24)} status ${String(d.departurestatus).padEnd(12)} vehicle ${d.vehicle_id ?? "-"}`);

const m = matchHblrBoard(json, stop.code!, timetables, network, now);
console.log(`\nmatched ${m.matched} · unmatched ${m.unmatched} · ambiguous ${m.ambiguous} · estimates ${m.updates.length}`);
for (const u of m.updates) {
  const s = u.stops[0]!;
  console.log(`  ${u.tripId}@${u.serviceDate} → predicted ${clock(s.departureMs!)}`);
}
