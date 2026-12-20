import type { Itinerary, Leg, Network, StopEvent, TransitLeg } from "@railrouter/core";
import type { RaptorJourney } from "./raptor.ts";
import type { SearchPattern, SearchTimetable } from "./search-timetable.ts";
import { transferRequiredSec } from "./walk-extra.ts";

/** Event provenance and board tracks shared by search results and saved-journey tracking. */
export function itineraryEvents(tt: SearchTimetable, network: Network, p: SearchPattern, tripPos: number) {
  const ms = (sec: number) => tt.anchorOriginMs + sec * 1000;
  const n = p.stops.length;
  const event = (pos: number, kind: "arr" | "dep"): StopEvent => {
    const stop = network.stops[p.stops[pos]!]!;
    const at = tripPos * n + pos;
    const routed = kind === "arr" ? p.arrivals[at]! : p.departures[at]!;
    const live = p.live;
    if (!live) return { stopId: stop.id, stopName: stop.name, stopSequence: p.source.sequences[pos]!, time: { scheduledMs: ms(routed), source: "scheduled" } };
    const scheduled = kind === "arr" ? live.scheduledArrivals[at]! : live.scheduledDepartures[at]!;
    const ev: StopEvent = { stopId: stop.id, stopName: stop.name, stopSequence: p.source.sequences[pos]!, time: { scheduledMs: ms(scheduled), source: "scheduled" } };
    if (live.live[at]) ev.time = { scheduledMs: ms(scheduled), predictedMs: ms(routed), source: live.source, observedAtMs: live.observedAtMs };
    return ev;
  };
  return { event, track: (pos: number) => p.live?.tracks?.get(tripPos * n + pos) };
}

/** Turn an engine journey into the public, self-describing itinerary format. */
export function toItinerary(j: RaptorJourney, tt: SearchTimetable, network: Network, bufferSec: number, walkExtraSec = network.walkSlackSec ?? 0): Itinerary {
  const legs: Leg[] = [];
  let prevAlightMs = 0;
  let prevAlightStop = -1;
  let walkSec = 0;
  let minSpareSec = Infinity;
  const keyParts: string[] = [];

  for (const leg of j.legs) {
    const p = tt.patterns[leg.pattern]!;
    const day = tt.days[p.day]!;
    const trip = day.trips[p.source.trips[leg.tripPos]!]!;
    const route = network.routes[trip.route]!;
    const { event, track } = itineraryEvents(tt, network, p, leg.tripPos);
    const board = event(leg.boardPos, "dep");
    const alight = event(leg.alightPos, "arr");

    if (leg.transferBefore >= 0) {
      const t = network.transfers[leg.transferBefore]!;
      if (t.from !== prevAlightStop || t.to !== p.stops[leg.boardPos]) throw new Error("Engine produced a transfer that does not connect its legs");
      const fixedSec = t.from === t.to ? Math.max(t.requiredSec, network.floorSec) : t.requiredSec;
      const walkNeedSec = transferRequiredSec(t, network, walkExtraSec);
      const requiredSec = Math.max(walkNeedSec, bufferSec);
      // Feasibility is judged on the times we routed with (predicted where live).
      const availableSec = ((board.time.predictedMs ?? board.time.scheduledMs) - prevAlightMs) / 1000;
      legs.push({
        kind: "transfer",
        fromStopId: network.stops[t.from]!.id,
        toStopId: network.stops[t.to]!.id,
        fromStopName: network.stops[t.from]!.name,
        toStopName: network.stops[t.to]!.name,
        walkSec: t.walkSec,
        requiredSec,
        availableSec,
        rule: bufferSec > walkNeedSec ? "buffer" : walkNeedSec > fixedSec ? "walk" : (t.rule ?? "floor"),
      });
      walkSec += t.walkSec;
      minSpareSec = Math.min(minSpareSec, availableSec - requiredSec);
    }

    const intermediate: StopEvent[] = [];
    for (let i = leg.boardPos + 1; i < leg.alightPos; i++) intermediate.push(event(i, "dep"));
    const transit: TransitLeg = {
      kind: "transit",
      agency: route.agency,
      mode: route.mode,
      routeId: route.id,
      routeName: route.shortName || route.longName,
      routeColor: route.color,
      tripId: trip.id,
      serviceDate: p.serviceDate,
      headsign: trip.headsign,
      trainNumber: trip.trainNumber,
      directionId: trip.directionId,
      board,
      alight,
      intermediate,
    };
    const boardTrack = track(leg.boardPos);
    if (boardTrack) transit.track = boardTrack;
    legs.push(transit);
    keyParts.push(`${trip.id}@${p.serviceDate}:${board.stopSequence}-${alight.stopSequence}`);
    prevAlightMs = alight.time.predictedMs ?? alight.time.scheduledMs;
    prevAlightStop = p.stops[leg.alightPos]!;
  }

  const transits = legs.filter((l): l is TransitLeg => l.kind === "transit");
  return {
    key: keyParts.join("|"),
    legs,
    departureMs: transits[0]!.board.time.predictedMs ?? transits[0]!.board.time.scheduledMs,
    arrivalMs: transits.at(-1)!.alight.time.predictedMs ?? transits.at(-1)!.alight.time.scheduledMs,
    transfers: transits.length - 1,
    walkSec,
    minSpareSec,
    labels: [],
  };
}
