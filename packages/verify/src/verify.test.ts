import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { NO_DROP_OFF, NO_PICKUP, serviceDayOriginMs } from "@railrouter/core";
import type { Itinerary, TransitLeg, TransferLeg } from "@railrouter/core";
import type { ValidationContext } from "./context.ts";
import { referenceEarliestArrival, referenceItinerary } from "./reference.ts";
import { validateItinerary } from "./validate.ts";
import { arbitraryNetwork } from "../test/fixtures/generators.ts";
import { addTrip, crossDate, fiveMinute, network, penn, query, timetable } from "../test/fixtures/networks.ts";

const transit = (itinerary: Itinerary, index = 0) => itinerary.legs[index] as TransitLeg;
const transfer = (itinerary: Itinerary) => itinerary.legs[1] as TransferLeg;
function materialize(ctx: ValidationContext): Itinerary {
  const result = referenceItinerary(ctx, ctx.query);
  expect(result).not.toBeNull();
  return result!;
}

describe("hard transfer rules and reference optimality", () => {
  it("rejects 02:15 to 02:18 at the same stop/agency and chooses 02:20", () => {
    const ctx = fiveMinute();
    const chosen = materialize(ctx);
    expect(transit(chosen, 2).board.time.scheduledMs).toBe(serviceDayOriginMs("20261013") + 8400000);
    expect(validateItinerary(chosen, ctx)).toEqual([]);
    const bad = structuredClone(chosen);
    transit(bad, 2).tripId = "path:trip-1";
    transit(bad, 2).board.time.scheduledMs -= 120000;
    transit(bad, 2).alight.time.scheduledMs -= 120000;
    bad.arrivalMs -= 120000;
    expect(validateItinerary(bad, ctx).join(" ")).toContain("scheduled gap below required 300s");
    ctx.days[0]!.patterns.pop();
    ctx.days[0]!.trips.pop();
    expect(referenceEarliestArrival(ctx, ctx.query)).toBeNull();
  });

  it.each([false, true])("requires 600s for PATH/Penn, reverse=%s", (reverse) => {
    const ctx = penn(reverse);
    const chosen = materialize(ctx);
    expect(transfer(chosen).requiredSec).toBe(600);
    expect(transit(chosen, 2).board.time.scheduledMs).toBe(serviceDayOriginMs("20261013") + 1200000);
    expect(validateItinerary(chosen, ctx)).toEqual([]);
    const bad = structuredClone(chosen);
    transit(bad, 2).tripId = "path:trip-1";
    transit(bad, 2).board.time.scheduledMs -= 60000;
    transit(bad, 2).alight.time.scheduledMs -= 300000;
    bad.arrivalMs -= 300000;
    expect(validateItinerary(bad, ctx).join(" ")).toContain("required 600s");
    ctx.days[0]!.patterns.pop();
    ctx.days[0]!.trips.pop();
    expect(referenceEarliestArrival(ctx, ctx.query)).toBeNull();
  });

  it("rejects a bus substitution listed on a rail route (headsign '(Bus)')", () => {
    const ctx = fiveMinute();
    const result = materialize(ctx);
    ctx.days[0]!.trips[0]!.headsign = "Valley Stream (Bus)";
    expect(validateItinerary(result, ctx).join(" ")).toContain("bus by headsign");
  });

  it("respects unidirectional rules", () => {
    const ctx = penn(true);
    ctx.rules.pairRules[0]!.bidirectional = false;
    const chosen = materialize(ctx);
    expect(transit(chosen, 2).tripId).toBe("path:trip-1");
    expect(validateItinerary(chosen, ctx)).toEqual([]);
  });

  it("takes the maximum of all matching pair rules", () => {
    const ctx = penn();
    ctx.rules.pairRules.push({ ...ctx.rules.pairRules[0]!, id: "stricter", minSec: 601 });
    expect(referenceEarliestArrival(ctx, ctx.query)).toBeNull();
    const base = penn();
    expect(validateItinerary(materialize(base), ctx).join(" ")).toContain("required 601s");
  });

  it.each(["buffer", "edge", "floor"])("honors an increased %s requirement", (which) => {
    const ctx = fiveMinute();
    const chosen = materialize(ctx);
    if (which === "buffer") ctx.query.bufferSec = 301;
    if (which === "edge") ctx.network.transfers[1]!.requiredSec = 301;
    if (which === "floor") ctx.rules.floorSec = 301;
    expect(validateItinerary(chosen, ctx).join(" ")).toContain("required 301s");
    expect(referenceEarliestArrival(ctx, ctx.query)).toBeNull();
  });

  it("requires explicit same-stop edges and never chains walks", () => {
    const ctx = fiveMinute();
    const chosen = materialize(ctx);
    ctx.network.transfers = [{ from: 1, to: 0, walkSec: 0, requiredSec: 300, kind: "street", source: "synthetic" },
      { from: 0, to: 1, walkSec: 0, requiredSec: 300, kind: "street", source: "synthetic" }];
    expect(validateItinerary(chosen, ctx).join(" ")).toContain("no explicit network edge");
    expect(referenceEarliestArrival(ctx, ctx.query)).toBeNull();
  });

  it("has no stay-seated or repeated-trip exemption", () => {
    const ctx = fiveMinute();
    ctx.days[0]!.patterns = [];
    ctx.days[0]!.trips = [];
    const p = addTrip(ctx.days[0]!, [0, 1, 2], [7200, 8100, 8280]);
    p.departures[1] = 8280;
    const through = materialize(ctx);
    expect(through.transfers).toBe(0);
    // Returning to this same vehicle via an explicit transfer still needs 300 seconds.
    ctx.query.maxTransfers = 1;
    expect(referenceEarliestArrival(ctx, ctx.query)).toBe(through.arrivalMs);
  });
});

