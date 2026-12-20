import assert from "node:assert/strict";
import { describe, it } from "vitest";
import type { AgencyId, Itinerary, StopEvent, TransitLeg } from "@railrouter/core";
import { createJourney, markBoarded, markMissed, undo } from "./journey";
import { journeyProgress } from "./journey-progress";
import type { SavedJourneyV1, TrackResult } from "./journey-types";

// Synthetic in-memory timetable, never imported by production code.
const ms = (time: string) => Date.parse(`2026-10-20T${time}:00-04:00`);
function sample(): SavedJourneyV1 {
  const event = (name: string, time: string, seq: number): StopEvent => ({
    stopId: name, stopName: name, stopSequence: seq, time: { scheduledMs: ms(time), source: "scheduled" },
  });
  const ride = (agency: AgencyId, from: string, to: string, dep: string, arr: string): TransitLeg => ({
    kind: "transit", agency, mode: agency === "njt-hblr" ? "lightrail" : "rail", routeId: `${agency}:route`, routeName: "Rail", routeColor: "000000",
    tripId: `${agency}:trip`, serviceDate: "20261020", headsign: to, trainNumber: agency === "lirr" ? "2614" : "",
    board: event(from, dep, 1), alight: event(to, arr, 3), intermediate: [],
  });
  const itinerary: Itinerary = {
    key: "synthetic", departureMs: ms("08:21"), arrivalMs: ms("10:03"), transfers: 2, walkSec: 600, minSpareSec: 120, labels: [],
    legs: [ride("njt-hblr", "Origin", "Hoboken", "08:21", "08:31"),
      { kind: "transfer", fromStopId: "Hoboken", toStopId: "Hoboken", fromStopName: "Hoboken", toStopName: "Hoboken", walkSec: 0, requiredSec: 300, availableSec: 660, rule: "floor" },
      ride("path", "Hoboken", "33rd St", "08:42", "09:01"),
      { kind: "transfer", fromStopId: "33rd St", toStopId: "Penn", fromStopName: "33rd St", toStopName: "Penn", walkSec: 600, requiredSec: 900, availableSec: 1020, rule: "path-33st-ny-penn" },
      ride("lirr", "Penn", "Bellmore", "09:18", "10:03")],
  };
  return createJourney({ generation: "g1", from: { id: "origin", name: "Origin" }, to: { id: "bellmore", name: "Bellmore" },
    settings: { walkExtraMin: 2, maxTransfers: 4, maxWalkMin: 15 }, itinerary }, ms("08:00"), () => "id");
}
function tracking(journey: SavedJourneyV1): TrackResult {
  return { itinerary: structuredClone(journey.itinerary), legs: [{ status: "scheduled" }, null, { status: "live", matchedBy: "trip" }, null, { status: "scheduled" }],
    connections: [{ leg: 1, availableSec: 660, requiredSec: 300, state: "ok" }, { leg: 3, availableSec: 1020, requiredSec: 900, state: "ok" }] };
}

