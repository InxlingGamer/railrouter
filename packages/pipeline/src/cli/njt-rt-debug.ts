import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { decodeFeedMessage } from "@railrouter/realtime";
import { NjtClient, readEnvFile } from "../njt-client.ts";
import { GtfsZip } from "../gtfs-zip.ts";
const root = resolve(import.meta.dirname, "../../../..");
const env = { ...(await readEnvFile(join(root, ".env.local"))), ...process.env };
const njt = new NjtClient(env.NJT_USERNAME ?? "", env.NJT_PASSWORD ?? "", join(root, "data/raw/.njt-tokens.json"));
const msg = decodeFeedMessage((await njt.call("railgtfs", "getTripUpdates")).body);
const z = await GtfsZip.open(join(root, "data/raw/njt-rail-api.zip"));
const trips = new Map((await z.readAll("trips.txt")).map((t) => [t.trip_id!, t]));
z.close();
for (const e of msg.entity.filter((x) => x.tripUpdate).slice(0, 56)) {
  const d = e.tripUpdate!.trip;
  const st = trips.get(d.tripId ?? "");
  const s0 = e.tripUpdate!.stopTimeUpdate[0];
  console.log(`${(d.tripId || "<none>").padEnd(9)} rel ${d.scheduleRelationship ?? 0} route ${d.routeId} dir ${d.directionId} ${d.startDate} ${d.startTime} · static: ${st ? `svc ${st.service_id} #${st.trip_short_name}` : "—"} · vehicle ${e.tripUpdate!.vehicle?.label ?? e.tripUpdate!.vehicle?.id ?? "-"} · first stop ${s0?.stopId} rel ${s0?.scheduleRelationship ?? 0}`);
}
