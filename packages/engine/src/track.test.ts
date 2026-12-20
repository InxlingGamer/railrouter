import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { serviceDayOriginMs, type Itinerary, type TransitLeg } from "@railrouter/core";
import { addTrip, crossDate, fiveMinute, network, query, timetable } from "../../verify/test/fixtures/networks.ts";
import { foldRules, planOn } from "./test-helpers.ts";
import { continuesRide, trackItinerary, type TrackContext } from "./track.ts";
import type { TripOverride } from "./overlay.ts";

const date = "20261013";
const at = (sec: number, d = date) => serviceDayOriginMs(d) + sec * 1000;
function setup(d = date, times = [7200, 7500, 8100]) {
  const net = network(), day = timetable(d);
  addTrip(day, [0, 1, 2], times);
  day.trips[0]!.trainNumber = "1234";
  const context = { network: net, days: [day], rules: { floorSec: 300, pairRules: [] }, query: query(net, d, times[0]!) };
  const saved = planOn(context).itineraries[0]!;
  assert.ok(saved);
  return { saved, day, ctx: { network: net, days: new Map([[d, day]]), overrides: [] } as TrackContext };
}
const ride = (saved: Itinerary, i = 0) => saved.legs[i] as TransitLeg;
const update = (stops: TripOverride["stops"], extra: Partial<TripOverride> = {}): TripOverride => ({ tripId: "path:trip-0", serviceDate: date, observedAtMs: at(7100), source: "live", propagate: true, stops, ...extra });
function track(saved: Itinerary, ctx: TrackContext) {
  const before = structuredClone(saved), days = structuredClone(ctx.days), overrides = structuredClone(ctx.overrides);
  const result = trackItinerary(saved, ctx);
  assert.deepEqual(saved, before, "saved copy must not be mutated");
  assert.deepEqual(ctx.days, days, "timetables must not be mutated");
  assert.deepEqual(ctx.overrides, overrides, "overrides must not be mutated");
  assert.equal(result.legs.length, saved.legs.length);
  assert.equal(result.itinerary.legs.length, saved.legs.length);
  assert.equal(result.itinerary.key, saved.key);
  assert.deepEqual(result.itinerary.labels, saved.labels);
  assert.equal(result.itinerary.transfers, saved.transfers);
  assert.equal(result.itinerary.walkSec, saved.walkSec);
  saved.legs.forEach((leg, i) => {
    const actual = result.itinerary.legs[i]!;
    assert.equal(actual.kind, leg.kind);
    if (actual.kind === "transit" && leg.kind === "transit") {
      assert.equal(actual.tripId, leg.tripId);
      assert.equal(actual.serviceDate, leg.serviceDate);
      assert.equal(actual.routeId, leg.routeId);
      assert.equal(actual.board.stopId, leg.board.stopId);
      assert.equal(actual.alight.stopId, leg.alight.stopId);
    } else if (actual.kind === "transfer" && leg.kind === "transfer") {
      assert.deepEqual({ ...actual, availableSec: leg.availableSec }, leg);
    }
  });
  return result;
}

