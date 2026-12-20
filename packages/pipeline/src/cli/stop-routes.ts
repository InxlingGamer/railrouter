/** Dev helper: which routes serve the given namespaced stops on a date. Usage: tsx stop-routes.ts <date> <stopId...> */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { decodeTimetable, type Network } from "@railrouter/core";
const root = resolve(import.meta.dirname, "../../../..");
const [date, ...ids] = process.argv.slice(2);
const m = JSON.parse(await readFile(join(root, "data/build/manifest.json"), "utf8"));
const net = JSON.parse(gunzipSync(await readFile(join(root, "data/build", m.network))).toString()) as Network;
for (const id of ids) {
  const idx = net.stops.findIndex((s) => s.id === id);
  const routes = new Set<string>();
  for (const e of Object.values(m.days[date!] as Record<string, { file: string }>)) {
    const tt = decodeTimetable(gunzipSync(await readFile(join(root, "data/build", e.file))));
    for (const p of tt.patterns) if ([...p.stops].includes(idx)) routes.add(net.routes[p.route]!.shortName);
  }
  console.log(id, net.stops[idx]?.name, "→", [...routes].join(", "));
}
