import { fromServiceSeconds, type ServiceDayTimetable } from "@railrouter/core";
import type { RealtimeTripUpdate } from "./model.ts";
export interface RealtimeSnapshot { feed: RealtimeTripUpdate["feed"]; observedAtMs: number; updates: readonly RealtimeTripUpdate[] }
const key = (u: Pick<RealtimeTripUpdate, "feed" | "tripId" | "serviceDate">): string => `${u.feed}|${u.tripId}|${u.serviceDate}`;
/** Feed omissions do not supersede cancellations. Explicit newer updates of an instance do. */
export class RealtimeState {
  private readonly ends = new Map<string, number>();
  private readonly entries = new Map<string, RealtimeTripUpdate>();
  private readonly watermarks = new Map<RealtimeTripUpdate["feed"], number>();
  constructor(timetables: readonly ServiceDayTimetable[]) {
    for (const tt of timetables) for (const p of tt.patterns) for (let row = 0; row < p.trips.length; row++) {
      const trip = tt.trips[p.trips[row]!]!, feed = trip.id.split(":")[0];
      if (feed !== "lirr" && feed !== "subway" && feed !== "njt-rail") continue;
      const end = (row + 1) * p.stops.length - 1;
      this.ends.set(key({ feed, tripId: trip.id, serviceDate: tt.date }), fromServiceSeconds(tt.date, Math.max(p.arrivals[end]!, p.departures[end]!)));
    }
  }
  apply(snapshot: RealtimeSnapshot, nowMs: number): void {
    if (!Number.isFinite(nowMs) || !Number.isSafeInteger(snapshot.observedAtMs)) throw new Error("Invalid snapshot clock");
    if (snapshot.observedAtMs < (this.watermarks.get(snapshot.feed) ?? -Infinity)) { this.prune(nowMs); return; }
    // Validate all input before mutating state.
    for (const u of snapshot.updates) {
      if (u.feed !== snapshot.feed || u.observedAtMs !== snapshot.observedAtMs) throw new Error("Snapshot feed/timestamp mismatch");
      if ((u.status === "canceled" || u.stops.some(s => s.skipped)) && !this.ends.has(key(u))) throw new Error("Control update requires static scheduled end");
    }
    this.watermarks.set(snapshot.feed, snapshot.observedAtMs);
    for (const u of snapshot.updates) {
      const old = this.entries.get(key(u));
      if (!old || u.observedAtMs > old.observedAtMs) this.entries.set(key(u), structuredClone(u));
    }
    this.prune(nowMs);
  }
  isStale(feed: RealtimeTripUpdate["feed"], nowMs: number): boolean { return nowMs - (this.watermarks.get(feed) ?? -Infinity) > 90_000; }
  /** Predictions (including tracks) expire at 5 min; controls retain only cancellation/skip data. */
  getUpdates(nowMs: number): RealtimeTripUpdate[] {
    this.prune(nowMs);
    return Array.from(this.entries.values(), u => {
      if (nowMs - u.observedAtMs <= 300_000) return structuredClone(u);
      return { ...u, stops: u.stops.filter(s => s.skipped).map(s => ({ stopId: s.stopId, skipped: true, ...(s.stopSequence !== undefined ? { stopSequence: s.stopSequence } : {}) })) };
    });
  }
  private prune(nowMs: number): void {
    for (const [id, u] of this.entries) {
      const control = u.status === "canceled" || u.stops.some(s => s.skipped);
      if (control ? nowMs > this.ends.get(id)! + 1_800_000 : nowMs - u.observedAtMs > 300_000) this.entries.delete(id);
    }
  }
}
