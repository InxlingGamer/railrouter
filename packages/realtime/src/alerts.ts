import type { ServiceAlert, TransitLeg } from "@railrouter/core";
import type { FeedMessage, TranslatedString } from "./model.ts";

/** Namespaces whose agencies publish GTFS-RT service alerts we read. */
export type AlertNamespace = "subway" | "lirr" | "njt-rail";

/** A GTFS-RT alert reduced to what matching and display need. Ids are namespaced like the network. */
export interface ParsedAlert extends ServiceAlert {
  /** Active periods in epoch ms; empty = always active. */
  periods: { start?: number; end?: number }[];
  entities: { routeId?: string; stopId?: string; tripId?: string; directionId?: number }[];
}

const MAX_DESCRIPTION = 600;

/** Plain-text English translation (MTA also sends an "en-html" variant). */
function text(t: TranslatedString | undefined): string | undefined {
  const tr = t?.translation.find((x) => !x.language || x.language === "en") ?? t?.translation.find((x) => !x.language?.includes("html"));
  const s = tr?.text?.replace(/\s+/g, " ").trim();
  return s ? s : undefined;
}

/** Decode a feed's alerts. Alerts without English header text are skipped (nothing to show). */
export function parseAlerts(msg: FeedMessage, ns: AlertNamespace): ParsedAlert[] {
  const out: ParsedAlert[] = [];
  for (const e of msg.entity) {
    const a = e.alert;
    if (!a || e.isDeleted) continue;
    const header = text(a.headerText);
    if (!header) continue;
    const description = text(a.descriptionText);
    const url = text(a.url);
    out.push({
      id: `${ns}:${e.id}`,
      header,
      ...(description && description !== header ? { description: description.length > MAX_DESCRIPTION ? `${description.slice(0, MAX_DESCRIPTION - 1)}…` : description } : {}),
      ...(url && /^https:\/\//.test(url) ? { url } : {}),
      periods: a.activePeriod.map((p) => ({ ...(p.start ? { start: p.start * 1000 } : {}), ...(p.end ? { end: p.end * 1000 } : {}) })),
      entities: a.informedEntity.map((ie) => ({
        ...(ie.routeId ? { routeId: `${ns}:${ie.routeId}` } : {}),
        ...(ie.stopId ? { stopId: `${ns}:${ie.stopId}` } : {}),
        ...(ie.trip?.tripId ? { tripId: `${ns}:${ie.trip.tripId}` } : {}),
        ...(ie.directionId !== undefined ? { directionId: ie.directionId } : {}),
      })),
    });
  }
  return out;
}

/** Subway alerts name parent stations ("D43"); legs use platforms ("D43N"). */
const parentOf = (stopId: string) => (stopId.startsWith("subway:") ? stopId.replace(/[NS]$/, "") : stopId);

/**
 * NJT notices whose subject is one or more specific trains ("NJCL train #3260, the 4:23 PM …",
 * "update: MBPJ train #1167 …", "NEC trains #3871 and #3873 …"). Only these are narrowed by train
 * number; a line-wide notice that merely mentions an alternative ("use train #3270") is not.
 */
const TRAIN_SUBJECT = /^(?:update:\s*)?(?:[\w&' -]{1,20}\s)?trains?\s*#\s*\d/i;

/** Every train number in the text, including lists ("#3260 and #3262", "trains #1, #2 or #3"). */
function namedTrains(a: ParsedAlert): Set<string> {
  const names = new Set<string>();
  for (const m of `${a.header} ${a.description ?? ""}`.matchAll(/\btrains?\s*#\s*\d+(?:\s*(?:,|and|&|or)\s*(?:train\s*)?#?\s*\d+)*/gi)) {
    for (const n of m[0].matchAll(/\d+/g)) names.add(n[0].replace(/^0+(?=\d)/, ""));
  }
  return names;
}

/**
 * Same notice posted more than once: NJT repeats it per route and per stop, ending with a different
 * closing line ("For more information:", "Customers should visit NJTRANSIT website …"). Only that
 * closing boilerplate is ignored; any other difference keeps both notices.
 */
const CLOSING = /\s*(?:for more information:?|customers should (?:visit|continue to monitor)[^.]*\.?)\s*$/i;
function noticeKey(a: ServiceAlert): string {
  let text = `${a.header} ${a.description ?? ""}`.toLowerCase().replace(/\s+/g, " ").trim();
  for (let prev = ""; prev !== text; ) {
    prev = text;
    text = text.replace(CLOSING, "");
  }
  return text;
}

/**
 * Alerts that apply to a ride: active at some point between boarding and alighting, and with an
 * informed entity whose every given field (route, stop on the ride, trip, direction) matches.
 * An entity naming only the agency applies to every ride of that agency.
 * NJT scopes notices about one train to the whole route for 24 h, so an NJT notice whose subject is
 * specific trains is shown only on those trains (and any alternative it names), unless an informed
 * entity already selects this ride's trip. Repeated notices are shown once.
 */
export function alertsForLeg(leg: TransitLeg, alerts: readonly ParsedAlert[]): ServiceAlert[] {
  const from = leg.board.time.predictedMs ?? leg.board.time.scheduledMs;
  const to = leg.alight.time.predictedMs ?? leg.alight.time.scheduledMs;
  const stops = new Set([leg.board, ...leg.intermediate, leg.alight].flatMap((s) => [s.stopId, parentOf(s.stopId)]));
  const train = leg.trainNumber.replace(/^0+(?=\d)/, "");
  const out = new Map<string, ServiceAlert>();
  for (const a of alerts) {
    const active = a.periods.length === 0 || a.periods.some((p) => (p.start ?? -Infinity) <= to && (p.end ?? Infinity) >= from);
    if (!active) continue;
    const hits = a.entities.filter(
      (e) =>
        (e.routeId === undefined || e.routeId === leg.routeId) &&
        (e.stopId === undefined || stops.has(e.stopId)) &&
        (e.tripId === undefined || e.tripId === leg.tripId) &&
        (e.directionId === undefined || leg.directionId === undefined || e.directionId === leg.directionId),
    );
    if (!hits.length) continue;
    const tripSelected = hits.some((e) => e.tripId !== undefined);
    if (train && !tripSelected && a.id.startsWith("njt-rail:") && TRAIN_SUBJECT.test(a.header) && !namedTrains(a).has(train)) continue;
    const alert: ServiceAlert = { id: a.id, header: a.header, ...(a.description ? { description: a.description } : {}), ...(a.url ? { url: a.url } : {}) };
    const key = noticeKey(alert), seen = out.get(key);
    const size = (x: ServiceAlert) => x.header.length + (x.description?.length ?? 0);
    // Keep the most complete copy (another may end in a dangling "For more information:").
    if (!seen || size(alert) > size(seen)) out.set(key, alert);
  }
  return [...out.values()];
}
