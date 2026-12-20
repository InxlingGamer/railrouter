import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Network } from "@railrouter/core";
import type { FareTables, NjtRoute, NjtTariff, NjtTariffOption } from "../../../fares/src/types.ts";
import { boolean, date, id, loadFareTables, money, njtFares, object, source, stationCodes, string, strings, tariffZone, tariffZonePair, zoneFares, zones } from "../../../fares/src/schema.ts";
import type { FeedData } from "../load-feed.ts";

export interface FareConfigs { flat: unknown; lirr: unknown; njtRail?: unknown; njtTariff?: unknown }

/** Only ENOENT makes NJT optional; corrupt/unreadable supplied data must fail the build. */
export async function readFareConfigs(directory: string): Promise<FareConfigs> {
  const read = async (file: string): Promise<unknown> => JSON.parse(await readFile(join(directory, file), "utf8"));
  const [flat, lirr] = await Promise.all([read("flat.json"), read("lirr.json")]);
  const optional = async (file: string): Promise<unknown> => {
    try { return await read(file); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; return undefined; }
  };
  const [njtRail, njtTariff] = await Promise.all([optional("njt-rail.json"), optional("njt-tariff.json")]);
  return { flat, lirr, ...(njtRail === undefined ? {} : { njtRail }), ...(njtTariff === undefined ? {} : { njtTariff }) };
}

/** GTFS event seconds are never wrapped modulo 24h. Weekdays/holidays are applied at runtime. */
export function computePeakTrips(feeds: readonly FeedData[], terminals: readonly string[]): string[] {
  const terminalSet = new Set(terminals);
  const ids = new Set<string>();
  for (const feed of feeds) {
    for (const trip of feed.trips) {
      for (let i = 0; i < trip.stops.length; i++) {
        if (!terminalSet.has(`lirr:${feed.stopIds[trip.stops[i]!]}`)) continue;
        // First-row arrival is a GTFS placeholder for an outbound train; last-row departure
        // is likewise not an outbound train. Hunterspoint can be an intermediate terminal.
        const arrivesAM = i > 0 && trip.arr[i]! >= 6 * 3600 && trip.arr[i]! < 10 * 3600;
        const departsPM = i < trip.stops.length - 1 && trip.dep[i]! >= 16 * 3600 && trip.dep[i]! < 20 * 3600;
        if (arrivesAM || departsPM) { ids.add(`lirr:${trip.tripId}`); break; }
      }
    }
  }
  return [...ids].sort();
}

/**
 * The route an NJT fare condition (as worded in config/fares/njt-rail.json) restricts the fare to;
 * null when the text only explains the price, undefined when the wording is not recognised.
 */
export function njtRouteOf(text: string): NjtRoute | null | undefined {
  if (/^Quoted for a direct single-train journey\b/.test(text) || /^Airport fare includes\b/.test(text)) return null;
  if (/^Travel via the Waterfront Connection\b/.test(text)) return "waterfront";
  if (/^Travel to (New York Penn|Hoboken) via Secaucus\b/.test(text)) return "secaucus";
  if (/^Primary \$\d+\.\d\d fare requires a direct train\b/.test(text)) return "direct";
  return undefined;
}

/**
 * The NJT database cites several documents (hub PDFs, rider guides, the trip planner): keep each as a
 * named source, with NJT's fare page (which links the PDFs) as the primary one.
 */
function njtSourceOf(n: Record<string, unknown>): Record<string, unknown> {
  if (typeof n.source === "string") return n;
  const urls = strings(n.source, "NJT source");
  const label = (u: string) => u.includes("/api/graphql/") ? "trip planner (direct trains)" : decodeURIComponent(u.split("/").pop()!).replace(/.pdf$/, "");
  return { effectiveFrom: n.effectiveFrom, retrievedAt: n.retrievedAt, source: "https://www.njtransit.com/adjustedfares", sources: Object.fromEntries(urls.map((u) => [label(u), u])) };
}

const ROUTE_NAMES: readonly NjtRoute[] = ["waterfront", "secaucus", "direct"];

/**
 * NJT's rail tariff (config/fares/njt-tariff.json, ADR-013) → compiled cents keyed by current stop
 * ids. Stations are named `njt-rail@<RailData code>`, which survives NJT's renumbering. Pair options
 * keep the config's precedence: every pairFares row, then the hub tables in order. A route-free
 * option ends a pair's list, since nothing after it can apply.
 */
