/**
 * Measure how NJT rail GTFS-RT trip updates line up with the static rail_data.zip trips.
 * Uses the probe's saved feed (data/raw/njt-probe/rail-tripupdates.pb). Read-only.
 */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { decodeFeedMessage } from "@railrouter/realtime";
import { GtfsZip } from "../gtfs-zip.ts";
import { activeServices } from "../service-calendar.ts";

const root = resolve(import.meta.dirname, "../../../..");
const msg = decodeFeedMessage(new Uint8Array(await readFile(join(root, "data/raw/njt-probe/rail-tripupdates.pb"))));
const zip = await GtfsZip.open(join(root, "data/raw/njt-rail.zip"));
const trips = await zip.readAll("trips.txt");
const calDates = await zip.readAll("calendar_dates.txt");
const byId = new Map(trips.map((t) => [t.trip_id!, t]));
const firstDep = new Map<string, string>();
const firstStop = new Map<string, string>();
for await (const st of zip.rows("stop_times.txt")) {
  if (st.stop_sequence === "1") {
    firstDep.set(st.trip_id!, (st.departure_time ?? "").padStart(8, "0"));
    firstStop.set(st.trip_id!, st.stop_id!);
  }
}
zip.close();

let direct = 0;
let byTime = 0;
let ambiguous = 0;
const samples: string[] = [];
for (const e of msg.entity) {
  const d = e.tripUpdate?.trip;
  if (!d) continue;
  if (byId.has(d.tripId ?? "")) {
    direct++;
    continue;
  }
  const date = d.startDate ?? "";
  const services = activeServices(date, [], calDates);
  const firstUpd = e.tripUpdate!.stopTimeUpdate[0];
  const cands = trips.filter(
    (t) => t.route_id === d.routeId && services.has(t.service_id!) && firstDep.get(t.trip_id!) === (d.startTime ?? "").padStart(8, "0") && (d.directionId === undefined || t.direction_id === String(d.directionId)),
  );
  const narrowed = cands.length > 1 && firstUpd?.stopId ? cands.filter((t) => firstStop.get(t.trip_id!) === firstUpd.stopId) : cands;
  if (narrowed.length === 1) byTime++;
  else if (narrowed.length > 1) ambiguous++;
  if (samples.length < 5) samples.push(`rt ${d.tripId} route ${d.routeId} start ${d.startDate} ${d.startTime} dir ${d.directionId} → ${narrowed.map((t) => `${t.trip_id}#${t.block_id}`).join(",") || "none"}`);
}
const total = msg.entity.filter((e) => e.tripUpdate).length;
console.log(`NJT rail RT: ${total} trip updates · direct trip_id match ${direct} · route+start-time match ${byTime} · ambiguous ${ambiguous} · unmatched ${total - direct - byTime - ambiguous}`);
console.log(samples.join("\n"));