describe("service dates and exact occurrences", () => {
  it.each([false, true])("connects from previous service date across midnight, DST=%s", (dst) => {
    const ctx = crossDate(dst);
    const result = materialize(ctx);
    expect(transit(result).tripId).toBe("path:overnight");
    expect(transit(result, 2).tripId).toBe("path:connection");
    expect(transfer(result).availableSec).toBe(300);
    expect(validateItinerary(result, ctx)).toEqual([]);
    if (dst) expect(serviceDayOriginMs("20261101") - serviceDayOriginMs("20261031")).toBe(90000000);
  });

  it("supports negative service seconds", () => {
    const ctx = fiveMinute();
    ctx.days[0]!.patterns = [];
    ctx.days[0]!.trips = [];
    addTrip(ctx.days[0]!, [0, 2], [-600, 60]);
    ctx.query.departAfterMs = serviceDayOriginMs("20261013") - 600000;
    expect(validateItinerary(materialize(ctx), ctx)).toEqual([]);
  });

  it("matches repeated stops by stopSequence, using departure at board and arrival at alight", () => {
    const ctx = fiveMinute();
    ctx.days[0]!.patterns = [];
    ctx.days[0]!.trips = [];
    const p = addTrip(ctx.days[0]!, [0, 1, 0, 2], [7000, 7400, 8000, 9000]);
    p.departures[2] = 8060;
    ctx.query.departAfterMs = serviceDayOriginMs("20261013") + 8000000;
    const result = materialize(ctx);
    expect(transit(result).board.stopSequence).toBe(3);
    expect(validateItinerary(result, ctx)).toEqual([]);
    transit(result).board.stopSequence = 1;
    expect(validateItinerary(result, ctx).join(" ")).toContain("board scheduled time differs");
  });

  it.each(["pickup", "dropoff"])("rejects forbidden %s", (access) => {
    const ctx = fiveMinute();
    const result = materialize(ctx);
    ctx.days[0]!.patterns[0]!.flags[access === "pickup" ? 0 : 1] = access === "pickup" ? NO_PICKUP : NO_DROP_OFF;
    expect(validateItinerary(result, ctx).join(" ")).toContain(access === "pickup" ? "boarding forbidden" : "alighting forbidden");
    expect(referenceEarliestArrival(ctx, ctx.query)).toBeNull();
  });

  it("rejects a runtime bus route even though core Mode excludes buses", () => {
    const ctx = fiveMinute();
    const result = materialize(ctx);
    Object.assign(ctx.network.routes[0]!, { mode: "bus" });
    expect(validateItinerary(result, ctx).join(" ")).toContain("prohibited mode");
    expect(referenceEarliestArrival(ctx, ctx.query)).toBeNull();
  });
});