export function compileNjtTariff(network: Pick<Network, "stops">, config: unknown, warn: (message: string) => void): { tariff: NjtTariff; stations: Record<string, string> } {
  const t = object(config, "NJT tariff config");
  if (t.agency !== "njt-rail" || t.currency !== "USD") throw new Error("NJT tariff config must have agency njt-rail and currency USD");
  const byCode = new Map<string, string[]>();
  for (const s of network.stops) if (s.agency === "njt-rail" && s.code) byCode.set(s.code, [...(byCode.get(s.code) ?? []), s.id]);
  // Route rules recognise Newark Penn and Secaucus by code, so every station keeps its code.
  const stations = Object.fromEntries([...byCode].filter(([, ids]) => ids.length === 1).map(([code, ids]) => [ids[0]!, code]));
  const stop = (ref: unknown, label: string): string | undefined => {
    const r = typeof ref === "string" ? ref : "";
    const m = /^njt-rail@([A-Z0-9]+)$/.exec(r);
    if (!m) throw new Error(`${label}: expected njt-rail@<station code>, got ${String(ref)}`);
    const ids = byCode.get(m[1]!);
    if (ids?.length !== 1) { warn(`fares: NJT tariff station ${r} ${ids ? "is ambiguous" : "is not in the network"}`); return undefined; }
    return ids[0]!;
  };
  const dollars = (value: unknown, label: string) => money(value, label, true);
  const zonesOut: Record<string, string> = {};
  for (const [zone, refs] of Object.entries(object(t.zones, "tariff zones"))) {
    tariffZone(zone, "tariff zone");
    for (const ref of strings(refs, `zone ${zone}`)) {
      const s = stop(ref, `zone ${zone}`);
      if (!s) continue;
      if (zonesOut[s] !== undefined) throw new Error(`NJT tariff: ${ref} is in zones ${zonesOut[s]} and ${zone}`);
      zonesOut[s] = zone;
    }
  }
  const intermediate = object(t.intermediate, "tariff intermediate");
  const zoneFares: Record<string, number> = {};
  for (const [row, cols] of Object.entries(object(intermediate.fares, "tariff intermediate fares"))) {
    for (const [col, value] of Object.entries(object(cols, `Table 4 row ${row}`))) {
      const key = tariffZonePair(tariffZone(row, "Table 4 row"), tariffZone(col, "Table 4 column"));
      const cents = dollars(value, `Table 4 ${row}/${col}`);
      if (zoneFares[key] !== undefined && zoneFares[key] !== cents) throw new Error(`NJT tariff: conflicting Table 4 cells for ${key}`);
      zoneFares[key] = cents;
    }
  }
  const pairs: Record<string, Record<string, NjtTariffOption[]>> = {};
  const add = (x: string, y: string, cents: number, route?: NjtRoute) => {
    if (x === y) return;
    const [a, b] = x < y ? [x, y] : [y, x];
    const options = ((pairs[a] ??= {})[b] ??= []);
    if (options.some((o) => !o.route)) return; // a route-free price already answers every route
    if (options.some((o) => o.route === route)) return; // an earlier row has precedence
    options.push(route ? { cents, route } : { cents });
  };
  for (const [i, table] of (Array.isArray(t.pairFares) ? t.pairFares : []).entries()) {
    const rows = object(table, `pairFares[${i}]`).fares;
    if (!Array.isArray(rows)) throw new Error(`pairFares[${i}].fares: expected array`);
    for (const [j, row] of rows.entries()) {
      if (!Array.isArray(row) || row.length < 3 || row.length > 4) throw new Error(`pairFares[${i}].fares[${j}]: expected [from, to, dollars, route?]`);
      const route = row[3] === undefined ? undefined : row[3] as NjtRoute;
      if (route !== undefined && !ROUTE_NAMES.includes(route)) throw new Error(`pairFares[${i}].fares[${j}]: unknown route ${String(row[3])}`);
      const cents = dollars(row[2], `pairFares[${i}].fares[${j}]`);
      const a = stop(row[0], `pairFares[${i}]`), b = stop(row[1], `pairFares[${i}]`);
      if (a && b) add(a, b, cents, route);
    }
  }
  if (!Array.isArray(t.hubTables)) throw new Error("NJT tariff hubTables: expected array");
  for (const [i, value] of t.hubTables.entries()) {
    const h = object(value, `hubTables[${i}]`);
    const hub = stop(h.hub, `hubTables[${i}].hub`);
    const waterfront = h.waterfrontHub === undefined ? undefined : stop(h.waterfrontHub, `hubTables[${i}].waterfrontHub`);
    const byZone = Object.fromEntries(Object.entries(object(h.fares, `hubTables[${i}].fares`)).map(([z, v]) => [tariffZone(z, "hub zone"), dollars(v, `hubTables[${i}] zone ${z}`)]));
    const members = h.stations === "zoned" ? Object.keys(zonesOut) : strings(h.stations, `hubTables[${i}].stations`).flatMap((ref) => stop(ref, `hubTables[${i}].stations`) ?? []);
    for (const s of members) {
      const zone = zonesOut[s];
      if (zone === undefined) throw new Error(`NJT tariff hub table ${i}: ${stations[s] ?? s} has no zone`);
      const cents = byZone[zone];
      if (cents === undefined) continue; // e.g. Princeton: priced by an exception row
      if (hub) add(s, hub, cents);
      if (waterfront) add(s, waterfront, cents, "waterfront");
    }
  }
  const s = source(t, "NJT tariff");
  return { tariff: { effectiveFrom: s.effectiveFrom, source: s.source, zones: zonesOut, zoneFares, pairs }, stations };
}