describe("journey timetable progress", () => {
  const points: [string, number, number, "before" | "under-way" | "arrived"][] = [
    ["08:00", 0, 0, "before"], ["08:21", -1000, 0, "before"], ["08:21", 0, 0, "under-way"], ["08:21", 1000, 0, "under-way"],
    ["08:31", -1000, 0, "under-way"], ["08:31", 0, 1, "under-way"], ["08:31", 1000, 1, "under-way"],
    ["08:42", -1000, 1, "under-way"], ["08:42", 0, 2, "under-way"], ["08:42", 1000, 2, "under-way"],
    ["09:01", -1000, 2, "under-way"], ["09:01", 0, 3, "under-way"], ["09:01", 1000, 3, "under-way"],
    ["09:18", -1000, 3, "under-way"], ["09:18", 0, 4, "under-way"], ["09:18", 1000, 4, "under-way"],
    ["10:03", -1000, 4, "under-way"], ["10:03", 0, 4, "arrived"], ["10:03", 1000, 4, "arrived"], ["13:00", 0, 4, "arrived"],
  ];
  for (const [clock, offset, current, phase] of points) it(`selects step ${current} at ${clock} ${offset} ms`, () => {
    const result = journeyProgress(sample(), undefined, ms(clock) + offset);
    assert.equal(result.current, current);
    assert.equal(result.phase, phase);
    assert.deepEqual(result.steps.map((s) => s.state), Array.from({ length: 5 }, (_, i) => phase === "arrived" || i < current ? "done" : i === current ? "current" : "upcoming"));
    assert.equal(result.departureMs, ms("08:21"));
    assert.equal(result.arrivalMs, ms("10:03"));
  });

  it("uses the exact before/current/done wording without inferring boarding", () => {
    const journey = sample();
    const before = journeyProgress(journey, undefined, ms("08:00"));
    assert.equal(before.steps[0]!.statusText, "Leaves 8:21 AM");
    assert.equal(before.steps[1]!.statusText, "Next train leaves 8:42 AM");
    assert.equal(before.steps[2]!.statusText, "Leaves 8:42 AM");
    const moving = journeyProgress(journey, undefined, ms("08:25"));
    assert.equal(moving.steps[0]!.statusText, "Should have left 8:21 AM · due at Hoboken 8:31 AM");
    assert.equal(moving.steps[0]!.status, "scheduled");
    assert.equal(moving.steps[0]!.track, undefined);
    assert.equal(moving.steps[0]!.boarded, false);
    assert.equal(journeyProgress(journey, undefined, ms("08:42")).steps[0]!.statusText, "Should have arrived at Hoboken 8:31 AM");
    const arrived = journeyProgress(journey, undefined, ms("10:03"));
    assert.equal(arrived.steps[4]!.statusText, "Should have arrived at Bellmore 10:03 AM");
    assert.equal(arrived.arriving, true);
  });

  it("honors boarding ahead of the clock and then advances at that ride's arrival", () => {
    const journey = markBoarded(sample(), 2, ms("08:00"));
    const progress = journeyProgress(journey, undefined, ms("08:00"));
    assert.equal(progress.phase, "under-way");
    assert.equal(progress.current, 2);
    assert.deepEqual(progress.steps.map((s) => s.state), ["done", "done", "current", "upcoming", "upcoming"]);
    assert.equal(progress.steps[2]!.statusText, "On board · due at 33rd St 9:01 AM");
    assert.equal(journeyProgress(journey, undefined, ms("09:01")).current, 3);
    assert.equal(journeyProgress(journey, undefined, ms("09:01")).steps[2]!.statusText, "Arrived at 33rd St 9:01 AM");
    assert.equal(journeyProgress(markBoarded(journey, 4, ms("08:00")), undefined, ms("08:00")).current, 4);
  });

  it("pins a missed ride past arrival until Undo or a later boarding", () => {
    const journey = markMissed(sample(), 2, ms("09:02"));
    const result = journeyProgress(journey, undefined, ms("11:00"));
    assert.equal(result.phase, "under-way");
    assert.equal(result.current, 2);
    assert.equal(result.steps[2]!.missed, true);
    assert.equal(result.steps[2]!.statusText, "Missed · left 8:42 AM");
    assert.deepEqual(result.steps.map((s) => s.state), ["done", "done", "current", "upcoming", "upcoming"]);
    assert.equal(result.arriving, false);
    assert.equal(journeyProgress(undo(journey), undefined, ms("11:00")).phase, "arrived");
    assert.equal(journeyProgress(markBoarded(journey, 4, ms("09:20")), undefined, ms("09:20")).current, 4);
  });

  it("never offers arrival when the last ride itself was missed", () => {
    const journey = markMissed(sample(), 4, ms("09:19"));
    const result = journeyProgress(journey, undefined, ms("10:01"));
    assert.equal(result.current, 4);
    assert.equal(result.arriving, false);
    assert.equal(result.steps[4]!.statusText, "Missed · left 9:18 AM");
  });

  it("uses tracked effective times and attaches details by the itinerary leg index", () => {
    const journey = sample();
    const tracked = tracking(journey);
    const ride = tracked.itinerary.legs[2] as TransitLeg;
    ride.alight.time.predictedMs = ms("09:10");
    ride.alight.time.source = "live";
    ride.alight.time.observedAtMs = ms("09:00");
    assert.equal(journeyProgress(journey, undefined, ms("09:05")).current, 3);
    const progress = journeyProgress(journey, tracked, ms("09:05"));
    assert.equal(progress.current, 2);
    assert.equal(progress.steps[2]!.endMs, ms("09:10"));
    assert.equal(progress.steps[3]!.startMs, ms("09:10"));
    assert.equal(progress.steps[2]!.statusText, "Should have left 8:42 AM · due at 33rd St 9:10 AM");
    assert.equal(progress.steps[2]!.track, tracked.legs[2]);
    assert.equal(progress.steps[2]!.status, "live");
    assert.equal(progress.steps[3]!.connection, tracked.connections[1]);
    assert.equal(journeyProgress(markBoarded(journey, 2, ms("08:50")), tracked, ms("09:05")).current, 2);
    tracked.legs[2] = { status: "live-estimate" };
    assert.equal(journeyProgress(journey, tracked, ms("09:05")).steps[2]!.status, "live-estimate");
  });

  it("moves the before/arrived windows with live departure and final arrival", () => {
    const journey = sample();
    const tracked = tracking(journey);
    (tracked.itinerary.legs[0] as TransitLeg).board.time.predictedMs = ms("08:26");
    (tracked.itinerary.legs[4] as TransitLeg).alight.time.predictedMs = ms("10:13");
    const before = journeyProgress(journey, tracked, ms("08:23"));
    assert.equal(before.phase, "before");
    assert.equal(before.departureMs, ms("08:26"));
    assert.equal(before.steps[0]!.statusText, "Leaves 8:26 AM");
    assert.equal(journeyProgress(journey, tracked, ms("10:05")).phase, "under-way");
    assert.equal(journeyProgress(journey, tracked, ms("10:13")).phase, "arrived");
  });

  it("offers arrival wording only in the final five minutes", () => {
    const journey = sample();
    assert.equal(journeyProgress(journey, undefined, ms("09:58") - 1).arriving, false);
    const result = journeyProgress(journey, undefined, ms("09:58"));
    assert.equal(result.arriving, true);
    assert.equal(result.steps[4]!.statusText, "Arriving Bellmore 10:03 AM");
    const boarded = markBoarded(journey, 4, ms("09:18"));
    assert.equal(journeyProgress(boarded, undefined, ms("09:58")).steps[4]!.statusText, "Arriving Bellmore 10:03 AM");
    assert.equal(journeyProgress(boarded, undefined, ms("10:03")).steps[4]!.statusText, "Arrived at Bellmore 10:03 AM");
  });

  it("uses exact disruption wording, ahead of situational or manual wording", () => {
    const journey = markBoarded(sample(), 4, ms("09:20"));
    const tracked = tracking(journey);
    tracked.legs[4] = { status: "canceled" };
    assert.equal(journeyProgress(journey, tracked, ms("09:59")).steps[4]!.statusText, "Train 2614 is cancelled");
    tracked.legs[0] = { status: "canceled" };
    assert.equal(journeyProgress(journey, tracked, ms("09:59")).steps[0]!.statusText, "This train is cancelled");
    tracked.legs[4] = { status: "not-in-timetable" };
    assert.equal(journeyProgress(journey, tracked, ms("09:59")).steps[4]!.statusText, "Not in the latest timetable — check with the agency");
    tracked.legs[4] = { status: "skipped-stop", skipped: { board: true, alight: false } };
    assert.equal(journeyProgress(journey, tracked, ms("09:59")).steps[4]!.statusText, "No longer stops at Penn");
    tracked.legs[4] = { status: "skipped-stop", skipped: { board: false, alight: true } };
    assert.equal(journeyProgress(journey, tracked, ms("09:59")).steps[4]!.statusText, "No longer stops at Bellmore");
  });

  it("floors available minutes, ceils needed minutes, and reports a likely missed connection", () => {
    const journey = sample();
    const tracked = tracking(journey);
    tracked.connections[1] = { leg: 3, availableSec: 179, requiredSec: 301, state: "at-risk" };
    assert.equal(journeyProgress(journey, tracked, ms("09:05")).steps[3]!.statusText, "At risk: 2 min to connect, needs 6");
    (tracked.itinerary.legs[2] as TransitLeg).alight.time.predictedMs = ms("09:21");
    tracked.connections[1] = { leg: 3, availableSec: -180, requiredSec: 900, state: "likely-missed" };
    assert.equal(journeyProgress(journey, tracked, ms("09:05")).steps[3]!.statusText, "Likely missed: arrives 9:21 AM, next train leaves 9:18 AM");
  });

  it("uses departure-down/arrival-up rounding and later-day prefixes", () => {
    const journey = sample();
    for (const leg of journey.itinerary.legs) if (leg.kind === "transit") {
      leg.board.time.scheduledMs += 86400_000 + 25_000;
      leg.alight.time.scheduledMs += 86400_000 + 25_000;
    }
    const result = journeyProgress(journey, undefined, ms("08:00"));
    assert.equal(result.steps[0]!.statusText, "Leaves Tomorrow, 8:21 AM");
    assert.equal(result.steps[1]!.statusText, "Next train leaves Tomorrow, 8:42 AM");
    const during = journeyProgress(journey, undefined, ms("08:25") + 86400_000);
    assert.equal(during.steps[0]!.statusText, "Should have left 8:21 AM · due at Hoboken 8:32 AM");
    for (const leg of journey.itinerary.legs) if (leg.kind === "transit") {
      leg.board.time.scheduledMs += 86400_000;
      leg.alight.time.scheduledMs += 86400_000;
    }
    assert.equal(journeyProgress(journey, undefined, ms("08:00")).steps[0]!.statusText, "Leaves Thu, Oct 22, 8:21 AM");
  });

  it("follows an overnight service-date ride with GTFS times beyond 24:00", () => {
    const journey = sample();
    const ride = journey.itinerary.legs[4] as TransitLeg;
    // 24:30 and 25:10 on service date 20261020, converted by the timetable to epoch ms.
    ride.board.time.scheduledMs = Date.parse("2026-10-21T00:30:00-04:00");
    ride.alight.time.scheduledMs = Date.parse("2026-10-21T01:10:00-04:00");
    const result = journeyProgress(journey, undefined, Date.parse("2026-10-21T00:45:00-04:00"));
    assert.equal(result.current, 4);
    assert.equal(result.steps[4]!.statusText, "Should have left 12:30 AM · due at Bellmore 1:10 AM");
    assert.equal(journeyProgress(journey, undefined, Date.parse("2026-10-20T23:59:00-04:00")).steps[4]!.statusText, "Leaves Tomorrow, 12:30 AM");
  });

  it("compares the repeated 1:30 AM by epoch ms on the 2026 fall-back night", () => {
    const journey = sample();
    const ride = journey.itinerary.legs[0] as TransitLeg;
    ride.serviceDate = "20261031";
    ride.board.time.scheduledMs = Date.parse("2026-11-01T01:30:00-04:00");
    ride.alight.time.scheduledMs = Date.parse("2026-11-01T01:30:00-05:00");
    journey.itinerary = { ...journey.itinerary, legs: [ride], departureMs: ride.board.time.scheduledMs, arrivalMs: ride.alight.time.scheduledMs, transfers: 0, minSpareSec: Infinity };
    const first = journeyProgress(journey, undefined, ride.board.time.scheduledMs);
    assert.equal(first.phase, "under-way");
    assert.equal(first.steps[0]!.statusText, "Should have left 1:30 AM EDT · due at Hoboken 1:30 AM EST");
    const between = journeyProgress(journey, undefined, Date.parse("2026-11-01T01:15:00-05:00"));
    assert.equal(between.phase, "under-way");
    const second = journeyProgress(journey, undefined, ride.alight.time.scheduledMs);
    assert.equal(second.phase, "arrived");
    assert.equal(second.steps[0]!.statusText, "Should have arrived at Hoboken 1:30 AM EST");
    assert.equal(second.arrivalMs - second.departureMs, 3600_000);
  });

  it("does not mutate the saved copy or tracking result", () => {
    const journey = markBoarded(sample(), 2, ms("08:40"));
    const tracked = tracking(journey);
    const before = structuredClone({ journey, tracked });
    journeyProgress(journey, tracked, ms("08:45"));
    assert.deepEqual({ journey, tracked }, before);
  });
});