describe("saved itinerary tracking", () => {
  it("re-reads on-time events without changing the itinerary", () => {
    const { saved, ctx } = setup();
    const result = track(saved, ctx);
    assert.deepEqual(result.itinerary, saved);
    assert.deepEqual(result.legs, [{ status: "scheduled", matchedBy: "trip" }]);
    assert.equal(result.itinerary.minSpareSec, Infinity);
  });

  it("propagates GTFS-RT delay to the alight and reads intermediate events and tracks", () => {
    const { saved, ctx } = setup();
    ctx.overrides = [update([{ stopId: "path:origin", stopSequence: 1, departureMs: at(7320), track: "7" }])];
    const result = track(saved, ctx), leg = ride(result.itinerary);
    assert.equal(result.legs[0]!.status, "live");
    assert.deepEqual(leg.board.time, { scheduledMs: at(7200), predictedMs: at(7320), source: "live", observedAtMs: at(7100) });
    assert.equal(leg.alight.time.predictedMs, at(8220));
    assert.equal(leg.intermediate[0]!.time.predictedMs, at(7620));
    assert.equal(leg.track, "7");
    assert.equal(result.itinerary.arrivalMs, at(8220));
    assert.equal(result.itinerary.departureMs, at(7320));
  });

  for (const agency of ["path", "njt-hblr"] as const) it(`${agency} estimates do not propagate downstream`, () => {
    const { saved, ctx } = setup();
    ctx.network.routes[0]!.agency = agency;
    ctx.network.routes[0]!.mode = agency === "path" ? "subway" : "lightrail";
    ride(saved).agency = agency; ride(saved).mode = ctx.network.routes[0]!.mode;
    ctx.overrides = [update([{ stopId: "path:origin", departureMs: at(7320) }], { source: "live-estimate", propagate: false })];
    const result = track(saved, ctx), leg = ride(result.itinerary);
    assert.equal(result.legs[0]!.status, "live-estimate");
    assert.equal(leg.board.time.source, "live-estimate");
    assert.deepEqual(leg.alight.time, { scheduledMs: at(8100), source: "scheduled" });
    assert.equal(leg.intermediate[0]!.time.predictedMs, undefined);
  });

  it("keeps a canceled leg and restores scheduled times even when saved with predictions", () => {
    const { saved, ctx } = setup();
    ride(saved).board.time = { scheduledMs: at(7200), predictedMs: at(7320), source: "live", observedAtMs: at(7100) };
    ctx.overrides = [update([], { canceled: true })];
    const result = track(saved, ctx);
    assert.deepEqual(result.legs, [{ status: "canceled", matchedBy: "trip" }]);
    assert.equal(result.itinerary.legs.length, 1); // Must fail if cancellation drops the ride.
    assert.equal(ride(result.itinerary).tripId, "path:trip-0");
    assert.deepEqual(ride(result.itinerary).board.time, { scheduledMs: at(7200), source: "scheduled" });
  });

  for (const end of ["board", "alight"] as const) it(`reports a skipped ${end} with its scheduled event`, () => {
    const { saved, ctx } = setup();
    const event = ride(saved)[end];
    ctx.overrides = [update([{ stopId: event.stopId, stopSequence: event.stopSequence, skipped: true }])];
    const result = track(saved, ctx);
    assert.deepEqual(result.legs[0], { status: "skipped-stop", matchedBy: "trip", skipped: { board: end === "board", alight: end === "alight" } });
    assert.deepEqual(ride(result.itinerary)[end].time, event.time);
  });

  it("keeps skipped endpoints when the overlay drops the whole two-stop trip", () => {
    const base = fiveMinute(), saved = planOn(base).itineraries[0]!;
    const result = track(saved, { network: foldRules(base), days: new Map(base.days.map((day) => [day.date, day])), overrides: [update([{ stopId: "path:change", skipped: true }])] });
    assert.equal(result.legs[0]!.status, "skipped-stop");
    assert.equal(result.itinerary.legs.length, 3);
  });

  for (const [delay, state] of [[0, "ok"], [120, "at-risk"], [240, "likely-missed"]] as const) it(`re-times a ${state} connection against the saved requirement`, () => {
    const base = fiveMinute(), saved = planOn(base).itineraries[0]!;
    const transfer = saved.legs[1]!;
    assert.equal(transfer.kind, "transfer");
    if (transfer.kind !== "transfer") throw new Error("missing transfer");
    transfer.walkSec = 120; transfer.requiredSec = 300; transfer.rule = "saved-rule";
    const result = track(saved, { network: foldRules(base), days: new Map(base.days.map((day) => [day.date, day])), overrides: [update([{ stopId: "path:change", arrivalMs: at(8100 + delay) }])] });
    assert.deepEqual(result.connections, [{ leg: 1, availableSec: 300 - delay, requiredSec: 300, state }]);
    assert.equal(result.itinerary.minSpareSec, 0 - delay);
    assert.equal(result.legs[1], null);
  });

  it("matches a changed trip id by train number without replacing the saved identity", () => {
    const { saved, ctx, day } = setup();
    day.trips[0]!.id = "path:new-generation-id";
    ctx.overrides = [update([{ stopId: "path:origin", departureMs: at(7320) }], { tripId: day.trips[0]!.id })];
    const result = track(saved, ctx);
    assert.deepEqual(result.legs, [{ status: "live", matchedBy: "train-number" }]);
    assert.equal(ride(result.itinerary).board.time.predictedMs, at(7320));
  });

  it("rejects ambiguous train-number fallback", () => {
    const { saved, ctx, day } = setup();
    day.trips[0]!.id = "path:changed";
    addTrip(day, [0, 1, 2], [7200, 7500, 8100], undefined, "path:duplicate");
    day.trips[1]!.trainNumber = "1234";
    const result = track(saved, ctx);
    assert.deepEqual(result.legs, [{ status: "not-in-timetable" }]);
    assert.deepEqual(ride(result.itinerary), ride(saved));
  });

  for (const offset of [-61, -60, 60, 61]) it(`limits train-number fallback to 60 seconds (${offset}s)`, () => {
    const { saved, ctx, day } = setup();
    day.trips[0]!.id = "path:changed";
    day.patterns[0]!.departures[0] = 7200 + offset;
    day.patterns[0]!.arrivals[0] = 7200 + offset;
    const result = track(saved, ctx);
    assert.equal(result.legs[0]!.status, Math.abs(offset) <= 60 ? "scheduled" : "not-in-timetable");
    assert.equal(result.legs[0]!.matchedBy, Math.abs(offset) <= 60 ? "train-number" : undefined);
  });

  it("does not reuse a train number on another route", () => {
    const { saved, ctx, day } = setup();
    day.trips[0]!.id = "path:changed";
    ctx.network.routes[0]!.id = "path:other-route";
    assert.equal(track(saved, ctx).legs[0]!.status, "not-in-timetable");
  });

  it("does not invent downstream predictions when an estimate conflicts with schedule", () => {
    const { saved, ctx } = setup();
    ctx.overrides = [update([{ stopId: "path:origin", departureMs: at(8220) }], { source: "live-estimate", propagate: false })];
    const result = track(saved, ctx);
    assert.equal(result.legs[0]!.status, "scheduled");
    assert.deepEqual(result.itinerary, saved);
  });

  it("returns an unmatched saved leg unchanged, including its last live data", () => {
    const { saved, ctx } = setup();
    ride(saved).board.time = { scheduledMs: at(7200), predictedMs: at(7320), source: "live", observedAtMs: at(7100) };
    ctx.days.clear();
    const result = track(saved, ctx);
    assert.deepEqual(result.itinerary.legs[0], saved.legs[0]);
    assert.equal(result.legs[0]!.status, "not-in-timetable");
  });

  it("uses stop_sequence to distinguish repeated stops", () => {
    const { saved, ctx, day } = setup();
    day.patterns = []; day.trips = [];
    addTrip(day, [0, 1, 0, 2], [7200, 7500, 7800, 8100]);
    ride(saved).board.stopSequence = 3; ride(saved).board.time.scheduledMs = at(7800);
    ride(saved).alight.stopSequence = 4;
    ctx.overrides = [update([{ stopId: "path:origin", stopSequence: 3, departureMs: at(7860) }])];
    const result = track(saved, ctx);
    assert.equal(ride(result.itinerary).board.time.predictedMs, at(7860));
  });

  it("tracks GTFS times beyond 24:00 on the previous service date", () => {
    const { saved, ctx } = setup(date, [87000, 87300, 87900]);
    ctx.days.set("20261014", timetable("20261014"));
    const result = track(saved, ctx);
    assert.equal(ride(result.itinerary).serviceDate, date);
    assert.equal(result.itinerary.departureMs, at(87000));
    assert.equal(result.itinerary.arrivalMs, at(87900));
  });

  it("uses NY noon-minus-12 origins across the fall-back night 2026-11-01", () => {
    const { saved, ctx } = setup("20261101", [3600, 5400, 7200]);
    assert.equal(new Date(at(3600, "20261101")).toISOString(), "2026-11-01T06:00:00.000Z");
    ctx.days.set("20261031", timetable("20261031"));
    ctx.overrides = [update([{ stopId: "path:origin", departureMs: at(3720, "20261101") }], { serviceDate: "20261101" })];
    const result = track(saved, ctx);
    assert.equal(result.itinerary.arrivalMs, at(7320, "20261101"));
  });

  for (const dst of [false, true]) it(`tracks adjacent service dates with a ${dst ? "25" : "24"}-hour origin shift`, () => {
    const base = crossDate(dst), saved = planOn(base).itineraries[0]!;
    assert.ok(saved);
    const first = ride(saved), last = ride(saved, 2);
    assert.notEqual(first.serviceDate, last.serviceDate);
    const result = track(saved, { network: foldRules(base), days: new Map(base.days.map((day) => [day.date, day])), overrides: [update([{ stopId: first.board.stopId, departureMs: first.board.time.scheduledMs + 60_000 }], { tripId: first.tripId, serviceDate: first.serviceDate })] });
    assert.equal(ride(result.itinerary).alight.time.predictedMs, first.alight.time.scheduledMs + 60_000);
    assert.equal(result.itinerary.arrivalMs, saved.arrivalMs);
    assert.equal(result.connections[0]!.availableSec, 240);
  });

  for (const field of ["agency", "mode", "headsign"] as const) it(`rejects non-rail ${field}`, () => {
    const { saved, ctx } = setup();
    Object.assign(ride(saved), { [field]: field === "headsign" ? "Replacement bus" : "bus" });
    assert.throws(() => track(saved, ctx), /non-rail/);
  });
});

