/** Download NJT's developer-API static GTFS (rail) into data/raw/njt-rail-api.zip. */
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { NjtClient, readEnvFile } from "../njt-client.ts";
const root = resolve(import.meta.dirname, "../../../..");
const env = { ...(await readEnvFile(join(root, ".env.local"))), ...process.env };
const njt = new NjtClient(env.NJT_USERNAME ?? "", env.NJT_PASSWORD ?? "", join(root, "data/raw/.njt-tokens.json"));
const r = await njt.call("railgtfs", "getGTFS");
const isZip = r.body.length > 4 && r.body[0] === 0x50 && r.body[1] === 0x4b;
console.log(`getGTFS: HTTP ${r.status} · ${r.type} · ${(r.body.length / 1e6).toFixed(2)} MB · zip: ${isZip}`);
if (isZip) await writeFile(join(root, "data/raw/njt-rail-api.zip"), r.body);
else console.log(new TextDecoder().decode(r.body.slice(0, 300)));
