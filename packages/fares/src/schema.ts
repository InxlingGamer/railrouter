import type { FareSource, FareTables, FlatFare, FlatPrice, NjtRoute, NjtTariff, NjtTariffOption, ZoneFare } from "./types.ts";

export function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label}: expected object`);
  return value as Record<string, unknown>;
}
export function string(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label}: expected nonempty string`);
  return value;
}
export function date(value: unknown, label: string): string {
  const s = string(value, label);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) {
    throw new Error(`${label}: expected calendar date YYYY-MM-DD`);
  }
  return s;
}
export function source(value: unknown, label: string): FareSource {
  const o = object(value, label);
  const url = string(o.source, `${label}.source`);
  if (!/^https:\/\//.test(url)) throw new Error(`${label}.source: expected HTTPS URL`);
  const out: FareSource = { effectiveFrom: date(o.effectiveFrom, `${label}.effectiveFrom`), source: url };
  if (o.retrievedAt !== undefined) {
    out.retrievedAt = string(o.retrievedAt, `${label}.retrievedAt`);
    if (!Number.isFinite(Date.parse(out.retrievedAt))) throw new Error(`${label}.retrievedAt: invalid timestamp`);
  }
  if (o.sources !== undefined) {
    out.sources = Object.fromEntries(Object.entries(object(o.sources, `${label}.sources`)).map(([key, value]) => {
      const s = string(value, key);
      if (!/^https:\/\//.test(s)) throw new Error(`${key}: expected HTTPS URL`);
      return [key, s];
    }));
  }
  if (o.notes !== undefined) out.notes = strings(o.notes, `${label}.notes`);
  return out;
}
export function strings(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw new Error(`${label}: expected array`);
  return value.map((v, i) => string(v, `${label}[${i}]`));
}
export function id(value: unknown, agency: string): string {
  const s = string(value, `${agency} id`);
  if (!s.startsWith(`${agency}:`) || s.length === agency.length + 1) throw new Error(`Invalid ${agency} id: ${s}`);
  return s;
}
export function money(value: unknown, label: string, dollars = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error(`${label}: invalid money`);
  const cents = dollars ? Math.round(value * 100) : value;
  if (!Number.isSafeInteger(cents) || (dollars && Math.abs(value * 100 - cents) > 1e-7)) throw new Error(`${label}: money must have whole cents`);
  return cents;
}
/** A flat fare entry and its optional `next` price; `dollars` reads source config amounts. */
export function flatFare(value: unknown, label: string, dollars = false): FlatFare {
  const price = (v: unknown, at: string): FlatPrice => {
    const o = object(v, at);
    return { ...source(o, at), single: money(o.single, `${at}.single`, dollars) };
  };
  const current = price(value, label);
  const { next } = object(value, label);
  if (next === undefined) return current;
  const later = price(next, `${label}.next`);
  if (later.effectiveFrom <= current.effectiveFrom) throw new Error(`${label}.next.effectiveFrom: must be later than ${current.effectiveFrom}`);
  return { ...current, next: later };
}
/** Zone pair keys are symmetric, numerically sorted (4|10, not 10|4). */
export function zonePair(a: string, b: string): string {
  return Number(a) <= Number(b) ? `${a}|${b}` : `${b}|${a}`;
}
function zone(value: unknown): string {
  const s = string(value, "LIRR zone");
  if (!/^[1-9]\d*$/.test(s)) throw new Error(`Invalid LIRR zone: ${s}`);
  return s;
}
export function zoneFares(value: unknown, dollars = false): Record<string, ZoneFare> {
  const out: Record<string, ZoneFare> = {};
  for (const [key, valueAtKey] of Object.entries(object(value, "LIRR fares"))) {
    const pair = key.split("|");
    if (pair.length !== 2) throw new Error(`Invalid zone pair: ${key}`);
    const a = zone(pair[0]), b = zone(pair[1]);
    const o = object(valueAtKey, key);
    const fare = { peak: money(o.peak, `${key}.peak`, dollars), offPeak: money(o.offPeak, `${key}.offPeak`, dollars) };
    const canonical = zonePair(a, b);
    if (out[canonical] && (out[canonical]!.peak !== fare.peak || out[canonical]!.offPeak !== fare.offPeak)) throw new Error(`Conflicting zone pair: ${key}`);
    out[canonical] = fare;
  }
  return out;
}
export function zones(value: unknown): Record<string, string> {
  return Object.fromEntries(Object.entries(object(value, "LIRR zones")).map(([key, v]) => [id(key, "lirr"), zone(v)]));
}
export function stationCodes(value: unknown): Record<string, string> {
  return Object.fromEntries(Object.entries(object(value, "NJT stations")).map(([key, v]) => [id(key, "njt-rail"), string(v, key)]));
}
export function njtFares(value: unknown, dollars = false): Record<string, Record<string, number>> {
  return Object.fromEntries(Object.entries(object(value, "NJT fares")).map(([from, row]) => [id(from, "njt-rail"),
    Object.fromEntries(Object.entries(object(row, from)).map(([to, v]) => [id(to, "njt-rail"), money(v, `${from}/${to}`, dollars)])),
  ]));
}
const ROUTES: readonly NjtRoute[] = ["waterfront", "secaucus", "direct"];
export function njtConditions(value: unknown): Record<string, Record<string, NjtRoute>> {
  return Object.fromEntries(Object.entries(object(value, "NJT conditions")).map(([from, row]) => [id(from, "njt-rail"),
    Object.fromEntries(Object.entries(object(row, from)).map(([to, v]) => {
      if (!ROUTES.includes(v as NjtRoute)) throw new Error(`Unknown NJT route condition ${from}/${to}: ${String(v)}`);
      return [id(to, "njt-rail"), v as NjtRoute];
    })),
  ]));
}
/** NJT tariff zones: "1"–"23", or "P" (Princeton, its own row and column in Table 4). */
export function tariffZone(value: unknown, label: string): string {
  const s = string(value, label);
  if (!/^([1-9]\d*|P)$/.test(s)) throw new Error(`${label}: invalid NJT tariff zone ${s}`);
  return s;
}
/** Tariff zone pairs are symmetric; the key lists the lower string first ("10|9", "1|P"). */
export function tariffZonePair(a: string, b: string): string {
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}
function njtRoute(value: unknown, label: string): NjtRoute {
  if (!ROUTES.includes(value as NjtRoute)) throw new Error(`${label}: unknown NJT route condition ${String(value)}`);
  return value as NjtRoute;
}
/** Validates a compiled tariff (cents, canonical keys) and returns a fresh copy. */
export function njtTariff(value: unknown): NjtTariff {
  const t = object(value, "NJT tariff");
  const zonesOut = Object.fromEntries(Object.entries(object(t.zones, "tariff zones")).map(([s, z]) => [id(s, "njt-rail"), tariffZone(z, s)]));
  const zoneFares = Object.fromEntries(Object.entries(object(t.zoneFares, "tariff zoneFares")).map(([key, cents]) => {
    const pair = key.split("|");
    if (pair.length !== 2 || tariffZonePair(tariffZone(pair[0], key), tariffZone(pair[1], key)) !== key) throw new Error(`Invalid tariff zone pair: ${key}`);
    return [key, money(cents, key)];
  }));
  const pairs = Object.fromEntries(Object.entries(object(t.pairs, "tariff pairs")).map(([a, row]) => [id(a, "njt-rail"),
    Object.fromEntries(Object.entries(object(row, a)).map(([b, options]) => {
      if (!(a < id(b, "njt-rail"))) throw new Error(`Tariff pair ${a}/${b} is not keyed lower id first`);
      if (!Array.isArray(options) || options.length === 0) throw new Error(`${a}/${b}: expected tariff options`);
      return [b, options.map((o, i): NjtTariffOption => {
        const option = object(o, `${a}/${b}[${i}]`);
        return { cents: money(option.cents, `${a}/${b}[${i}]`), ...(option.route === undefined ? {} : { route: njtRoute(option.route, `${a}/${b}[${i}]`) }) };
      })];
    })),
  ]));
  const s = source(t, "NJT tariff");
  return { effectiveFrom: s.effectiveFrom, source: s.source, zones: zonesOut, zoneFares, pairs };
}
export function boolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${label}: expected boolean`);
  return value;
}

/** Validate untrusted fetched JSON; returns fresh tables so no caller-owned object is retained. */
export function loadFareTables(json: unknown): FareTables {
  const o = object(typeof json === "string" ? JSON.parse(json) : json, "fares");
  if (o.version !== 1 || o.currency !== "USD") throw new Error("Unsupported fare version or currency");
  const out: FareTables = { version: 1, currency: "USD", flat: {} };
  for (const [agency, value] of Object.entries(object(o.flat, "flat"))) {
    if (agency !== "path" && agency !== "subway") throw new Error(`Unknown flat agency: ${agency}`);
    out.flat[agency] = flatFare(value, agency);
  }
  if (o.lirr !== undefined) {
    const l = object(o.lirr, "lirr");
    const mappedZones = zones(l.zones);
    const terminals = strings(l.terminals, "terminals").map(s => id(s, "lirr"));
    if (terminals.some(s => mappedZones[s] === undefined)) throw new Error("LIRR terminal has no zone");
    const gaps = strings(l.gaps, "gaps").map(s => id(s, "lirr"));
    if (gaps.some(s => mappedZones[s] !== undefined)) throw new Error("LIRR gap already has a zone");
    out.lirr = { ...source(l, "lirr"), terminals, zones: mappedZones, fares: zoneFares(l.fares),
      peakTrips: strings(l.peakTrips, "peakTrips").map(s => id(s, "lirr")),
      offPeakHolidays: strings(l.offPeakHolidays, "offPeakHolidays").map(s => date(s, "holiday")), gaps };
  }
  if (o.njtRail !== undefined) {
    const n = object(o.njtRail, "njtRail");
    out.njtRail = { ...source(n, "njtRail"), symmetric: boolean(n.symmetric, "symmetric"), stations: stationCodes(n.stations), fares: njtFares(n.fares),
      ...(n.conditions === undefined ? {} : { conditions: njtConditions(n.conditions) }),
      ...(n.tariff === undefined ? {} : { tariff: njtTariff(n.tariff) }) };
  }
  return out;
}
