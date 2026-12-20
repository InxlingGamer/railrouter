import { describe, expect, it } from "vitest";
import { serviceDayOriginMs, type TransitLeg } from "@railrouter/core";
import { addTrip, fiveMinute, network, query, timetable } from "../../verify/test/fixtures/networks.ts";
import type { TripOverride } from "./overlay.ts";
import { planOn } from "./test-helpers.ts";

const D = "20261013";
const at = (sec: number) => serviceDayOriginMs(D) + sec * 1000;
const trips = (legs: { kind: string }[]) => legs.filter((l): l is TransitLeg => l.kind === "transit").map((l) => l.tripId);
const live = (tripId: string, stops: TripOverride["stops"], extra: Partial<TripOverride> = {}): TripOverride => ({
  tripId,
  serviceDate: D,
  stops,
  observedAtMs: at(7000),
  source: "live",
  propagate: true,
  ...extra,
});

/** 2:15 arrival; trains onward at 2:20 and 2:35. */
function withLaterTrain() {
  const ctx = fiveMinute();
  addTrip(ctx.days[0]!, [1, 2], [9300, 9900], undefined, "path:later");
  ctx.days.push(timetable("20261012"), timetable("20261014"));
  return ctx;
}

describe("realtime overlay", () => {
  it("replans when a delay breaks the planned connection", () => {
    const ctx = withLaterTrain();
    expect(trips(planOn(ctx).itineraries[0]!.legs)).toEqual(["path:trip-0", "path:trip-2"]);
    // First train now arrives 2 minutes late (2:17): 2:20 departure leaves only 3 minutes.
    const r = planOn(ctx, {}, [live("path:trip-0", [{ stopId: "path:change", arrivalMs: at(8220) }])]);
    expect(r.rejected).toEqual([]);
    const best = r.itineraries[0]!;
    expect(trips(best.legs)).toEqual(["path:trip-0", "path:later"]);
    const alight = (best.legs[0] as TransitLeg).alight.time;
    expect(alight).toMatchObject({ scheduledMs: at(8100), predictedMs: at(8220), source: "live" });
  });

  it("removes cancelled trains", () => {
    const ctx = withLaterTrain();
    const r = planOn(ctx, {}, [live("path:trip-2", [], { canceled: true })]);
    expect(trips(r.itineraries[0]!.legs)).toEqual(["path:trip-0", "path:later"]);
  });

  it("does not let you board or alight at a skipped stop", () => {
    const ctx = withLaterTrain();
    const r = planOn(ctx, {}, [live("path:trip-0", [{ stopId: "path:change", skipped: true }])]);
    expect(r.itineraries).toEqual([]);
  });

  it("re-sorts trains that overtake after delays (earliest arrival still found)", () => {
    const net = network();
    const day = timetable(D);
    // One pattern, two trips: A at 1000, B at 1300. A gets delayed past B.
    addTrip(day, [0, 2], [1000, 2000], undefined, "path:A");
    addTrip(day, [0, 2], [1300, 2300], undefined, "path:B");
    // Merge into a single pattern like the compiler would.
    const [pa, pb] = day.patterns;
    day.patterns = [{ ...pa!, trips: Int32Array.from([0, 1]), arrivals: Int32Array.from([1000, 2000, 1300, 2300]), departures: Int32Array.from([1000, 2000, 1300, 2300]) }];
    void pb;
    const ctx = { network: net, days: [timetable("20261012"), day, timetable("20261014")], rules: { floorSec: 300, pairRules: [] }, query: query(net, D, 900) };
    const r = planOn(ctx, {}, [live("path:A", [{ stopId: "path:origin", departureMs: at(1600) }, { stopId: "path:destination", arrivalMs: at(2600) }])]);
    expect(r.rejected).toEqual([]);
    expect(trips(r.itineraries[0]!.legs)).toEqual(["path:B"]);
    expect(r.itineraries[0]!.arrivalMs).toBe(at(2300));
  });

  it("does not carry inferred (PATH-style) estimates downstream", () => {
    const ctx = withLaterTrain();
    const r = planOn(ctx, {}, [live("path:trip-0", [{ stopId: "path:origin", departureMs: at(7320) }], { source: "live-estimate", propagate: false })]);
    const leg = r.itineraries[0]!.legs[0] as TransitLeg;
    expect(leg.board.time).toMatchObject({ predictedMs: at(7320), source: "live-estimate" });
    // Arrival keeps its schedule: no extrapolated delay.
    expect(leg.alight.time.predictedMs).toBeUndefined();
    expect(leg.alight.time.scheduledMs).toBe(at(8100));
  });

  it("drops an estimate-only trip whose estimate runs past its own downstream schedule (C7 H1)", () => {
    const ctx = withLaterTrain();
    // trip-0 is scheduled 2:00 → 2:15; a countdown says it leaves the origin at 2:17, after its 2:15 arrival.
    const r = planOn(ctx, {}, [live("path:trip-0", [{ stopId: "path:origin", departureMs: at(8220) }], { source: "live-estimate", propagate: false })]);
    expect(r.rejected).toEqual([]);
    for (const it of r.itineraries) {
      expect(trips(it.legs)).not.toContain("path:trip-0");
      expect(it.arrivalMs).toBeGreaterThanOrEqual(it.departureMs);
    }
  });

  it("does not let an estimate-rescued connection hide the legal one (C7 H2)", () => {
    const ctx = fiveMinute();
    ctx.days.push(timetable("20261012"), timetable("20261014"));
    // 2:15 arrival; the 2:18 train (illegal, 3 min) gets a countdown of 2:20 — the 2:20 train is legal.
    const r = planOn(ctx, {}, [live("path:trip-1", [{ stopId: "path:change", departureMs: at(8400) }], { source: "live-estimate", propagate: false })]);
    expect(r.status.kind).toBe("ok");
    expect(trips(r.itineraries[0]!.legs)).toEqual(["path:trip-0", "path:trip-2"]);
  });
});
