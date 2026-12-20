/**
 * Report only (never fails the workflow): the ids an agency feed uses right now, next to the ids
 * production was built with, plus realtime feed freshness. Use it when the build stops with
 * "Feed ids no longer match the curated config" to update config/agencies.json and
 * config/complexes.json. Usage: tsx feed-ids.ts [feedId ...] (default: njt-rail-api)
 */
import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Network } from "@railrouter/core";
import { decodeFeedMessage } from "@railrouter/realtime";
import { GtfsZip } from "../gtfs-zip.ts";

const root = resolve(import.meta.dirname, "../../../..");
const PRODUCTION = "https://railrouter.app";
const MTA = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/";
const feedIds = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const nowMs = Date.now();

interface FeedIds { stops: Map<string, { code: string; name: string }>; trips: Set<string>; routes: Set<string> }

async function feedReport(feedId: string): Promise<FeedIds> {
  const path = join(root, "data/raw", `${feedId}.zip`);
  const stops = new Map<string, { code: string; name: string }>();
  const trips = new Set<string>(), routes = new Set<string>();
  if (!(await stat(path).catch(() => undefined))) {
    console.log(`\n## ${feedId}: not present`);
    return { stops, trips, routes };
  }
  const zip = await GtfsZip.open(path, { feed: true });
  try {
    const tripsByRoute = new Map<string, number>();
    for await (const t of zip.rows("trips.txt")) {
      tripsByRoute.set(t.route_id!, (tripsByRoute.get(t.route_id!) ?? 0) + 1);
      trips.add(t.trip_id!);
    }
    console.log(`\n## ${feedId} routes (route_id | type | short | long | trips)`);
    for (const r of await zip.readAll("routes.txt")) {
      routes.add(r.route_id!);
      console.log(`  ${r.route_id} | ${r.route_type} | ${r.route_short_name ?? ""} | ${r.route_long_name ?? ""} | ${tripsByRoute.get(r.route_id!) ?? 0}`);
    }
    console.log(`\n## ${feedId} stops (stop_id | stop_code | stop_name | lat,lon | parent)`);
    for (const s of await zip.readAll("stops.txt")) {
      stops.set(s.stop_id!, { code: s.stop_code ?? "", name: s.stop_name ?? "" });
      console.log(`  ${s.stop_id} | ${s.stop_code ?? ""} | ${s.stop_name ?? ""} | ${s.stop_lat},${s.stop_lon} | ${s.parent_station ?? ""}`);
    }
    const sample = (await zip.readAll("trips.txt")).slice(0, 3).map((t) => `${t.trip_id} (${t.trip_short_name ?? ""})`);
    console.log(`\n## ${feedId} sample trip ids: ${sample.join(", ")}`);
  } finally {
    zip.close();
  }
  return { stops, trips, routes };
}

/** Relay frame: "RRRT" u8 version, u8 count, then u8 nameLen, name, u16 status, f64 fetchedAt, u32 len, bytes. */
function parseFrame(bytes: Uint8Array): { name: string; status: number; body: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  if (dec.decode(bytes.subarray(0, 4)) !== "RRRT") throw new Error("not a relay frame");
  let o = 5;
  const count = view.getUint8(o++);
  const out: { name: string; status: number; body: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    const n = view.getUint8(o++);
    const name = dec.decode(bytes.subarray(o, o + n));
    o += n;
    const status = view.getUint16(o, true);
    o += 10;
    const len = view.getUint32(o, true);
    o += 4;
    out.push({ name, status, body: bytes.subarray(o, o + len) });
    o += len;
  }
  return out;
}

