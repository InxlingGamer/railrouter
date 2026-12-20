/** Fetch NJT rail GTFS-RT now and measure matching against the current build. */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { addDays, decodeTimetable, localDateOf, type Network } from "@railrouter/core";
import { decodeFeedMessage, matchNjtRail } from "@railrouter/realtime";
import { NjtClient, readEnvFile } from "../njt-client.ts";
const root = resolve(import.meta.dirname, "../../../..");
const env = { ...(await readEnvFile(join(root, ".env.local"))), ...process.env };
const njt = new NjtClient(env.NJT_USERNAME ?? "", env.NJT_PASSWORD ?? "", join(root, "data/raw/.njt-tokens.json"));
const m = JSON.parse(await readFile(join(root, "data/build/manifest.json"), "utf8"));
const net = JSON.parse(gunzipSync(await readFile(join(root, "data/build", m.network))).toString()) as Network;
const today = localDateOf(Date.now());
const tts = [];
for (const d of [addDays(today, -1), today]) if (m.days[d]?.["njt-rail"]) tts.push(decodeTimetable(gunzipSync(await readFile(join(root, "data/build", m.days[d]["njt-rail"].file)))));
const r = await njt.call("railgtfs", "getTripUpdates");
const msg = decodeFeedMessage(r.body);
const res = matchNjtRail(msg, tts, net);
const reasons = new Map<string, number>();
for (const u of res.unmatched) reasons.set(u.reason, (reasons.get(u.reason) ?? 0) + 1);
console.log(`NJT rail RT @ ${new Date((msg.header.timestamp ?? 0) * 1000).toLocaleString("en-US", { timeZone: "America/New_York" })}: ${msg.entity.filter((e) => e.tripUpdate).length} updates · matched ${res.matched.length} · ambiguous ${res.ambiguous.length} · unmatched ${res.unmatched.length} ${JSON.stringify(Object.fromEntries(reasons))}`);
const u = res.matched[0];
if (u) console.log(`e.g. ${u.tripId} train ${u.trainNumber} ${u.status} · ${u.stops.length} stops · first ${JSON.stringify(u.stops[0])}`);
for (const x of res.unmatched.filter((u) => u.reason === "no static trip instance").slice(0, 6)) {
  const e = msg.entity.find((en) => en.id === x.entityId)!;
  const d = e.tripUpdate!.trip;
  const inTt = tts.map((tt) => `${tt.date}:${tt.trips.some((t) => t.id === `njt-rail:${d.tripId}`)}`).join(" ");
  console.log(`  ${d.tripId} start ${d.startDate} ${d.startTime} rel ${d.scheduleRelationship} · present in build days → ${inTt}`);
}
