/**
 * Dev check: how much of the live LIRR + subway GTFS-RT matches the current build, and why the rest doesn't
 * (incl. ADDED trips, M14). Uses yesterday + today (New York) like the app.
 * Usage: tsx rt-census.ts [--nyct nyct-v2] (the NYCT feed path; `--nyct nyct` checks the retiring v1 feeds)
 */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { addDays, decodeTimetable, localDateOf, type Network, type ServiceDayTimetable } from "@railrouter/core";
import { decodeFeedMessage, matchLirr, matchSubway } from "@railrouter/realtime";

const root = resolve(import.meta.dirname, "../../../..");
const manifest = JSON.parse(await readFile(join(root, "data/build/manifest.json"), "utf8"));
const network = JSON.parse(gunzipSync(await readFile(join(root, "data/build", manifest.network))).toString()) as Network;
const today = localDateOf(Date.now());
const load = async (ns: string) =>
  (await Promise.all([addDays(today, -1), today].map(async (date): Promise<ServiceDayTimetable[]> => {
    const e = manifest.days[date]?.[ns];
    return e ? [decodeTimetable(gunzipSync(await readFile(join(root, "data/build", e.file))))] : [];
  }))).flat();
const MTA = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/";
const nyctAt = process.argv.indexOf("--nyct");
const NYCT = nyctAt >= 0 ? process.argv[nyctAt + 1]! : "nyct-v2";
const FEEDS: [string, string][] = [["lirr", "lirr%2Fgtfs-lirr"], ...["-1234567", "-ace", "-bdfm", "-g", "-jz", "-nqrw", "-l", "-si"].map((s): [string, string] => [`subway${s}`, `${NYCT}%2Fgtfs${s === "-1234567" ? "" : s}`])];
const lirr = await load("lirr"), subway = await load("subway");
let trips = 0, matched = 0, feedStops = 0, placedStops = 0;
for (const [name, path] of FEEDS) {
  const msg = decodeFeedMessage(new Uint8Array(await (await fetch(MTA + path)).arrayBuffer()));
  const m = name === "lirr" ? matchLirr(msg, lirr, network) : matchSubway(msg, subway, network);
  const count = (xs: string[]) => JSON.stringify(xs.reduce<Record<string, number>>((o, k) => ((o[k] = (o[k] ?? 0) + 1), o), {}));
  trips += m.matched.length + m.unmatched.length + m.ambiguous.length;
  matched += m.matched.length;
  // Stop updates placed on a timetable stop, out of all stop updates in the feed (v2 also sends past stops).
  const fed = msg.entity.reduce((n, e) => n + (e.tripUpdate && !e.isDeleted ? e.tripUpdate.stopTimeUpdate.length : 0), 0);
  const placed = m.matched.reduce((n, u) => n + u.stops.length, 0);
  feedStops += fed; placedStops += placed;
  console.log(`${name.padEnd(15)} matched ${count(m.matched.map((u) => u.status))} · unmatched ${count(m.unmatched.map((u) => u.reason))} · ambiguous ${m.ambiguous.length} · stops placed ${placed} of ${fed} in feed`);
}
console.log(`total ${matched}/${trips} trip updates matched (${((100 * matched) / trips).toFixed(1)} %), stops placed ${placedStops} of ${feedStops} in feed, NYCT path ${NYCT}, service days ${addDays(today, -1)}+${today}`);