/** Do NJT's GTFS-RT trip, route and stop ids belong to the static feed we just downloaded? */
async function njtRealtimeIds(ids: FeedIds): Promise<void> {
  const relay = process.env.RT_URL;
  if (!relay) return console.log("  njt-rail: RT_URL not set, skipped");
  try {
    const res = await fetch(`${relay}/rt?feeds=njt-rail`, { headers: { origin: PRODUCTION } });
    const part = parseFrame(new Uint8Array(await res.arrayBuffer())).find((p) => p.name === "njt-rail");
    if (!part || part.status !== 200) return console.log(`  njt-rail: relay HTTP ${res.status}, part ${part?.status ?? "missing"}`);
    const msg = decodeFeedMessage(part.body);
    const updates = msg.entity.flatMap((e) => (e.tripUpdate ? [e.tripUpdate] : []));
    const stopIds = updates.flatMap((u) => u.stopTimeUpdate.map((s) => s.stopId).filter((x): x is string => !!x));
    const share = (xs: string[], set: Set<string> | Map<string, unknown>) => `${xs.filter((x) => set.has(x)).length}/${xs.length}`;
    console.log(`  njt-rail: header age ${msg.header.timestamp ? Math.round((nowMs - msg.header.timestamp * 1000) / 60_000) : "?"} min · ${updates.length} trip updates · trip ids in static ${share(updates.map((u) => u.trip.tripId ?? ""), ids.trips)} · route ids in static ${share(updates.map((u) => u.trip.routeId ?? ""), ids.routes)} · stop ids in static ${share(stopIds, ids.stops)}`);
    for (const u of updates.slice(0, 4)) console.log(`    sample: trip ${u.trip.tripId} route ${u.trip.routeId} start ${u.trip.startDate} stops ${u.stopTimeUpdate.slice(0, 3).map((s) => `${s.stopId}=${ids.stops.get(s.stopId ?? "")?.name ?? "?"}`).join(", ")}`);
  } catch (e) {
    console.log(`  njt-rail: failed ${String(e)}`);
  }
}

/** Old (production) NJT rail stop id → its stop_code and name, and where that code lives now. */
async function compareWithProduction(ns: string, now: FeedIds["stops"]): Promise<void> {
  try {
    const manifest = (await (await fetch(`${PRODUCTION}/data/manifest.json`)).json()) as { generation: string; network: string };
    const res = await fetch(`${PRODUCTION}/data/${manifest.network}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // Pages may or may not decode the .gz for us.
    const text = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes).toString() : new TextDecoder().decode(bytes);
    const network = JSON.parse(text) as Network;
    const byCode = new Map<string, string[]>();
    for (const [id, s] of now) if (s.code) byCode.set(s.code, [...(byCode.get(s.code) ?? []), id]);
    console.log(`\n## production ${manifest.generation} ${ns} stops → current feed (old id | code | old name | now same id | ids with that code now)`);
    for (const s of network.stops.filter((x) => x.agency === ns)) {
      const raw = s.id.slice(ns.length + 1);
      const same = now.get(raw);
      console.log(`  ${raw} | ${s.code ?? ""} | ${s.name} | ${same ? `${same.code} ${same.name}` : "—"} | ${(s.code && byCode.get(s.code)?.join(",")) || "—"}`);
    }
  } catch (e) {
    console.log(`\n## production comparison failed: ${String(e)}`);
  }
}

async function realtimeFreshness(name: string, url: string): Promise<void> {
  try {
    const res = await fetch(url);
    const body = new Uint8Array(await res.arrayBuffer());
    const msg = decodeFeedMessage(body);
    const age = (ts?: number) => (ts ? `${Math.round((nowMs - ts * 1000) / 60_000)} min` : "none");
    const stamps = msg.entity.flatMap((e) => [e.tripUpdate?.timestamp, e.vehicle?.timestamp]).filter((t): t is number => !!t).sort((a, b) => a - b);
    const tripUpdates = msg.entity.filter((e) => e.tripUpdate).length;
    const futureStops = msg.entity.flatMap((e) => e.tripUpdate?.stopTimeUpdate ?? []).map((u) => u.departure?.time ?? u.arrival?.time).filter((t): t is number => !!t && t * 1000 > nowMs).length;
    console.log(`  ${name}: HTTP ${res.status} · ${body.length} bytes · header age ${age(msg.header.timestamp)} (${msg.header.timestamp ? new Date(msg.header.timestamp * 1000).toISOString() : "—"}) · ${msg.entity.length} entities, ${tripUpdates} trip updates · entity timestamps newest ${age(stamps.at(-1))}, oldest ${age(stamps[0])} · ${futureStops} predicted stop times in the future · last-modified ${res.headers.get("last-modified") ?? "—"}`);
  } catch (e) {
    console.log(`  ${name}: failed ${String(e)}`);
  }
}

let njtIds: FeedIds | undefined;
for (const feedId of feedIds.length ? feedIds : ["njt-rail-api"]) {
  const ids = await feedReport(feedId);
  if (feedId === "njt-rail-api") {
    njtIds = ids;
    await compareWithProduction("njt-rail", ids.stops);
  }
}
console.log(`\n## realtime freshness at ${new Date(nowMs).toISOString()}`);
if (njtIds) await njtRealtimeIds(njtIds);
await realtimeFreshness("lirr", `${MTA}lirr%2Fgtfs-lirr`);
await realtimeFreshness("subway-ace", `${MTA}nyct-v2%2Fgtfs-ace`);