/** The tariff's price for a pair taken on `route` (undefined: no route-limited price fits). */
export function tariffQuote(t: NjtTariff, from: string, to: string, route?: NjtRoute): number | undefined {
  const [a, b] = from < to ? [from, to] : [to, from];
  for (const option of t.pairs[a]?.[b] ?? []) if (!option.route || option.route === route) return option.cents;
  const za = t.zones[from], zb = t.zones[to];
  return za === undefined || zb === undefined ? undefined : t.zoneFares[tariffZonePair(za, zb)];
}

/** The tariff's named source documents (HTTPS links), shown with the NJT fare sources. */
function sourcesOf(config: unknown): Record<string, string> {
  const sources = object(config, "NJT tariff config").sources;
  return sources === undefined ? {} : Object.fromEntries(Object.entries(object(sources, "NJT tariff sources")).map(([name, url]) => {
    const u = string(url, name);
    if (!/^https:\/\//.test(u)) throw new Error(`NJT tariff source ${name}: expected HTTPS URL`);
    return [name, u];
  }));
}

/** Canonical JSON without timestamps or dependence on insertion/input feed order. */
export function serializeFareTables(tables: FareTables): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, v]) => [key, canonical(v)]));
    return value;
  };
  return JSON.stringify(canonical(tables));
}

