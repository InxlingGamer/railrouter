import assert from "node:assert/strict";
import { describe, it } from "vitest";
import type { Itinerary, StopEvent, TransitLeg } from "@railrouter/core";
import {
  clearJourney, createJourney, finalArrivalMs, isExpired, loadJourney, markBoarded, markMissed,
  parseJourney, saveJourney, shouldAutoOpen, subscribeJourney, undo, withLiveSnapshot,
} from "./journey";
import {
  JOURNEY_END_AFTER_MS, JOURNEY_HISTORY_MAX, JOURNEY_KEY, JOURNEY_MAX_CHARS,
  type JourneyLiveSnapshot, type SavedJourneyV1,
} from "./journey-types";

// Synthetic in-memory inputs; never imported by production code.
const start = Date.parse("2026-10-20T08:21:00-04:00");
function sample(): SavedJourneyV1 {
  const event = (stopId: string, stopName: string, offset: number, stopSequence: number): StopEvent => ({
    stopId, stopName, stopSequence, time: { scheduledMs: start + offset * 60_000, source: "scheduled" },
  });
  const ride = (i: number, from: string, to: string, dep: number, arr: number): TransitLeg => ({
    kind: "transit", agency: i === 0 ? "njt-hblr" : i === 1 ? "path" : "lirr", mode: i === 0 ? "lightrail" : "rail",
    routeId: `route:${i}`, routeName: "Rail", routeColor: "000000", tripId: `trip:${i}`, serviceDate: "20261020",
    headsign: to, trainNumber: "2614", board: event(from, from, dep, 1), alight: event(to, to, arr, 3), intermediate: [],
  });
  const a = ride(0, "Origin", "Hoboken", 0, 10);
  const b = ride(1, "Hoboken", "33rd St", 20, 40);
  const c = ride(2, "Penn", "Bellmore", 57, 102);
  const itinerary: Itinerary = {
    key: "synthetic-journey", departureMs: start, arrivalMs: start + 102 * 60_000,
    transfers: 2, walkSec: 600, minSpareSec: 120, labels: [],
    legs: [a, { kind: "transfer", fromStopId: "Hoboken", toStopId: "Hoboken", fromStopName: "Hoboken", toStopName: "Hoboken", walkSec: 0, requiredSec: 300, availableSec: 600, rule: "floor" },
      b, { kind: "transfer", fromStopId: "33rd St", toStopId: "Penn", fromStopName: "33rd St", toStopName: "Penn", walkSec: 600, requiredSec: 900, availableSec: 1020, rule: "path-33st-ny-penn" }, c],
  };
  return createJourney({ generation: "generation-1", from: { id: "origin", name: "Origin" }, to: { id: "bellmore", name: "Bellmore" },
    settings: { walkExtraMin: 2, maxTransfers: 4, maxWalkMin: 15 }, itinerary }, start - 60_000, () => "journey-id");
}

function memoryStore(): Storage {
  const data = new Map<string, string>();
  return { get length() { return data.size; }, clear: () => data.clear(), getItem: (key) => data.get(key) ?? null,
    key: (i) => [...data.keys()][i] ?? null, removeItem: (key) => { data.delete(key); }, setItem: (key, value) => { data.set(key, value); } };
}

function snapshot(journey = sample()): JourneyLiveSnapshot {
  return { atMs: start, live: [{ feed: "path", ok: true, stale: false, matched: 1, observedAtMs: start }], result: {
    itinerary: structuredClone(journey.itinerary), legs: [{ status: "scheduled" }, null, { status: "live" }, null, { status: "scheduled" }],
    connections: [{ leg: 1, availableSec: 600, requiredSec: 300, state: "ok" }, { leg: 3, availableSec: 1020, requiredSec: 900, state: "ok" }],
  } };
}