describe("arrival on a short ride (C32 J7)", () => {
  it("never offers arrival before a short direct ride has left, unless the rider is on it", () => {
    const journey = sample();
    const only = journey.itinerary.legs[0] as TransitLeg;
    // A direct two-minute ride: 8:21 → 8:23.
    only.alight.time.scheduledMs = ms("08:23");
    journey.itinerary = { ...journey.itinerary, legs: [only], arrivalMs: ms("08:23"), transfers: 0, minSpareSec: Infinity };
    const early = journeyProgress(journey, undefined, ms("08:19"));
    assert.equal(early.phase, "before");
    assert.equal(early.arriving, false);
    assert.equal(early.steps[0]!.statusText, "Leaves 8:21 AM");
    assert.equal(journeyProgress(markBoarded(journey, 0, ms("08:19")), undefined, ms("08:19")).arriving, true);
    assert.equal(journeyProgress(journey, undefined, ms("08:21")).arriving, true);
  });
});

describe("missed before departure", () => {
  it("doesn't say the train left before its departure time", () => {
    const journey = markMissed(sample(), 0, ms("08:10"));
    assert.equal(journeyProgress(journey, undefined, ms("08:10")).steps[0]!.statusText, "Missed · leaves 8:21 AM");
    assert.equal(journeyProgress(journey, undefined, ms("08:22")).steps[0]!.statusText, "Missed · left 8:21 AM");
  });
});
