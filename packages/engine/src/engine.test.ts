import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { addDays, localDateOf, serviceDayOriginMs, type TransitLeg } from "@railrouter/core";
import { referenceEarliestArrival, validateItinerary, type ValidationContext } from "@railrouter/verify";
import { arbitraryNetwork } from "@railrouter/verify/generators";
import { addTrip, crossDate, fiveMinute, network, penn, query, timetable } from "../../verify/test/fixtures/networks.ts";
import { searchDates } from "./plan.ts";
import { foldRules, planOn } from "./test-helpers.ts";

const trips = (legs: { kind: string }[]) => legs.filter((l): l is TransitLeg => l.kind === "transit").map((l) => l.tripId);

describe("engine on synthetic fixtures (shared with the independent validator)", () => {
  it("rejects a 3-minute connection (2:15 → 2:18) and takes the 2:20 train", () => {
    const r = planOn(fiveMinute());
    expect(r.rejected).toEqual([]);
    const best = r.itineraries[0]!;
    expect(trips(best.legs)).toEqual(["path:trip-0", "path:trip-2"]);
    const transfer = best.legs[1]!;
    expect(transfer.kind === "transfer" && transfer.availableSec).toBe(300);
  });

  it("applies the 10-minute PATH 33rd St → Penn rule", () => {
    const r = planOn(penn());
    expect(r.rejected).toEqual([]);
    // 9-minute gap (1140) is rejected even though the walk is 2 minutes; 10-minute gap (1200) works.
    expect(trips(r.itineraries[0]!.legs)).toEqual(["path:trip-0", "path:trip-2"]);
  });

  it("applies the Penn rule in the reverse direction too", () => {
    const r = planOn(penn(true));
    expect(trips(r.itineraries[0]!.legs)).toEqual(["path:trip-0", "path:trip-2"]);
  });

  it("connects an overnight trip from the previous service date", () => {
    const r = planOn(crossDate());
    expect(r.rejected).toEqual([]);
    expect(trips(r.itineraries[0]!.legs)).toEqual(["path:overnight", "path:connection"]);
  });

  it("uses true service-day origins across DST end (Oct 31 → Nov 1 are 90 000 s apart)", () => {
    const r = planOn(crossDate(true));
    expect(r.rejected).toEqual([]);
    expect(trips(r.itineraries[0]!.legs)).toEqual(["path:overnight", "path:connection"]);
  });

  it("raises requirements with the user buffer but never lowers them", () => {
    const ctx = fiveMinute();
    // Provide the neighbouring (empty) service days so the planner knows coverage is complete.
    ctx.days.push(timetable("20261012"), timetable("20261014"));
    const r = planOn(ctx, { bufferSec: 600 });
    expect(r.itineraries).toEqual([]);
    expect(r.status.kind).toBe("no-service");
    // Without the neighbouring days the honest answer is "timetable unavailable", not "no service".
    expect(planOn(fiveMinute(), { bufferSec: 600 }).status.kind).toBe("timetable-unavailable");
  });

  describe("rider walk allowance (ADR-008)", () => {
    // A 5-minute walk between two stations; the next trains leave 6, 8 and 16 minutes after arrival.
    const walkCtx = (): ValidationContext => {
      const net = network(["path:origin", "path:a", "lirr:b", "lirr:destination"]);
      net.transfers.push({ from: 1, to: 2, walkSec: 300, requiredSec: 300, kind: "street", source: "synthetic" });
      const day = timetable();
      addTrip(day, [0, 1], [0, 600], undefined, "path:in");
      addTrip(day, [2, 3], [960, 1300], undefined, "lirr:plus6");
      addTrip(day, [2, 3], [1080, 1400], undefined, "lirr:plus8");
      addTrip(day, [2, 3], [1560, 1900], undefined, "lirr:plus16");
      return { network: net, days: [day], query: query(net, day.date), rules: { floorSec: 300, walkSlackSec: 120, pairRules: [] } };
    };
    const first = (extra?: number) => {
      const r = planOn(walkCtx(), extra === undefined ? {} : { walkExtraSec: extra });
      expect(r.rejected).toEqual([]);
      return trips(r.itineraries[0]!.legs)[1];
    };
    it("needs the walk plus the rider setting: +0, the default +2 and +10 minutes", () => {
      expect(first(0)).toBe("lirr:plus6");
      expect(first()).toBe("lirr:plus8");
      expect(first(120)).toBe("lirr:plus8");
      expect(first(600)).toBe("lirr:plus16");
    });
    it("keeps the 5-minute floor for a same-stop change whatever the setting", () => {
      const r = planOn(fiveMinute(), { walkExtraSec: 0 });
      expect(trips(r.itineraries[0]!.legs)).toEqual(["path:trip-0", "path:trip-2"]);
    });
    // Arrive at 600 s; a walk of walkSec to the other line; trains leave at the given seconds.
    const walkTo = (ids: string[], walkSec: number, departures: number[], pairRules: ValidationContext["rules"]["pairRules"] = []): ValidationContext => {
      const net = network(ids);
      net.transfers.push({ from: 1, to: 2, walkSec, requiredSec: walkSec, kind: "street", source: "synthetic" });
      const day = timetable();
      addTrip(day, [0, 1], [0, 600], undefined, "path:in");
      for (const d of departures) addTrip(day, [2, 3], [d, d + 300], undefined, `out:${d}`);
      return { network: net, days: [day], query: query(net, day.date), rules: { floorSec: 300, walkSlackSec: 120, pairRules } };
    };
    const firstOut = (ctx: ValidationContext, extra?: number) => {
      const r = planOn(ctx, extra === undefined ? {} : { walkExtraSec: extra });
      expect(r.rejected).toEqual([]);
      return trips(r.itineraries[0]!.legs)[1];
    };
    it("a short walk needs only the walk + the extra time, with no 5-minute floor", () => {
      const ctx = () => walkTo(["path:origin", "path:a", "lirr:b", "lirr:destination"], 60, [720, 780, 960]);
      expect(firstOut(ctx(), 0)).toBe("out:720"); // 1-min walk, train 2 min later
      expect(firstOut(ctx())).toBe("out:780"); // default: walk 1 + 2 = 3 min
    });
    it("PATH 33rd St to Penn needs the walk + 5 min, or more when the setting is larger", () => {
      const rule = [{ id: "path-33st-ny-penn", walkPlusSec: 300, bidirectional: true, a: ["path:781740"], b: ["lirr:237"] }];
      const ctx = () => walkTo(["path:origin", "path:781740", "lirr:237", "lirr:destination"], 120, [960, 1020, 1320], rule);
      expect(firstOut(ctx(), 0)).toBe("out:1020"); // walk 2 + 5 = 7 min
      expect(firstOut(ctx())).toBe("out:1020"); // the default +2 is below the rule
      expect(firstOut(ctx(), 600)).toBe("out:1320"); // walk 2 + 10 = 12 min
    });

    it("is enforced by the independent validator too", () => {
      const ctx = walkCtx();
      const quick = planOn(ctx, { walkExtraSec: 0 }).itineraries[0]!;
      expect(validateItinerary(quick, { ...ctx, query: { ...ctx.query, walkExtraSec: 120 } }).length).toBeGreaterThan(0);
    });
  });

  it("never returns a bus, even when a faster bus exists", () => {
    const ctx = fiveMinute();
    ctx.network.routes.push({ id: "njt-bus:1", agency: "njt-rail", mode: "bus" as never, shortName: "Bus", longName: "Bus", color: "000000", textColor: "FFFFFF" });
    const day = ctx.days[0]!;
    day.trips.push({ id: "njt-bus:fast", route: 1, headsign: "Bus", trainNumber: "", directionId: 0 });
    day.patterns.push({ route: 1, stops: Int32Array.from([0, 2]), sequences: Int32Array.from([1, 2]), flags: new Uint8Array(2), trips: Int32Array.from([day.trips.length - 1]), arrivals: Int32Array.from([7300, 7400]), departures: Int32Array.from([7300, 7400]) });
    const r = planOn(ctx);
    // The engine itself has no mode filter (buses are dropped at ingest), so the validator must catch it.
    expect(r.itineraries.every((it) => trips(it.legs).every((t) => !t.startsWith("njt-bus")))).toBe(true);
    expect(r.rejected.some((x) => x.violations.some((v) => v.includes("prohibited mode")))).toBe(true);
  });
});