describe("saved journey", () => {
  it("round-trips the complete journey, settings, fare and live snapshot", () => {
    let journey = sample();
    journey.fare = { currency: "USD", knownCents: 300, totalCents: null, complete: false, excluded: ["njt-hblr"], asOf: { path: "2026-10-20" },
      parts: [{ agency: "path", legs: [2], fromStopId: "Hoboken", toStopId: "33rd St", cents: 300, peak: false },
        { agency: "lirr", legs: [4], fromStopId: "Penn", toStopId: "Bellmore", cents: null, reason: "not-listed" }] };
    journey = withLiveSnapshot(markBoarded(journey, 0, start), snapshot());
    const store = memoryStore();
    assert.equal(saveJourney(journey, store), true);
    assert.deepEqual(loadJourney(start, store), { journey, storageAvailable: true });
    clearJourney(store);
    assert.deepEqual(loadJourney(start, store), { storageAvailable: true });
    assert.deepEqual(parseJourney(null, start), {});
  });

  it("creates an independent saved copy with injectable identity and no search state reference", () => {
    const original = sample();
    const { generation, from, to, settings, itinerary } = original;
    const created = createJourney({ generation, from, to, settings, itinerary }, start, () => "another-id");
    original.itinerary.legs.splice(0);
    original.settings.walkExtraMin = 15;
    assert.equal(created.itinerary.legs.length, 5);
    assert.equal(created.settings.walkExtraMin, 2);
    assert.equal(created.startedAtMs, start);
    assert.equal(created.id, "another-id");
    assert.notEqual(createJourney({ generation, from, to, settings, itinerary: created.itinerary }, start).id, "another-id");
  });

  const invalidCases: [string, (v: any) => void][] = [
    ["missing id", (v) => { delete v.id; }], ["empty name", (v) => { v.to.name = " "; }],
    ["wrong version", (v) => { v.v = 2; }], ["missing generation", (v) => { delete v.generation; }],
    ["NaN", (v) => { v.startedAtMs = NaN; }], ["infinite settings", (v) => { v.settings.maxTransfers = Infinity; }],
    ["walk extra range", (v) => { v.settings.walkExtraMin = 16; }], ["fractional setting", (v) => { v.settings.maxTransfers = 1.5; }],
    ["transfer limit", (v) => { v.settings.maxTransfers = 5; }], ["walk lower bound", (v) => { v.settings.maxWalkMin = 2; }],
    ["walk upper bound", (v) => { v.settings.maxWalkMin = 16; }],
    ["non-rail agency", (v) => { v.itinerary.legs[0].agency = "bus"; }], ["non-rail mode", (v) => { v.itinerary.legs[0].mode = "bus"; }],
    ["replacement bus", (v) => { v.itinerary.legs[0].headsign = "Hoboken (Bus)"; }],
    ["empty legs", (v) => { v.itinerary.legs = []; }], ["transfer first", (v) => { v.itinerary.legs.unshift(v.itinerary.legs[1]); }],
    ["two rides in a row", (v) => { v.itinerary.legs[1] = v.itinerary.legs[0]; }], ["transfer last", (v) => { v.itinerary.legs.pop(); }],
    ["bad serviceDate format", (v) => { v.itinerary.legs[0].serviceDate = "2026-10-20"; }],
    ["impossible serviceDate", (v) => { v.itinerary.legs[0].serviceDate = "20260230"; }],
    ["missing route id", (v) => { delete v.itinerary.legs[0].routeId; }],
    ["non-finite time", (v) => { v.itinerary.legs[0].board.time.scheduledMs = Infinity; }],
    ["bad source", (v) => { v.itinerary.legs[0].board.time.source = "guessed"; }],
    ["bad prediction", (v) => { v.itinerary.legs[0].board.time.predictedMs = "08:21"; }],
    ["bad observation", (v) => { v.itinerary.legs[0].board.time.observedAtMs = null; }],
    ["backwards ride", (v) => { v.itinerary.legs[0].alight.time.scheduledMs = start - 1; }],
    ["backwards effective ride", (v) => { v.itinerary.legs[0].board.time.predictedMs = start + 20 * 60_000; }],
    ["intermediate order", (v) => { v.itinerary.legs[0].intermediate = [{ ...v.itinerary.legs[0].alight, stopSequence: 2, time: { scheduledMs: start + 15 * 60_000, source: "scheduled" } }]; }],
    ["bad stop sequence", (v) => { v.itinerary.legs[0].alight.stopSequence = 1; }],
    ["negative walk", (v) => { v.itinerary.legs[1].walkSec = -1; }], ["negative requirement", (v) => { v.itinerary.legs[1].requiredSec = -1; }],
    ["wrong transfer endpoint", (v) => { v.itinerary.legs[1].fromStopId = "elsewhere"; }],
    ["bad aggregate time", (v) => { v.itinerary.arrivalMs = null; }],
    ["bad label", (v) => { v.itinerary.labels = ["best"]; }], ["missing intermediate list", (v) => { delete v.itinerary.legs[0].intermediate; }],
    ["bad alert", (v) => { v.itinerary.legs[0].alerts = [{ id: "alert", header: 1 }]; }],
    ["boarded transfer", (v) => { v.progress.boarded = [1]; }], ["boarded out of range", (v) => { v.progress.boarded = [99]; }],
    ["duplicate boarded", (v) => { v.progress.boarded = [0, 0]; }], ["unsorted boarded", (v) => { v.progress.boarded = [4, 0]; }],
    ["missed transfer", (v) => { v.progress.missed = 1; }], ["inconsistent corrections", (v) => { v.progress.boarded = [4]; v.progress.missed = 2; }],
    ["missing history", (v) => { delete v.progress.history; }],
    ["invalid history", (v) => { v.progress.history = [{ kind: "boarded", leg: 0, atMs: start, prev: { boarded: [1] } }]; }],
    ["bad action kind", (v) => { v.progress.history = [{ kind: "arrived", leg: 0, atMs: start, prev: { boarded: [] } }]; }],
    ["bad action time", (v) => { v.progress.history = [{ kind: "boarded", leg: 0, atMs: NaN, prev: { boarded: [] } }]; }],
    ["unbounded history", (v) => { v.progress.history = Array.from({ length: JOURNEY_HISTORY_MAX + 1 }, () => ({ kind: "boarded", leg: 0, atMs: start, prev: { boarded: [] } })); }],
    ["bad fare", (v) => { v.fare = { currency: "USD" }; }], ["bad ended time", (v) => { v.endedAtMs = "today"; }],
  ];
  for (const [name, mutate] of invalidCases) it(`removes ${name} with the exact restore notice`, () => {
    const v = structuredClone(sample());
    mutate(v);
    const store = memoryStore();
    store.setItem(JOURNEY_KEY, JSON.stringify(v));
    assert.deepEqual(loadJourney(start, store), { notice: "Your saved journey couldn't be restored.", storageAvailable: true });
    assert.equal(store.getItem(JOURNEY_KEY), null);
  });

  for (const raw of ["{", "null", "[]", "", "x".repeat(JOURNEY_MAX_CHARS + 1)]) it(`rejects corrupt or oversized JSON (${raw.length} chars)`, () => {
    const store = memoryStore();
    store.setItem(JOURNEY_KEY, raw);
    assert.deepEqual(loadJourney(start, store), { notice: "Your saved journey couldn't be restored.", storageAvailable: true });
    assert.equal(store.getItem(JOURNEY_KEY), null);
  });

  it("accepts the exact size cap and refuses oversized writes", () => {
    const journey = sample();
    const v = { ...journey, padding: "" };
    v.padding = "x".repeat(JOURNEY_MAX_CHARS - JSON.stringify(v).length);
    assert.equal(JSON.stringify(v).length, JOURNEY_MAX_CHARS);
    assert.ok(parseJourney(JSON.stringify(v), start).journey);
    const store = memoryStore();
    assert.equal(saveJourney({ ...v, padding: v.padding + "x" } as SavedJourneyV1, store), false);
    assert.equal(store.length, 0);
  });

  it("keeps a ride whose station-countdown estimate is later than the next stop's timetable", () => {
    const journey = sample();
    const ride = journey.itinerary.legs[2] as TransitLeg;
    ride.intermediate = [{ stopId: "Newport", stopName: "Newport", stopSequence: 2, time: { scheduledMs: start + 25 * 60_000, source: "scheduled" } }];
    ride.board.time = { ...ride.board.time, predictedMs: start + 27 * 60_000, source: "live-estimate", observedAtMs: start };
    assert.equal(parseJourney(JSON.stringify(journey), start).journey?.id, "journey-id");
    // ...but a ride that would arrive before it leaves is still refused.
    ride.alight.time = { ...ride.alight.time, predictedMs: start + 26 * 60_000, source: "live", observedAtMs: start };
    assert.equal(parseJourney(JSON.stringify(journey), start).notice, "Your saved journey couldn't be restored.");
  });

  it("round-trips the core Infinity sentinel on a direct ride", () => {
    const journey = sample();
    const first = journey.itinerary.legs[0] as TransitLeg;
    journey.itinerary = { ...journey.itinerary, legs: [first], arrivalMs: first.alight.time.scheduledMs, transfers: 0, walkSec: 0, minSpareSec: Infinity };
    const store = memoryStore();
    assert.equal(saveJourney(journey, store), true);
    assert.deepEqual(loadJourney(start, store).journey, journey);
  });

  for (const [name, mutate] of [
    ["bad status", (s: any) => { s.result.legs[0].status = "imaginary"; }],
    ["bad feed", (s: any) => { s.live[0].ok = "yes"; }],
    ["bad connection", (s: any) => { s.result.connections[0].requiredSec = 0; }],
    ["different journey", (s: any) => { s.result.itinerary.legs[0].tripId = "different"; }],
    ["bad time", (s: any) => { s.atMs = NaN; }],
    ["bad itinerary", (s: any) => { s.result.itinerary.legs[0].mode = "bus"; }],
    ["missing legs", (s: any) => { s.result.legs.pop(); }],
    ["bad skipped status", (s: any) => { s.result.legs[0] = { status: "skipped-stop" }; }],
  ] as const) it(`drops only lastLive for ${name}`, () => {
    const journey = sample();
    const s = snapshot();
    mutate(s);
    const raw = JSON.stringify({ ...journey, lastLive: s });
    assert.deepEqual(parseJourney(raw, start), { journey });
    assert.equal(withLiveSnapshot(journey, s), journey);
  });

  it("clones a valid live snapshot without modifying the saved itinerary", () => {
    const journey = sample();
    const s = snapshot();
    const alight = (s.result.itinerary.legs[4] as TransitLeg).alight.time;
    alight.predictedMs = alight.scheduledMs + 15 * 60_000;
    alight.source = "live";
    const updated = withLiveSnapshot(journey, s);
    alight.predictedMs += 60_000;
    assert.equal(finalArrivalMs(updated), journey.itinerary.arrivalMs + 15 * 60_000);
    assert.equal(journey.lastLive, undefined);
    assert.equal((journey.itinerary.legs[4] as TransitLeg).alight.time.predictedMs, undefined);
  });

  it("guards blocked, missing and full storage including property access and failed cleanup", () => {
    const store = memoryStore();
    const blocked = { ...store, getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("blocked"); } };
    assert.deepEqual(loadJourney(start, blocked), { storageAvailable: false });
    assert.equal(saveJourney(sample(), blocked), false);
    assert.doesNotThrow(() => clearJourney(blocked));
    assert.deepEqual(loadJourney(start, { ...blocked, getItem: () => "{" }), { notice: "Your saved journey couldn't be restored.", storageAvailable: false });
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    try {
      Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => { throw new Error("disabled"); } });
      assert.deepEqual(loadJourney(start), { storageAvailable: false });
      assert.equal(saveJourney(sample()), false);
      assert.doesNotThrow(() => clearJourney());
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: undefined });
      assert.deepEqual(loadJourney(start), { storageAvailable: false });
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
      assert.equal(saveJourney(sample()), true);
      assert.ok(loadJourney(start).journey);
      clearJourney();
      assert.equal(store.length, 0);
    } finally {
      if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  it("expires strictly beyond final arrival + 3 h, including an earlier-day leftover", () => {
    const journey = sample();
    const boundary = finalArrivalMs(journey) + JOURNEY_END_AFTER_MS;
    assert.equal(isExpired(journey, boundary), false);
    assert.equal(isExpired(journey, boundary + 1), true);
    assert.ok(parseJourney(JSON.stringify(journey), boundary).journey);
    const store = memoryStore();
    saveJourney(journey, store);
    assert.deepEqual(loadJourney(boundary + 1, store), { notice: "Your journey to Bellmore has ended.", storageAvailable: true });
    assert.equal(store.length, 0);
    assert.equal(parseJourney(JSON.stringify(journey), start + 86400_000).notice, "Your journey to Bellmore has ended.");
    assert.equal(parseJourney(JSON.stringify({ ...journey, endedAtMs: start }), start).journey, undefined);
  });

  it("uses a later live arrival for expiry and auto-open, with inclusive window edges", () => {
    const journey = sample();
    const s = snapshot();
    const last = (s.result.itinerary.legs[4] as TransitLeg).alight.time;
    last.predictedMs = last.scheduledMs + 60 * 60_000;
    last.source = "live";
    const first = (s.result.itinerary.legs[0] as TransitLeg).board.time;
    first.predictedMs = first.scheduledMs + 60_000;
    const updated = withLiveSnapshot(journey, s);
    assert.equal(isExpired(updated, journey.itinerary.arrivalMs + JOURNEY_END_AFTER_MS + 1), false);
    assert.equal(isExpired(updated, last.predictedMs + JOURNEY_END_AFTER_MS), false);
    assert.equal(isExpired(updated, last.predictedMs + JOURNEY_END_AFTER_MS + 1), true);
    const openAt = first.predictedMs - 30 * 60_000;
    assert.equal(shouldAutoOpen(updated, openAt - 1), false);
    assert.equal(shouldAutoOpen(updated, openAt), true);
    assert.equal(shouldAutoOpen(updated, last.predictedMs), true);
    assert.equal(shouldAutoOpen(updated, last.predictedMs + 1), false);
    assert.equal(shouldAutoOpen({ ...updated, endedAtMs: start }, start), false);
  });

  it("applies immutable boarded/missed corrections and restores every previous state with Undo", () => {
    const initial = sample();
    const first = markBoarded(initial, 0, start);
    const last = markBoarded(first, 4, start + 1);
    const missed = markMissed(last, 2, start + 2);
    assert.deepEqual(initial.progress, { boarded: [], history: [] });
    assert.deepEqual(last.progress.boarded, [0, 4]);
    assert.deepEqual(missed.progress.boarded, [0]);
    assert.equal(missed.progress.missed, 2);
    assert.deepEqual(undo(missed), last);
    assert.deepEqual(undo(undo(undo(missed))), initial);
    assert.equal(undo(initial), initial);
    const earlier = markBoarded(missed, 0, start + 3);
    assert.deepEqual(earlier.progress.boarded, [0]);
    assert.equal(earlier.progress.missed, 2);
    assert.equal(markBoarded(missed, 2, start + 3).progress.missed, undefined);
    assert.equal(markBoarded(missed, 4, start + 3).progress.missed, undefined);
    assert.equal(markMissed(last, 4, start).progress.boarded.includes(4), false);
    for (const invalid of [-1, 1, 99, NaN, 0.5]) {
      assert.equal(markBoarded(initial, invalid, start), initial);
      assert.equal(markMissed(initial, invalid, start), initial);
    }
    assert.equal(markBoarded(initial, 0, NaN), initial);
  });

  it("bounds history to 20 and preserves exact undo snapshots without aliases", () => {
    let journey = sample();
    for (let i = 0; i < JOURNEY_HISTORY_MAX + 5; i++) journey = i % 2 ? markMissed(journey, 2, start + i) : markBoarded(journey, 2, start + i);
    assert.equal(journey.progress.history.length, JOURNEY_HISTORY_MAX);
    assert.equal(journey.progress.history[0]!.atMs, start + 5);
    const restored = undo(journey);
    restored.progress.boarded.push(4);
    assert.notDeepEqual(restored.progress.boarded, journey.progress.history.at(-1)!.prev.boarded);
    assert.ok(parseJourney(JSON.stringify(journey), start).journey);
  });

  it("subscribes only to the journey key, forwards writes/removal and unsubscribes", () => {
    const target = new EventTarget();
    const received: (string | null)[] = [];
    const stop = subscribeJourney((raw) => received.push(raw), target as unknown as Window);
    const send = (key: string | null, newValue: string | null) => target.dispatchEvent(Object.assign(new Event("storage"), { key, newValue }));
    send("rr-settings", "ignore"); send(null, null); send(JOURNEY_KEY, "replacement"); send(JOURNEY_KEY, null);
    assert.deepEqual(received, ["replacement", null]);
    stop(); send(JOURNEY_KEY, "ignored");
    assert.deepEqual(received, ["replacement", null]);
    assert.doesNotThrow(() => subscribeJourney(() => {})());
  });
});

