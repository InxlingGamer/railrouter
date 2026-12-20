/** Dev check: match recorded/live realtime against the current build. Usage: tsx rt-check.ts [--live] */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { decodeTimetable, type Network, type ServiceDayTimetable } from "@railrouter/core";
import { decodeFeedMessage, matchLirr, matchPath, matchSubway, parseRidePath } from "@railrouter/realtime";
const root = resolve(import.meta.dirname, "../../../..");
const live = process.argv.includes("--live");
const manifest = JSON.parse(await readFile(join(root, "data/build/manifest.json"), "utf8"));
const network = JSON.parse(gunzipSync(await readFile(join(root, "data/build", manifest.network))).toString()) as Network;
const load = async (ns: string, date: string): Promise<ServiceDayTimetable[]> => {
  const e = manifest.days[date]?.[ns];
  return e ? [decodeTimetable(gunzipSync(await readFile(join(root, "data/build", e.file))))] : [];
};
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(Date.now()).replace(/-/g, "");
const dates = live ? [today] : ["20261009"];
const rec = join(root, "packages/realtime/test/fixtures/recorded-20261009");
const MTA = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/";
const get = async (url: string, file: string) => (live ? new Uint8Array(await (await fetch(url)).arrayBuffer()) : new Uint8Array(await readFile(join(rec, file))));
const tt = async (ns: string) => (await Promise.all(dates.map((d) => load(ns, d)))).flat();

const l = matchLirr(decodeFeedMessage(await get(`${MTA}lirr%2Fgtfs-lirr`, "lirr.pb")), await tt("lirr"), network);
console.log(`LIRR   matched ${l.matched.length} · unmatched ${l.unmatched.length} · ambiguous ${l.ambiguous.length}`);
const a = matchSubway(decodeFeedMessage(await get(`${MTA}nyct-v2%2Fgtfs-ace`, "subway-ace.pb")), await tt("subway"), network);
console.log(`ACE    matched ${a.matched.length} · unmatched ${a.unmatched.length} · ambiguous ${a.ambiguous.length}`);
const pathJson = live ? await (await fetch("https://www.panynj.gov/bin/portauthority/ridepath.json")).json() : JSON.parse(await readFile(join(rec, "path-ridepath.json"), "utf8"));
const cds = parseRidePath(pathJson);
const p = matchPath(cds, await tt("path"), network);
console.log(`PATH   countdowns ${cds.length} · matched ${p.updates.length} · ambiguous ${p.ambiguous} · unmatched ${p.unmatched}`);
const delays = p.updates.map((u) => Math.round((u.stops[0]!.departureMs! - 0) / 1000));
void delays;