describe("engine vs independent reference solver (property)", () => {
  it("finds the same earliest arrival and only valid itineraries", () => {
    let withJourney = 0;
    let withTransfer = 0;
    fc.assert(
      fc.property(arbitraryNetwork(), (ctx) => {
        const anchor = localDateOf(ctx.query.departAfterMs!);
        const horizon = searchDates(anchor);
        const inHorizon = { ...ctx, days: ctx.days.filter((d) => horizon.includes(d.date)) };
        const result = planOn(inHorizon, { windowSec: 3 * 86400 });
        expect(result.rejected.map((r) => r.violations)).toEqual([]);
        const expected = referenceEarliestArrival({ ...inHorizon, network: foldRules(inHorizon) }, inHorizon.query);
        const got = result.itineraries.length ? Math.min(...result.itineraries.map((i) => i.arrivalMs)) : null;
        expect(got).toBe(expected);
        if (got !== null) withJourney++;
        if (result.itineraries.some((i) => i.transfers > 0)) withTransfer++;
      }),
      { numRuns: 600, seed: 20261009 },
    );
    // The shared generator is sparse (few cases route); the dense property below carries the weight.
    console.log(`sparse property: ${withJourney}/600 with a journey, ${withTransfer} with transfers`);
    expect(withJourney).toBeGreaterThan(20);
  });
});

