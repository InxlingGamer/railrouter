import { fromServiceSeconds, type ServiceDayTimetable } from "@railrouter/core";
import { RealtimeState, type RealtimeSnapshot, type RealtimeTripUpdate } from "@railrouter/realtime";

/** Feed-local lifecycle states retain each service date independently of the loaded search days. */
export class RecoveryState {
  private readonly days = new Map<string, { state: RealtimeState; untilMs: number }>();
  private observedAtMs = -Infinity;

  addTimetables(timetables: readonly ServiceDayTimetable[], nowMs: number): void {
    for (const [date, day] of this.days) if (nowMs > day.untilMs) this.days.delete(date);
    for (const tt of timetables) {
      if (this.days.has(tt.date)) continue;
      let end = -Infinity;
      for (const p of tt.patterns) for (let row = 0; row < p.trips.length; row++) {
        const last = (row + 1) * p.stops.length - 1;
        end = Math.max(end, fromServiceSeconds(tt.date, Math.max(p.arrivals[last]!, p.departures[last]!)));
      }
      const untilMs = end + 1_800_000;
      if (nowMs <= untilMs) this.days.set(tt.date, { state: new RealtimeState([tt]), untilMs });
    }
  }

  apply(snapshot: RealtimeSnapshot, nowMs: number): void {
    if (snapshot.observedAtMs < this.observedAtMs) return;
    for (const day of this.days.values()) day.state.apply({ ...snapshot, updates: snapshot.updates.filter((u) => this.days.get(u.serviceDate) === day) }, nowMs);
    this.observedAtMs = snapshot.observedAtMs;
  }

  isStale(_feed: RealtimeTripUpdate["feed"], nowMs: number): boolean {
    return nowMs - this.observedAtMs > 90_000;
  }

  getUpdates(nowMs: number): RealtimeTripUpdate[] {
    const out: RealtimeTripUpdate[] = [];
    for (const [date, day] of this.days) {
      if (nowMs > day.untilMs) this.days.delete(date);
      else out.push(...day.state.getUpdates(nowMs));
    }
    return out;
  }
}
