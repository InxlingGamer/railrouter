/** Dev helper: list stops whose name matches a regex across all feeds. Usage: tsx find-stops.ts "<regex>" */
import { join, resolve } from "node:path";
import { GtfsZip } from "../gtfs-zip.ts";
const root = resolve(import.meta.dirname, "../../../..");
const re = new RegExp(process.argv[2] ?? ".", "i");
for (const feed of ["njt-rail", "path", "lirr", "subway"]) {
  const z = await GtfsZip.open(join(root, "data/raw", `${feed}.zip`));
  for (const s of await z.readAll("stops.txt")) {
    if (re.test(s.stop_name ?? "")) console.log(`${feed.padEnd(8)} ${s.stop_id!.padEnd(8)} ${(s.stop_name ?? "").padEnd(44)} ${s.stop_lat},${s.stop_lon} lt=${s.location_type ?? ""} parent=${s.parent_station ?? ""}`);
  }
  z.close();
}
