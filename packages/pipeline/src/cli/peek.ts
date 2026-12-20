/** Dev helper: print rows of a GTFS file. Usage: tsx peek.ts <feed> <file> [limit] [filterRegex] */
import { join, resolve } from "node:path";
import { GtfsZip } from "../gtfs-zip.ts";
const [feed, file, limitArg, filter] = process.argv.slice(2);
const z = await GtfsZip.open(join(resolve(import.meta.dirname, "../../../.."), "data/raw", `${feed}.zip`));
const re = filter ? new RegExp(filter, "i") : undefined;
let n = 0;
const limit = Number(limitArg ?? 20);
for await (const r of z.rows(file!)) {
  const line = JSON.stringify(r);
  if (re && !re.test(line)) continue;
  console.log(line);
  if (++n >= limit) break;
}
z.close();
