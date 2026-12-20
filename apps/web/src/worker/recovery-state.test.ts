import assert from "node:assert/strict";
import { it } from "vitest";
import { fromServiceSeconds, type ServiceDayTimetable } from "@railrouter/core";
import { RecoveryState } from "./recovery-state";

it("extends scheduled-end knowledge for new dates and expires controls only at trip end plus 30 minutes", () => {
  // Synthetic, overlapping service days with an after-midnight trip.
  const day = (date: string): ServiceDayTimetable => ({
    date, networkVersion: "test", trips: [{ id: "njt-rail:night", route: 0, headsign: "", trainNumber: "1", directionId: 0 }],
    patterns: [{ route: 0, stops: Int32Array.of(0, 1), sequences: Int32Array.of(1, 2), flags: new Uint8Array(2), trips: Int32Array.of(0), arrivals: Int32Array.of(87840, 88680), departures: Int32Array.of(87840, 88680) }],
  });
  const state = new RecoveryState();
  const first = day("20261013"), next = day("20261014");
  const now = fromServiceSeconds(first.date, 85200);
  state.addTimetables([first], now);
  const update = (serviceDate: string, observedAtMs: number) => ({ feed: "njt-rail" as const, tripId: "njt-rail:night", serviceDate, status: "canceled" as const, stops: [], observedAtMs });
  state.apply({ feed: "njt-rail", observedAtMs: now, updates: [update(first.date, now)] }, now);
  state.addTimetables([next], now);
  state.apply({ feed: "njt-rail", observedAtMs: now + 1000, updates: [update(next.date, now + 1000)] }, now + 1000);
  assert.equal(state.getUpdates(now + 300_001).length, 2);
  const expiry = fromServiceSeconds(first.date, 88680) + 1_800_000;
  assert.equal(state.getUpdates(expiry).length, 2);
  assert.deepEqual(state.getUpdates(expiry + 1).map((u) => u.serviceDate), [next.date]);
});