describe("search horizon", () => {
  it("covers D-1..D+1 around the departure's local date", () => {
    expect(searchDates(localDateOf(serviceDayOriginMs("20261101") + 3600_000))).toEqual(["20261031", "20261101", "20261102"]);
  });
});

/**
 * Denser random networks than the shared generator (which routes in only ~9% of cases):
 * 6 stops, several multi-trip patterns, mostly-boardable stops, random transfer edges with
 * requirements below/above the floor, a pair rule, 1–2 service days incl. DST dates.
 */
function denseNetwork(): fc.Arbitrary<ValidationContext> {
  const pattern = fc.record({
    stops: fc.uniqueArray(fc.integer({ min: 0, max: 5 }), { minLength: 2, maxLength: 5 }),
    start: fc.integer({ min: 0, max: 7200 }),
    run: fc.integer({ min: 60, max: 600 }),
    dwell: fc.integer({ min: 0, max: 60 }),
    headway: fc.integer({ min: 120, max: 1200 }),
    count: fc.integer({ min: 1, max: 5 }),
    flags: fc.array(fc.constantFrom(0, 0, 0, 0, 0, 0, 1, 2, 4, 8), { minLength: 5, maxLength: 5 }),
  });
  return fc
    .record({
      date: fc.constantFrom("20261013", "20261031", "20261101", "20270313"),
      dayOffset: fc.integer({ min: 0, max: 1 }),
      patterns: fc.array(pattern, { minLength: 2, maxLength: 6 }),
      edges: fc.array(fc.record({ from: fc.integer({ min: 0, max: 5 }), to: fc.integer({ min: 0, max: 5 }), requiredSec: fc.integer({ min: 0, max: 900 }) }), { maxLength: 10 }),
      departure: fc.integer({ min: 0, max: 3600 }),
      buffer: fc.constantFrom(0, 0, 0, 120, 480),
      maxTransfers: fc.integer({ min: 0, max: 3 }),
      origin: fc.integer({ min: 0, max: 5 }),
      destination: fc.integer({ min: 0, max: 5 }),
      pairMin: fc.integer({ min: 300, max: 900 }),
    })
    .filter((x) => x.origin !== x.destination)
    .map((input) => {
      const net = network(["path:0", "path:1", "path:2", "path:3", "path:4", "path:5"]);
      for (const e of input.edges) net.transfers.push({ ...e, walkSec: 0, kind: "street", source: "synthetic" });
      const dates = input.dayOffset ? [input.date, addDays(input.date, 1)] : [input.date];
      const days = dates.map((date, d) => {
        const day = timetable(date);
        input.patterns.forEach((seed, pi) => {
          const n = seed.stops.length;
          const tripIdx: number[] = [];
          const arr: number[] = [];
          const dep: number[] = [];
          for (let t = 0; t < seed.count; t++) {
            tripIdx.push(day.trips.length);
            day.trips.push({ id: `path:d${d}p${pi}t${t}`, route: 0, headsign: "Test", trainNumber: "", directionId: 0 });
            for (let i = 0; i < n; i++) {
              const a = seed.start + t * seed.headway + i * (seed.run + seed.dwell);
              arr.push(a);
              dep.push(a + seed.dwell);
            }
          }
          day.patterns.push({ route: 0, stops: Int32Array.from(seed.stops), sequences: Int32Array.from(seed.stops.map((_, i) => i + 1)), flags: Uint8Array.from(seed.flags.slice(0, n)), trips: Int32Array.from(tripIdx), arrivals: Int32Array.from(arr), departures: Int32Array.from(dep) });
        });
        return day;
      });
      const q = query(net, input.date, input.departure);
      q.originStops = [net.stops[input.origin]!.id];
      q.destinationStops = [net.stops[input.destination]!.id];
      q.maxTransfers = input.maxTransfers;
      q.bufferSec = input.buffer;
      return { network: net, days, query: q, rules: { floorSec: 300, pairRules: [{ id: "synthetic-pair", a: ["path:1"], b: ["path:2"], minSec: input.pairMin, bidirectional: true }] } };
    });
}

