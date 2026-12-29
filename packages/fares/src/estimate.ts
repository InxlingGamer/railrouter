import { localDateOf, localParts, serviceDayOriginMs, type Itinerary, type TransitLeg } from "@railrouter/core";
import { tariffZonePair, zonePair } from "./schema.ts";
import type { FareEstimate, FarePart, FareTables, NjtRoute } from "./types.ts";

function weekday(serviceDate: string): number {
  // Core's GTFS origin + 12h is New York noon, including DST transition days.
  const p = localParts(serviceDayOriginMs(serviceDate) + 12 * 3600_000);
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
}
/** NJT station codes (from the fare tables) of the stops the printed route conditions name. */
const NEWARK_PENN = ["NP"], SECAUCUS = ["TS", "SE"], NEW_YORK = ["NY"], HOBOKEN = ["HB"];

/** Whether consecutive rides of one ticket change trains (or walk off) at one of these stations. */
function changesAt(set: string[], rides: TransitLeg[], codes: Record<string, string>, both = true): boolean {
  const is = (stopId: string) => set.includes(codes[stopId] ?? "");
  return rides.slice(1).some((r, i) => both ? is(rides[i]!.alight.stopId) && is(r.board.stopId) : is(rides[i]!.alight.stopId) || is(r.board.stopId));
}
/** Whether NJT rides (one ticket) follow the route a fare is printed for. */
function takesRoute(route: NjtRoute, rides: TransitLeg[], codes: Record<string, string>): boolean {
  switch (route) {
    case "direct": return rides.length === 1;
    case "secaucus": return changesAt(SECAUCUS, rides, codes);
    case "waterfront": return !changesAt(SECAUCUS, rides, codes) &&
      rides.some((r) => [r.board, ...r.intermediate, r.alight].some((s) => NEWARK_PENN.includes(codes[s.stopId] ?? "")));
  }
}
/**
 * One NJT ticket, first boarding → last alighting (ADR-013): the tariff's printed fares for the
 * pair, in order, skipping any printed for a route these rides don't take; then the tariff's
 * intermediate zone fare; then the collected fares. "other-route" when only route-limited
 * prices exist and none fits.
 *
 * The zone fares are for travel within New Jersey's zones: a ticket whose rides change at New York
 * Penn has no listed price, and one that changes at Hoboken only takes a price printed for that
 * route (the Waterfront Connection).
 */
function njtFare(n: NonNullable<FareTables["njtRail"]>, from: string, to: string, rides: TransitLeg[]): number | null | "other-route" {
  if (changesAt(NEW_YORK, rides, n.stations, false)) return "other-route";
  const routeOnly = changesAt(HOBOKEN, rides, n.stations, false);
  let otherRoute = routeOnly;
  const t = n.tariff;
  if (t && from !== to) {
    const [a, b] = from < to ? [from, to] : [to, from];
    for (const option of t.pairs[a]?.[b] ?? []) {
      if (option.route ? takesRoute(option.route, rides, n.stations) : !routeOnly) return option.cents;
      otherRoute = true;
    }
    const za = t.zones[from], zb = t.zones[to];
    const zoneFare = za !== undefined && zb !== undefined ? t.zoneFares[tariffZonePair(za, zb)] : undefined;
    if (zoneFare !== undefined && !routeOnly) return zoneFare;
  }
  const reverse = n.fares[from]?.[to] === undefined && n.symmetric;
  const [a, b] = reverse ? [to, from] : [from, to];
  const fare = n.fares[a]?.[b];
  const route = n.conditions?.[a]?.[b];
  if (fare !== undefined && (route ? !takesRoute(route, rides, n.stations) : routeOnly)) return "other-route";
  return fare ?? (otherRoute ? "other-route" : null);
}
function holidayKey(date: string): string { return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`; }

export interface FareOptions {
  /**
   * Whether a change between two subway stops stays inside the fare gates (same stop, same
   * complex, or an MTA in-system transfer). A subway ride after a street walk pays again.
   * Without it, every change between subway rides is treated as free.
   */
  inSystem?: (fromStopId: string, toStopId: string) => boolean;
}

/** Adult one-way, bought before boarding. Display only; never mutates an itinerary or tables. */
export function estimateFare(itinerary: Itinerary, tables: FareTables, options: FareOptions = {}): FareEstimate {
  const result: FareEstimate = { currency: "USD", parts: [], knownCents: 0, totalCents: 0, complete: true, excluded: [], asOf: {} };
  const peakTrips = new Set(tables.lirr?.peakTrips ?? []);
  const holidays = new Set(tables.lirr?.offPeakHolidays ?? []);
  const groups: { legs: number[]; rides: TransitLeg[] }[] = [];
  let current: (typeof groups)[number] | undefined;
  let leftGates = false;
  itinerary.legs.forEach((leg, index) => {
    if (leg.kind === "transfer") {
      leftGates = leg.fromStopId !== leg.toStopId && options.inSystem?.(leg.fromStopId, leg.toStopId) === false;
      return;
    }
    const exitedSubway = leg.agency === "subway" && leftGates;
    leftGates = false;
    if (!current || current.rides[0]!.agency !== leg.agency || exitedSubway) {
      current = { legs: [], rides: [] };
      groups.push(current);
    }
    current.legs.push(index);
    current.rides.push(leg);
  });
  for (const group of groups) {
    const first = group.rides[0]!, last = group.rides.at(-1)!;
    const agency = first.agency;
    if (agency === "njt-hblr") {
      if (!result.excluded.includes(agency)) result.excluded.push(agency);
      continue;
    }
    const part: FarePart = { agency, legs: group.legs, fromStopId: first.board.stopId, toStopId: last.alight.stopId, cents: null };
    switch (agency) {
      case "subway": case "path": {
        const flat = tables.flat[agency];
        if (!flat) break;
        // An announced price starts on its New York calendar date, not the GTFS service date.
        const boarded = localDateOf(first.board.time.scheduledMs);
        const price = flat.next && boarded >= flat.next.effectiveFrom.replaceAll("-", "") ? flat.next : flat;
        part.cents = price.single;
        // Tickets on both sides of a change report the newer price's date.
        if ((result.asOf[agency] ?? "") < price.effectiveFrom) result.asOf[agency] = price.effectiveFrom;
        break;
      }
      case "njt-rail": {
        const n = tables.njtRail;
        if (n) {
          result.asOf[agency] = n.tariff?.effectiveFrom ?? n.effectiveFrom;
          const fare = njtFare(n, part.fromStopId, part.toStopId, group.rides);
          if (fare === "other-route") part.reason = fare;
          else part.cents = fare;
        }
        break;
      }
      case "lirr": {
        const l = tables.lirr;
        part.peak = group.rides.some(leg => {
          if (!peakTrips.has(leg.tripId) || holidays.has(holidayKey(leg.serviceDate))) return false;
          const day = weekday(leg.serviceDate);
          return day >= 1 && day <= 5;
        });
        if (l) result.asOf[agency] = l.effectiveFrom;
        const from = l?.zones[part.fromStopId], to = l?.zones[part.toStopId];
        if (from === undefined || to === undefined) part.reason = "no-zone";
        else {
          const fare = l!.fares[zonePair(from, to)];
          if (fare) part.cents = part.peak ? fare.peak : fare.offPeak;
        }
        break;
      }
      default: part.reason = "unknown-agency";
    }
    if (part.cents === null) {
      part.reason ??= "not-listed";
      result.complete = false;
    } else result.knownCents += part.cents;
    result.parts.push(part);
  }
  result.totalCents = result.complete ? result.knownCents : null;
  return result;
}
