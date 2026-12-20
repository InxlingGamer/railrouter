/** Dev helper: show complexes and transfers for a complex id or name regex. Usage: tsx inspect-network.ts "<regex>" */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Network } from "@railrouter/core";
const root = resolve(import.meta.dirname, "../../../..");
const manifest = JSON.parse(await readFile(join(root, "data/build/manifest.json"), "utf8"));
const net = JSON.parse(gunzipSync(await readFile(join(root, "data/build", manifest.network))).toString()) as Network;
const re = new RegExp(process.argv[2] ?? "hoboken", "i");
for (const c of net.complexes.filter((c) => re.test(c.id) || re.test(c.name))) {
  console.log(`\n[${c.id}] ${c.name} — ${c.locality} · ${c.agencies.join("/")} · aliases: ${c.aliases.join(", ")}`);
  for (const s of c.stops) {
    const st = net.stops[s]!;
    console.log(`  stop ${st.id} "${st.name}"`);
    for (const t of net.transfers.filter((t) => t.from === s && t.to !== s))
      console.log(`     → ${net.stops[t.to]!.id.padEnd(16)} ${net.stops[t.to]!.name.padEnd(28)} walk ${t.walkSec}s required ${t.requiredSec}s (${t.rule}, ${t.kind}, ${t.source})`);
  }
}
