/**
 * Probe the NJ TRANSIT APIs with the credentials in .env.local and report what they return.
 * Never prints credentials or tokens. Usage: tsx njt-probe.ts
 */
import { writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { NjtClient, readEnvFile } from "../njt-client.ts";
import { decodeFeedMessage } from "@railrouter/realtime";

const root = resolve(import.meta.dirname, "../../../..");
const env = { ...(await readEnvFile(join(root, ".env.local"))), ...process.env };
const njt = new NjtClient(env.NJT_USERNAME ?? "", env.NJT_PASSWORD ?? "", join(root, "data/raw/.njt-tokens.json"));
const outDir = join(root, "data/raw/njt-probe");
await mkdir(outDir, { recursive: true });
const shape = (v: unknown, depth = 0): string => {
  if (Array.isArray(v)) return `[${v.length}× ${v.length ? shape(v[0], depth + 1) : "?"}]`;
  if (v && typeof v === "object") return depth > 2 ? "{…}" : `{${Object.entries(v).map(([k, x]) => `${k}: ${shape(x, depth + 1)}`).join(", ")}}`;
  return typeof v === "string" ? JSON.stringify(v.slice(0, 40)) : String(v);
};
const step = async (name: string, fn: () => Promise<void>) => {
  try {
    await fn();
  } catch (e) {
    console.log(`✘ ${name}: ${(e as Error).message}`);
  }
};

await step("RailData getStationList", async () => {
  const list = await njt.json<unknown[]>("rail", "getStationList");
  await writeFile(join(outDir, "stations.json"), JSON.stringify(list, null, 1));
  console.log(`✔ RailData stations: ${list.length} · sample ${shape(list.slice(0, 2))}`);
});

await step("RailData getTrainSchedule (Hoboken)", async () => {
  const s = await njt.json<Record<string, unknown>>("rail", "getTrainSchedule", { station: "HB" });
  await writeFile(join(outDir, "schedule-HB.json"), JSON.stringify(s, null, 1));
  console.log(`✔ RailData schedule HB: ${shape(s).slice(0, 900)}`);
});

await step("RailData getTrainSchedule (Newark Penn)", async () => {
  const s = await njt.json<Record<string, unknown>>("rail", "getTrainSchedule", { station: "NP" });
  await writeFile(join(outDir, "schedule-NP.json"), JSON.stringify(s, null, 1));
  const items = (s.ITEMS ?? s.items ?? []) as Record<string, unknown>[];
  console.log(`✔ RailData schedule NP: ${items.length} departures · first: ${JSON.stringify(items[0] ?? {}).slice(0, 500)}`);
});

await step("GTFS-RT rail getTripUpdates", async () => {
  const r = await njt.call("railgtfs", "getTripUpdates");
  await writeFile(join(outDir, "rail-tripupdates.pb"), r.body);
  if (r.status !== 200) throw new Error(`HTTP ${r.status} ${new TextDecoder().decode(r.body).slice(0, 200)}`);
  const msg = decodeFeedMessage(r.body);
  const tu = msg.entity.filter((e) => e.tripUpdate);
  const first = tu[0]?.tripUpdate;
  console.log(`✔ Rail GTFS-RT: ${r.body.length} B · ${msg.entity.length} entities · ${tu.length} trip updates · header ts ${msg.header.timestamp ? new Date(msg.header.timestamp * 1000).toISOString() : "?"}`);
  console.log(`  first trip: ${JSON.stringify(first?.trip)} · ${first?.stopTimeUpdate.length} stops · e.g. ${JSON.stringify(first?.stopTimeUpdate[0])}`);
});

await step("BUSDV2 getLocations (HBLR)", async () => {
  const loc = await njt.json<unknown[]>("busdv", "getLocations", { mode: "HBLR" });
  await writeFile(join(outDir, "hblr-locations.json"), JSON.stringify(loc, null, 1));
  console.log(`✔ BUSDV2 HBLR locations: ${Array.isArray(loc) ? loc.length : "?"} · ${shape(Array.isArray(loc) ? loc.slice(0, 3) : loc).slice(0, 500)}`);
});

await step("GTFS-RT bus/light rail (G2) getTripUpdates", async () => {
  const r = await njt.call("busgtfs", "getTripUpdates");
  await writeFile(join(outDir, "bus-tripupdates.pb"), r.body);
  if (r.status !== 200) throw new Error(`HTTP ${r.status} ${new TextDecoder().decode(r.body).slice(0, 200)}`);
  const msg = decodeFeedMessage(r.body);
  const routes = new Map<string, number>();
  for (const e of msg.entity) if (e.tripUpdate) routes.set(e.tripUpdate.trip.routeId ?? "?", (routes.get(e.tripUpdate.trip.routeId ?? "?") ?? 0) + 1);
  console.log(`✔ Bus/LR GTFS-RT G2: ${r.body.length} B · ${msg.entity.length} entities · routes sample ${[...routes].slice(0, 12).map(([k, v]) => `${k}:${v}`).join(" ")}`);
});