describe("validator rejects corrupted public itineraries", () => {
  const cases: [string, (i: Itinerary, c: ValidationContext) => void, string][] = [
    ["empty", (i) => { i.legs = []; }, "at least one transit"],
    ["starts with transfer", (i) => { i.legs.shift(); }, "alternate"],
    ["ends with transfer", (i) => { i.legs.pop(); }, "end with transit"],
    ["adjacent transit", (i) => { i.legs.splice(1, 1); }, "alternate"],
    ["transfer count", (i) => { i.transfers = 0; }, "transfer leg count"],
    ["missing date", (i) => { transit(i).serviceDate = "20261012"; }, "trip not found"],
    ["missing trip", (i) => { transit(i).tripId = "path:missing"; }, "trip not found"],
    ["missing route", (_, c) => { c.network.routes = []; }, "route not found"],
    ["wrong route", (i) => { transit(i).routeId = "path:wrong"; }, "routeId mismatch"],
    ["missing pattern", (_, c) => { c.days[0]!.patterns.shift(); }, "exactly one trip pattern"],
    ["reversed occurrences", (i) => { const leg = transit(i); [leg.board, leg.alight] = [leg.alight, leg.board]; }, "must precede"],
    ["wrong stop", (i) => { transit(i).board.stopId = "path:missing"; }, "must precede"],
    ["wrong sequence", (i) => { transit(i).board.stopSequence = 42; }, "must precede"],
    ["fabricated board", (i) => { transit(i).board.time.scheduledMs += 1; }, "board scheduled time differs"],
    ["fabricated alight", (i) => { transit(i).alight.time.scheduledMs -= 1; }, "alight scheduled time differs"],
    ["origin", (_, c) => { c.query.originStops = []; }, "not an origin"],
    ["destination", (_, c) => { c.query.destinationStops = []; }, "not a destination"],
    ["from endpoint", (i) => { transfer(i).fromStopId = "path:wrong"; }, "endpoints"],
    ["to endpoint", (i) => { transfer(i).toStopId = "path:wrong"; }, "endpoints"],
    ["declared requirement", (i) => { transfer(i).requiredSec = 299; }, "declared requiredSec"],
    ["event order", (i) => { transit(i).intermediate = [structuredClone(transit(i, 2).alight)]; }, "Time order"],
    ["departure summary", (i) => { i.departureMs++; }, "departureMs"],
    ["arrival summary", (i) => { i.arrivalMs++; }, "arrivalMs"],
    ["depart bound", (i, c) => { c.query.departAfterMs = i.departureMs + 1; }, "before departAfterMs"],
    ["arrive bound", (i, c) => { c.query.arriveByMs = i.arrivalMs - 1; }, "after arriveByMs"],
    ["transfer bound", (_, c) => { c.query.maxTransfers = 0; }, "too many transfers"],
  ];
  it.each(cases)("%s", (_, corrupt, message) => {
    const ctx = fiveMinute();
    const itinerary = materialize(ctx);
    corrupt(itinerary, ctx);
    expect(validateItinerary(itinerary, ctx).join(" ")).toContain(message);
  });

  it.each(["arrival", "departure", "both"])("checks live feasibility with predicted %s", (which) => {
    const ctx = fiveMinute();
    const itinerary = materialize(ctx);
    if (which !== "departure") Object.assign(transit(itinerary).alight.time, { predictedMs: transit(itinerary).alight.time.scheduledMs + 1000, source: "live" });
    if (which !== "arrival") Object.assign(transit(itinerary, 2).board.time, { predictedMs: transit(itinerary, 2).board.time.scheduledMs - 1000, source: "live" });
    expect(validateItinerary(itinerary, ctx)).toEqual(["live: Transfer 1: predicted gap below required 300s"]);
  });

  it("lets an agency prediction (not an inferred estimate) rescue a tight scheduled connection", () => {
    const ctx = fiveMinute();
    const itinerary = materialize(ctx);
    Object.assign(transit(itinerary, 2).board.time, { predictedMs: transit(itinerary, 2).board.time.scheduledMs + 1000, source: "live" });
    expect(validateItinerary(itinerary, ctx)).toEqual([]);
    ctx.query.bufferSec = 301; // scheduled gap 300 s < 301 s, predicted gap 301 s is enough
    (itinerary.legs[1] as { requiredSec: number }).requiredSec = 301;
    expect(validateItinerary(itinerary, ctx)).toEqual([]);
    transit(itinerary, 2).board.time.source = "live-estimate";
    expect(validateItinerary(itinerary, ctx).join(" ")).toContain("not rescued by an agency prediction");
  });

  it("rejects provenance mismatches", () => {
    const ctx = fiveMinute();
    const itinerary = materialize(ctx);
    transit(itinerary, 2).board.time.predictedMs = transit(itinerary, 2).board.time.scheduledMs + 60_000;
    expect(validateItinerary(itinerary, ctx).join(" ")).toContain("Provenance");
  });
});