describe("Find another way from the ride the rider is on (C32 J1)", () => {
  // fiveMinute(): the rider's ride reaches the change stop at 02:15; trains leave it at 02:18 and 02:20.
  it("searches from the ride's boarding stop at its departure, so changes keep the minimum", () => {
    const ctx = fiveMinute();
    const saved = planOn(ctx).itineraries[0]!;
    const onBoard = ride(saved);
    const answers = planOn(ctx, { originStops: [onBoard.board.stopId], departAfterMs: onBoard.board.time.scheduledMs, windowSec: 60 }).itineraries
      .filter((it) => continuesRide(it, onBoard, { nowMs: at(7800) }));
    assert.ok(answers.length > 0);
    for (const it of answers) {
      assert.equal(ride(it).tripId, onBoard.tripId);
      assert.notEqual(ride(it, 2).board.time.scheduledMs, at(8280), "the 02:18 train is only 3 min after arrival");
    }
  });

  it("keeps only the rider's own train, not passed yet, or getting off where they did", () => {
    const { saved } = setup();
    const onBoard = ride(saved);
    assert.equal(continuesRide(saved, onBoard, { nowMs: at(7300) }), true);
    assert.equal(continuesRide(saved, onBoard, { nowMs: at(8200) }), false, "the train already passed that stop");
    assert.equal(continuesRide(saved, onBoard, { nowMs: at(8200), alightedAt: onBoard.alight.stopId }), true);
    assert.equal(continuesRide(saved, onBoard, { nowMs: at(7300), alightedAt: onBoard.board.stopId }), false);
    const other = structuredClone(saved);
    ride(other).tripId = "path:another";
    assert.equal(continuesRide(other, onBoard, { nowMs: at(7300) }), false);
  });
});

describe("alerts on a tracked journey (C32 J8)", () => {
  it("drops saved alerts so only current ones are re-attached", () => {
    const { saved, ctx } = setup();
    const withAlert = structuredClone(saved);
    ride(withAlert).alerts = [{ id: "a1", header: "Withdrawn notice" }];
    const result = track(withAlert, ctx);
    assert.equal(ride(result.itinerary).alerts, undefined);
    assert.equal(ride(withAlert).alerts?.length, 1, "saved copy keeps its alert");
  });
});
