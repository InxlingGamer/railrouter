/**
 * NJT fare coverage after the tariff (ADR-013): which ordered station pairs have a price, and why
 * the rest don't. Reads the fare configs and a compiled network; writes the gap report.
 *
 *   corepack pnpm exec tsx tools/njt-fares/src/tariff-gaps.ts [network.json.gz] [YYYY-MM]
 *
 * Without a network path it uses data/build (run `corepack pnpm data:build` first).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Network } from "../../../packages/core/src/index.ts";
import { compileFares, readFareConfigs } from "../../../packages/pipeline/src/compile/fares.ts";
import type { NjtTariff } from "../../../packages/fares/src/types.ts";
import { tariffZonePair } from "../../../packages/fares/src/schema.ts";

const root = resolve(import.meta.dirname, "../../..");
const [networkArg, monthArg] = process.argv.slice(2);
const networkPath = networkArg ?? join(root, "data/build", JSON.parse(readFileSync(join(root, "data/build/manifest.json"), "utf8")).network);
const month = monthArg ?? new Date().toISOString().slice(0, 7);
const network = JSON.parse(gunzipSync(readFileSync(networkPath)).toString()) as Network;
const { tables } = compileFares(network, await readFareConfigs(join(root, "config/fares")), []);
const n = tables.njtRail!;
const t = n.tariff as NjtTariff;

const stops = network.stops.filter((s) => s.agency === "njt-rail").sort((a, b) => a.name.localeCompare(b.name));
const name = new Map(stops.map((s) => [s.id, s.name]));
const code = new Map<string, string>(stops.map((s) => [s.id, String(s.code ?? "")]));
const ACRL = new Set(["AC", "AB", "EH", "HN", "AO", "LW", "CY", "PN", "PH"]);
const NEW_YORK_STATE = new Set(["PO", "OS", "MD", "CB", "CW", "RM", "TC", "XG", "SV", "NN", "PQ"]);

type Kind = "printed" | "zone" | "collected" | "route-only" | "unknown";
function kindOf(from: string, to: string): Kind {
  const [a, b] = from < to ? [from, to] : [to, from];
  const options = t.pairs[a]?.[b] ?? [];
  if (options.some((o) => !o.route)) return "printed";
  const za = t.zones[from], zb = t.zones[to];
  if (za !== undefined && zb !== undefined && t.zoneFares[tariffZonePair(za, zb)] !== undefined) return "zone";
  const collected = n.fares[from]?.[to];
  if (collected !== undefined && !n.conditions?.[from]?.[to]) return "collected";
  return options.length || collected !== undefined ? "route-only" : "unknown";
}
function reasonOf(from: string, to: string): string {
  const [ca, cb] = [code.get(from)!, code.get(to)!];
  if (ACRL.has(ca) !== ACRL.has(cb)) return "NJT prints no through fare between the Atlantic City Rail Line and its other lines.";
  if (ca === "NA" || cb === "NA") return "The tariff has no Newark Airport fares (they include the AirTrain access fee); only the hub fare sheets' airport fares are known.";
  if (NEW_YORK_STATE.has(ca) || NEW_YORK_STATE.has(cb)) return "The NJT–MTA tables list fares only between the stations they name.";
  if (ca === "PR" || cb === "PR") return "Princeton's row in the zone table lists only Northeast Corridor zones.";
  if (ca === "HB" || cb === "HB" || ca === "NY" || cb === "NY") return "This terminal pair is not in the tariff.";
  return "Not in the tariff.";
}

const counts: Record<Kind, number> = { printed: 0, zone: 0, collected: 0, "route-only": 0, unknown: 0 };
const missing: [string, string, string, string][] = [];
const byReason = new Map<string, Map<string, string[]>>();
for (const a of stops) for (const b of stops) {
  if (a.id === b.id) continue;
  const kind = kindOf(a.id, b.id);
  counts[kind]++;
  if (kind !== "unknown") continue;
  missing.push([a.id, b.id, a.name, b.name]);
  const reason = reasonOf(a.id, b.id);
  const group = byReason.get(reason) ?? new Map<string, string[]>();
  byReason.set(reason, group);
  group.set(a.name, [...(group.get(a.name) ?? []), b.name]);
}
const total = stops.length * (stops.length - 1);
const known = total - counts.unknown;
missing.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0));

const fmt = (x: number) => x.toLocaleString("en-US");
const namesWhere = (test: (c: string) => boolean) => new Set(stops.filter((s) => test(code.get(s.id)!)).map((s) => s.name));
const GROUPS: [string, Set<string>][] = [
  ["the 9 Atlantic City Rail Line stations", namesWhere((c) => ACRL.has(c))],
  ["every station off the Atlantic City Rail Line", namesWhere((c) => !ACRL.has(c))],
  ["the 11 New York State stations beyond Suffern and Montvale", namesWhere((c) => NEW_YORK_STATE.has(c))],
];
/** A destination list, with whole groups named instead of spelled out. */
function describe(from: string, tos: string[]): string {
  let rest = new Set<string>(tos);
  const parts: string[] = [];
  for (const [label, group] of GROUPS) {
    const members = [...group].filter((x) => x !== from);
    if (members.length && members.every((x) => rest.has(x))) { parts.push(label); rest = new Set<string>([...rest].filter((x) => !group.has(x))); }
  }
  return [...parts, ...rest].join(", ");
}
const md = [
  `# NJ TRANSIT rail fares that remain unknown — ${month}`,
  "",
  `Since December 2026 RailRouter prices NJ TRANSIT rail from **NJT's own rail tariff** (effective 2026-07-01, released through a public-records request; see ADR-013). For **${stops.length} stations** there are **${fmt(total)} ordered station pairs**. **${fmt(known)}** have a price; **${fmt(counts.unknown)}** remain unknown. A → B and B → A count separately. The full list is in [the JSON file](njt-fares-gaps-${month}.json).`,
  "",
  "| How the pair is priced | Ordered pairs |",
  "|---|---:|",
  `| Printed in the tariff for the pair (terminal tables, exceptions, Atlantic City line, NJT–MTA tables) | ${fmt(counts.printed)} |`,
  `| Tariff zone table (Table 4), from both stations' zones | ${fmt(counts.zone)} |`,
  `| Collected fare where the tariff has none (e.g. Newark Airport) | ${fmt(counts.collected)} |`,
  `| Only for a particular route (e.g. via the Waterfront Connection or a Secaucus change) | ${fmt(counts["route-only"])} |`,
  `| **Unknown** | **${fmt(counts.unknown)}** |`,
  "",
  "Every collected fare (hub fare sheets, rider guides, NJT trip-planner quotes for direct trains) was checked against the tariff when the data was built: all of them agree to the cent. Unknown pairs show \"Fare not listed\"; nothing is guessed.",
  "",
  "## Unknown pairs by reason",
  "",
  ...[...byReason].sort((x, y) => [...y[1].values()].flat().length - [...x[1].values()].flat().length).flatMap(([reason, group]) => [
    `### ${reason}`,
    "",
    `${fmt([...group.values()].flat().length)} ordered pair${[...group.values()].flat().length === 1 ? "" : "s"}.`,
    "",
    ...[...group].map(([from, tos]) => `- **${from}** → ${tos.length === stops.length - 1 ? "every other station" : describe(from, tos)}`),
    "",
  ]),
].join("\n");
writeFileSync(join(root, `docs/reports/njt-fares-gaps-${month}.md`), md);
writeFileSync(join(root, `docs/reports/njt-fares-gaps-${month}.json`), JSON.stringify(missing) + "\n");
console.log(`NJT fares: ${known}/${total} ordered pairs priced (${JSON.stringify(counts)}); wrote docs/reports/njt-fares-gaps-${month}.{md,json}`);