describe("engine vs independent reference solver on dense networks (property)", () => {
  it("agrees on earliest arrival; every itinerary validates", () => {
    let withJourney = 0;
    let withTransfer = 0;
    fc.assert(
      fc.property(denseNetwork(), (ctx) => {
        const result = planOn(ctx, { windowSec: 3 * 86400 });
        expect(result.rejected.map((r) => r.violations)).toEqual([]);
        const expected = referenceEarliestArrival({ ...ctx, network: foldRules(ctx) }, ctx.query);
        const got = result.itineraries.length ? Math.min(...result.itineraries.map((i) => i.arrivalMs)) : null;
        expect(got).toBe(expected);
        if (got !== null) withJourney++;
        if (result.itineraries.some((i) => i.transfers > 0)) withTransfer++;
      }),
      { numRuns: Number(process.env.PROP_RUNS ?? 400), seed: Number(process.env.PROP_SEED ?? 7) },
    );
    console.log(`dense property: ${withJourney}/${process.env.PROP_RUNS ?? 400} with a journey, ${withTransfer} with transfers`);
    expect(withJourney).toBeGreaterThan(150);
    expect(withTransfer).toBeGreaterThan(40);
  });
});

describe("arrive-by (C7 H4/H5)", () => {
  const arriveBy = (ctx: ValidationContext, deadlineSec: number, windowSec = 7200) => {
    const { departAfterMs: _, ...q } = ctx.query;
    return { ...q, arriveByMs: serviceDayOriginMs(ctx.days[0]!.date) + deadlineSec * 1000, windowSec };
  };

  it("finds a journey that has to leave before the search window", () => {
    const net = network(["path:a", "path:b"]);
    const day = timetable();
    addTrip(day, [0, 1], [36000, 39600]); // 10:00 → 11:00
    const ctx: ValidationContext = { network: net, days: [day], rules: { floorSec: 300, pairRules: [] }, query: query(net, day.date) };
    const r = planOn({ ...ctx, query: arriveBy(ctx, 46800) }); // arrive by 13:00, window 2 h
    expect(r.status.kind).toBe("ok");
    expect(r.itineraries.map((i) => trips(i.legs))).toEqual([["path:trip-0"]]);
  });

  it("keeps the latest departures when more options than the limit arrive in time", () => {
    const net = network(["path:a", "path:b"]);
    const day = timetable();
    for (let k = 0; k < 12; k++) addTrip(day, [0, 1], [36000 + k * 600, 36000 + k * 600 + 1800]); // every 10 min, 30 min ride
    const ctx: ValidationContext = { network: net, days: [day], rules: { floorSec: 300, pairRules: [] }, query: query(net, day.date) };
    const r = planOn({ ...ctx, query: arriveBy(ctx, 36000 + 11 * 600 + 1800) });
    expect(r.itineraries[0]!.departureMs).toBe(serviceDayOriginMs(day.date) + (36000 + 11 * 600) * 1000);
    const deps = r.itineraries.map((i) => i.departureMs);
    expect(deps).toEqual([...deps].sort((a, b) => b - a));
  });
});
