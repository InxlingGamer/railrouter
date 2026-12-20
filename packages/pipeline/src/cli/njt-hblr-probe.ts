/** Probe HBLR live sources: BUSDV2 departure board at 9th St, and the bus/LR GTFS-RT G2 trip ids. */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { NjtClient, readEnvFile } from "../njt-client.ts";
import { decodeFeedMessage } from "@railrouter/realtime";
const root = resolve(import.meta.dirname, "../../../..");
const env = { ...(await readEnvFile(join(root, ".env.local"))), ...process.env };
const njt = new NjtClient(env.NJT_USERNAME ?? "", env.NJT_PASSWORD ?? "", join(root, "data/raw/.njt-tokens.json"));
const locs = JSON.parse(await readFile(join(root, "data/raw/njt-probe/hblr-locations.json"), "utf8")) as { bus_terminal_code: string; bus_terminal_name: string }[];
const ninth = locs.find((l) => /9TH/.test(l.bus_terminal_name));
console.log("9th St location:", ninth);
for (const fields of [{ stop: ninth!.bus_terminal_code, direction: "", route: "", IP: "" }]) {
  const r = await njt.call("busdv", "getBusDV", fields);
  const text = new TextDecoder().decode(r.body);
  console.log(`getBusDV ${JSON.stringify(fields)} → HTTP ${r.status}: ${text.slice(0, 1200)}`);
}
const g2 = decodeFeedMessage(new Uint8Array(await readFile(join(root, "data/raw/njt-probe/bus-tripupdates.pb"))));
const sample = g2.entity.filter((e) => e.tripUpdate).slice(0, 3).map((e) => JSON.stringify({ trip: e.tripUpdate!.trip, first: e.tripUpdate!.stopTimeUpdate[0] }));
console.log("G2 sample:", sample.join("\n"));