/** Validate source dollars, drop only unknown network ids, and produce portable integer cents. */
export function compileFares(network: Pick<Network, "stops">, configs: FareConfigs, lirrFeeds: readonly FeedData[]): { tables: FareTables; warnings: string[] } {
  const warnings = new Set<string>();
  const known = new Map(network.stops.map(s => [s.id, s.agency]));
  const keep = (stop: string, agency: "lirr" | "njt-rail"): boolean => {
    id(stop, agency);
    if (known.get(stop) === agency) return true;
    warnings.add(`fares: dropped unknown ${agency} stop ${stop}`);
    return false;
  };
  const tables: FareTables = { version: 1, currency: "USD", flat: {} };
  const flat = object(configs.flat, "flat config");
  if (flat.currency !== "USD") throw new Error("Flat fare currency must be USD");
  for (const [agency, value] of Object.entries(object(flat.agencies, "flat agencies"))) {
    if (agency !== "path" && agency !== "subway") throw new Error(`Unsupported flat fare agency: ${agency}`);
    const entry = object(value, agency);
    tables.flat[agency] = { ...source(entry, agency), single: money(entry.single, `${agency}.single`, true),
      ...(entry.effectiveDateSource === undefined ? {} : { sources: { effectiveDate: entry.effectiveDateSource as string } }) };
  }
  const l = object(configs.lirr, "LIRR config");
  const zoneEntries = Object.entries(zones(l.zones)).filter(([s]) => keep(s, "lirr"));
  const terminals = strings(l.terminals, "LIRR terminals").filter(s => keep(s, "lirr")).sort();
  const mapped = new Set(zoneEntries.map(([s]) => s));
  const declaredGaps = strings(l.gaps ?? [], "LIRR gaps").filter(s => keep(s, "lirr"));
  if (declaredGaps.some(s => mapped.has(s))) throw new Error("LIRR gap already has a zone");
  const gaps = network.stops.filter(s => s.agency === "lirr" && !mapped.has(s.id)).map(s => s.id).sort();
  for (const gap of gaps) warnings.add(`fares: LIRR stop has no zone ${gap}${declaredGaps.includes(gap) ? " (declared gap)" : " (unlisted gap)"}`);
  const sources = Object.fromEntries(["policySource", "terminalSource"].filter(key => l[key] !== undefined).map(key => [key, l[key]]));
  tables.lirr = {
    ...source(l, "lirr"), terminals, zones: Object.fromEntries(zoneEntries), fares: zoneFares(l.fares, true),
    peakTrips: computePeakTrips(lirrFeeds, terminals),
    offPeakHolidays: [...new Set(strings(l.offPeakHolidays, "holidays").map(s => date(s, "holiday")))].sort(), gaps,
    ...(Object.keys(sources).length ? { sources: sources as Record<string, string> } : {}),
  };
  if (configs.njtRail === undefined) warnings.add("fares: NJT config absent; NJT estimates will be partial");
  else {
    const n = object(configs.njtRail, "NJT config");
    if (n.agency !== "njt-rail" || n.currency !== "USD") throw new Error("NJT config must have agency njt-rail and currency USD");
    // The fare data was collected under NJT's earlier stop ids; it also records each station's
    // RailData code, which survives renumbering (2026-11-03). Re-key every id through that code.
    const configCodes = stationCodes(n.stations);
    const byCode = new Map<string, string[]>();
    for (const s of network.stops) if (s.agency === "njt-rail" && s.code) byCode.set(s.code, [...(byCode.get(s.code) ?? []), s.id]);
    // Never fall back to the old number: NJT reused them for other stations.
    const current = (stop: string): string | undefined => {
      const code = configCodes[stop];
      const ids = code === undefined ? undefined : byCode.get(code);
      if (ids?.length === 1) return ids[0]!;
      warnings.add(`fares: dropped NJT ${stop}${code ? ` (code ${code} ${ids ? "is ambiguous" : "is not in the network"})` : " (no station code)"}`);
      return undefined;
    };
    const rekey = <V>(row: Record<string, V>): Record<string, V> => Object.fromEntries(Object.entries(row).flatMap(([k, v]) => { const c = current(k); return c ? [[c, v]] : []; }));
    const stations = Object.fromEntries(Object.entries(rekey(configCodes)).filter(([s]) => keep(s, "njt-rail")));
    // Re-key destinations even in a dropped origin's row, so every unknown reference is reported.
    const rows = Object.fromEntries(Object.entries(njtFares(n.fares, true)).flatMap(([from, row]) => { const c = current(from), r = rekey(row); return c ? [[c, r]] : []; }));
    // Inspect destinations even in an unknown origin's row, to report every unknown reference.
    const fares = Object.fromEntries(Object.entries(rows).flatMap(([from, row]) => {
      const validFrom = keep(from, "njt-rail");
      const validRow = Object.fromEntries(Object.entries(row).filter(([to]) => keep(to, "njt-rail")));
      return validFrom ? [[from, validRow]] : [];
    }));
    const conditions: Record<string, Record<string, NjtRoute>> = {};
    for (const [configFrom, row] of Object.entries(n.fareConditions === undefined ? {} : object(n.fareConditions, "NJT fareConditions"))) {
      const from = current(configFrom);
      if (!from) continue;
      for (const [configTo, text] of Object.entries(object(row, configFrom))) {
        const to = current(configTo);
        if (!to) continue;
        if (fares[from]?.[to] === undefined) continue;
        const route = njtRouteOf(String(text));
        if (route === null) continue; // a note about the price, not a route restriction
        if (route === undefined) {
          // Unrecognised wording: fail closed rather than quote a fare for the wrong route.
          delete fares[from]![to];
          warnings.add(`fares: dropped NJT ${from}->${to}, unrecognised condition "${String(text).slice(0, 60)}"`);
          continue;
        }
        (conditions[from] ??= {})[to] = route;
      }
    }
    tables.njtRail = { ...source(njtSourceOf(n), "njt-rail"), symmetric: n.symmetric === undefined ? false : boolean(n.symmetric, "NJT symmetric"), stations, fares,
      ...(Object.keys(conditions).length ? { conditions } : {}) };
  }
  if (configs.njtTariff !== undefined) {
    const { tariff, stations } = compileNjtTariff(network, configs.njtTariff, (m) => warnings.add(m));
    const n = tables.njtRail ??= { effectiveFrom: tariff.effectiveFrom, source: tariff.source, symmetric: false, stations: {}, fares: {} };
    n.stations = { ...n.stations, ...stations };
    n.sources = { ...n.sources, ...sourcesOf(configs.njtTariff) };
    n.tariff = tariff;
    // Gate (ADR-013): every collected fare must be the tariff's price for that pair and route.
    const disagreements: string[] = [];
    for (const [from, row] of Object.entries(n.fares)) for (const [to, cents] of Object.entries(row)) {
      const quote = tariffQuote(tariff, from, to, n.conditions?.[from]?.[to]);
      if (quote !== undefined && quote !== cents) disagreements.push(`${n.stations[from] ?? from}->${n.stations[to] ?? to}: collected ${cents}, tariff ${quote}`);
    }
    if (disagreements.length) throw new Error(`NJT tariff disagrees with ${disagreements.length} collected fare(s):\n  ${disagreements.sort().join("\n  ")}`);
  }
  // A single parser defines the compiled format for both the producer and the consumer.
  return { tables: loadFareTables(JSON.parse(serializeFareTables(tables))), warnings: [...warnings].sort() };
}