describe("saved journey edge cases from review C32", () => {
  it("refuses a fare part that covers no ride (J5)", () => {
    const journey = sample();
    journey.fare = { currency: "USD", parts: [{ agency: "path", legs: [], fromStopId: "Hoboken", toStopId: "33rd St", cents: 325 }], knownCents: 325, totalCents: 325, complete: true, excluded: [], asOf: {} };
    assert.equal(parseJourney(JSON.stringify(journey), start).notice, "Your saved journey couldn't be restored.");
  });

  it("keeps a live copy whose ride no longer stops at a skipped intermediate stop (J6)", () => {
    const journey = sample();
    const ride = journey.itinerary.legs[2] as TransitLeg;
    ride.intermediate = [{ stopId: "Newport", stopName: "Newport", stopSequence: 2, time: { scheduledMs: start + 25 * 60_000, source: "scheduled" } }];
    const live = snapshot(journey);
    (live.result.itinerary.legs[2] as TransitLeg).intermediate = [];
    const saved = withLiveSnapshot(journey, live);
    assert.equal((saved.lastLive?.result.itinerary.legs[2] as TransitLeg | undefined)?.intermediate.length, 0);
    // A stop the saved ride never had is still refused.
    (live.result.itinerary.legs[2] as TransitLeg).intermediate = [{ stopId: "Elsewhere", stopName: "Elsewhere", stopSequence: 2, time: { scheduledMs: start + 25 * 60_000, source: "scheduled" } }];
    assert.equal(withLiveSnapshot(journey, live).lastLive, undefined);
  });
});