describe("reference query bounds", () => {
  it("respects departure, arrival and transfer limits", () => {
    const ctx = fiveMinute();
    const result = materialize(ctx);
    expect(referenceEarliestArrival(ctx, { ...ctx.query, departAfterMs: result.departureMs + 1 })).toBeNull();
    expect(referenceEarliestArrival(ctx, { ...ctx.query, arriveByMs: result.arrivalMs - 1 })).toBeNull();
    expect(referenceEarliestArrival(ctx, { ...ctx.query, maxTransfers: 0 })).toBeNull();
    expect(referenceEarliestArrival(ctx, { ...ctx.query, arriveByMs: result.arrivalMs })).toBe(result.arrivalMs);
  });
  it("returns the earliest destination across all origin/destination stops", () => {
    const ctx = fiveMinute();
    ctx.query.originStops.push("path:change");
    ctx.query.destinationStops.push("path:change");
    expect(referenceEarliestArrival(ctx, ctx.query)).toBe(serviceDayOriginMs("20261013") + 8100000);
  });
});

describe("generated independent-oracle checks", () => {
  it("materializes every reported arrival into a valid itinerary", () => {
    let found = 0;
    fc.assert(fc.property(arbitraryNetwork(), (ctx) => {
      const arrival = referenceEarliestArrival(ctx, ctx.query);
      const itinerary = referenceItinerary(ctx, ctx.query);
      expect(arrival).toBe(itinerary?.arrivalMs ?? null);
      if (itinerary) {
        found++;
        expect(validateItinerary(itinerary, ctx)).toEqual([]);
      }
    }), { numRuns: 500, seed: 20261009 });
    expect(found).toBeGreaterThan(0);
  });
});

describe("walk slack and early-alight rule (recomputed from raw walks)", () => {
  /**
   * Synthetic Harborside/Exchange Place: HBLR origin → harborside (600) → exchange-hblr (720);
   * PATH exchange-path → newark at 960 (= harborside + 6-min walk exactly) and 1500.
   * exchange-hblr and exchange-path form one station complex. The network edges are "stale"
   * (requiredSec = walk), so only the validator's own recomputation can reject the shortcut.
   */
  function harborside(hblrContinues: boolean): ValidationContext {
    const net = network(["njt-hblr:origin", "njt-hblr:harborside", "njt-hblr:exchange", "path:exchange", "path:newark"]);
    net.stops[3]!.complex = 2;
    net.complexes[2]!.stops = [2, 3];
    net.transfers.push({ from: 1, to: 3, walkSec: 360, requiredSec: 360, kind: "street", source: "synthetic" });
    net.transfers.push({ from: 2, to: 3, walkSec: 240, requiredSec: 300, kind: "in-station", source: "synthetic" });
    const day = timetable();
    if (hblrContinues) addTrip(day, [0, 1, 2], [0, 600, 720], undefined, "njt-hblr:t");
    else addTrip(day, [0, 1], [0, 600], undefined, "njt-hblr:t");
    addTrip(day, [3, 4], [960, 1800], undefined, "path:early");
    addTrip(day, [3, 4], [1500, 2340], undefined, "path:later");
    return { network: net, days: [day], query: query(net, day.date), rules: { floorSec: 300, pairRules: [] } };
  }
  const strict = { floorSec: 300, walkSlackSec: 120, earlyAlightSlackSec: 240, pairRules: [] };

  it("rejects getting off early to walk to a station the same train reaches, without 4 min slack", () => {
    const ctx = harborside(true);
    const shortcut = materialize(ctx); // permissive rules: the reference finds the 0-spare walk
    expect(transfer(shortcut).fromStopId).toBe("njt-hblr:harborside");
    expect(validateItinerary(shortcut, ctx)).toEqual([]);
    expect(validateItinerary(shortcut, { ...ctx, rules: strict }).join(" ")).toContain("required 600s");
  });

  it("only adds the 2-min walk slack when the train does not continue there", () => {
    const ctx = harborside(false);
    const tight = materialize(ctx);
    expect(validateItinerary(tight, { ...ctx, rules: strict }).join(" ")).toContain("required 480s");
    const relaxed = structuredClone(tight);
    // 8 minutes after alighting is enough for a 6-minute walk + 2 minutes.
    relaxed.legs[1] = { ...transfer(relaxed), requiredSec: 480, availableSec: 480 };
    const path = transit(relaxed, 2);
    path.tripId = "path:later";
    path.board.time.scheduledMs = serviceDayOriginMs("20261013") + 1500_000;
    path.alight.time.scheduledMs = serviceDayOriginMs("20261013") + 2340_000;
    relaxed.arrivalMs = path.alight.time.scheduledMs;
    expect(validateItinerary(relaxed, { ...ctx, rules: strict }).filter((e) => e.includes("required"))).toEqual([]);
  });
});
