import type { TransitLeg } from "@railrouter/core";
import { laterDayLabel, zoneIfChanging } from "./day";
import { arrClock, depClock } from "./format";
import type { JourneyProgress, SavedJourneyV1, StepProgress, TrackResult } from "./journey-types";

/** Clock-based timetable progress; only the rider's corrections assert that they boarded. */
export function journeyProgress(journey: SavedJourneyV1, tracked: TrackResult | undefined, nowMs: number): JourneyProgress {
  const it = tracked?.itinerary ?? journey.itinerary;
  const time = (ms: number, arrival = false) => {
    const day = laterDayLabel(ms, nowMs);
    // On the two clock-change nights a bare "1:30 AM" is ambiguous: name the zone (EDT/EST).
    const zone = zoneIfChanging(ms);
    return `${day ? `${day}, ` : ""}${arrival ? arrClock(ms) : depClock(ms)}${zone ? ` ${zone}` : ""}`;
  };
  const board = (ride: TransitLeg) => ride.board.time.predictedMs ?? ride.board.time.scheduledMs;
  const alight = (ride: TransitLeg) => ride.alight.time.predictedMs ?? ride.alight.time.scheduledMs;
  const last = it.legs.length - 1;
  const departureMs = board(it.legs[0] as TransitLeg);
  const arrivalMs = alight(it.legs[last] as TransitLeg);
  const ends = it.legs.map((leg, i) => leg.kind === "transit" ? alight(leg) : board(it.legs[i + 1] as TransitLeg));
  let phase: JourneyProgress["phase"] = nowMs < departureMs ? "before" : nowMs >= arrivalMs ? "arrived" : "under-way";
  let current = phase === "before" ? 0 : phase === "arrived" ? last : ends.findIndex((end) => end > nowMs);
  // The furthest confirmed ride wins when several confirmations are ahead of the clock.
  for (const i of journey.progress.boarded) {
    if (i >= current && nowMs < ends[i]!) { current = i; phase = "under-way"; }
  }
  if (journey.progress.missed !== undefined) { current = journey.progress.missed; phase = "under-way"; }
  // A missed last ride is not "arriving": the rider needs another way, not "Done".
  // Only once the last ride has left (or the rider said they are on it): a short ride must not offer "Done" before departure.
  const lastStarted = nowMs >= board(it.legs[last] as TransitLeg) || journey.progress.boarded.includes(last);
  const arriving = current === last && journey.progress.missed === undefined && lastStarted && nowMs >= arrivalMs - 5 * 60_000;
  const steps: StepProgress[] = it.legs.map((leg, i) => {
    const state = phase === "arrived" || i < current ? "done" : i === current ? "current" : "upcoming";
    const boarded = journey.progress.boarded.includes(i);
    const missed = journey.progress.missed === i;
    const endMs = ends[i]!;
    if (leg.kind === "transfer") {
      const prev = it.legs[i - 1] as TransitLeg;
      const connection = tracked?.connections.find((c) => c.leg === i);
      let statusText = `Next train leaves ${time(endMs)}`;
      if (connection?.state === "at-risk") statusText = `At risk: ${Math.floor(connection.availableSec / 60)} min to connect, needs ${Math.ceil(connection.requiredSec / 60)}`;
      if (connection?.state === "likely-missed") statusText = `Likely missed: arrives ${time(alight(prev), true)}, next train leaves ${time(endMs)}`;
      return { state, boarded: false, missed: false, startMs: alight(prev), endMs, statusText, ...(connection ? { connection } : {}) };
    }
    const startMs = board(leg);
    const track = tracked?.legs[i] ?? undefined;
    const status = track?.status ?? "scheduled";
    const destination = `${leg.alight.stopName} ${time(endMs, true)}`;
    let statusText: string;
    if (missed) statusText = `Missed · ${nowMs < startMs ? "leaves" : "left"} ${time(startMs)}`;
    else if (state === "done") statusText = `${boarded ? "Arrived" : "Should have arrived"} at ${destination}`;
    else if (state === "current" && i === last && arriving && nowMs < endMs) statusText = `Arriving ${destination}`;
    else if (state === "current" && boarded) statusText = `On board · due at ${destination}`;
    else if (state === "upcoming" || nowMs < startMs) statusText = `Leaves ${time(startMs)}`;
    else statusText = `Should have left ${time(startMs)} · due at ${destination}`;
    if (status === "canceled") statusText = leg.trainNumber.trim() ? `Train ${leg.trainNumber} is cancelled` : "This train is cancelled";
    if (status === "not-in-timetable") statusText = "Not in the latest timetable — check with the agency";
    if (status === "skipped-stop") statusText = `No longer stops at ${track?.skipped?.board ? leg.board.stopName : leg.alight.stopName}`;
    return { state, boarded, missed, startMs, endMs, status, statusText, ...(track ? { track } : {}) };
  });
  return { phase, current, steps, departureMs, arrivalMs, arriving };
}
