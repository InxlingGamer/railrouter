import assert from "node:assert/strict";
import { estimateFare, loadFareTables } from "../src/index.ts";
import type { Leg } from "@railrouter/core";
import { compileNjtTariff } from "../../pipeline/src/compile/fares.ts";
import type { FareTables } from "../src/types.ts";
import { journey, ride, tables, tariffConfig, tariffNetwork, transfer } from "./fixtures/synthetic.ts";

/** Synthetic tables whose NJT part is the compiled synthetic tariff (no collected fares). */
function tariffTables(): FareTables {
  const { tariff, stations } = compileNjtTariff(tariffNetwork(), tariffConfig(), () => {});
  const t = tables();
  t.njtRail = { ...t.njtRail!, symmetric: false, stations, fares: {}, tariff };
  return t;
}

export const estimateCases: [string, () => void][] = [
  ["NJT changes use one endpoint ticket and preserve transit leg indices", () => {
    const e = estimateFare(journey(ride("njt-rail", "A", "B"), transfer(), ride("njt-rail", "B", "C")), tables());
    assert.equal(e.totalCents, 500); assert.equal(e.parts.length, 1); assert.deepEqual(e.parts[0]!.legs, [0, 2]);
  }],
  ["NJT to PATH to subway sums agency tickets", () => {
    const e = estimateFare(journey(ride("njt-rail", "A", "C"), transfer(), ride("path", "A", "B"), transfer(), ride("subway", "A", "B")), tables());
    assert.equal(e.totalCents, 1125); assert.equal(e.parts.length, 3); assert.deepEqual(Object.keys(e.asOf), ["njt-rail", "path", "subway"]);
  }],
  ["subway in-system change is one fare", () => {
    assert.equal(estimateFare(journey(ride("subway", "A", "B"), transfer(), ride("subway", "B", "C")), tables()).totalCents, 300);
  }],
  ["subway change via the street pays a second fare; in-system stays free", () => {
    const walk: Leg = { kind: "transfer", fromStopId: "subway:B", toStopId: "subway:X", fromStopName: "B", toStopName: "X", walkSec: 240, requiredSec: 360, availableSec: 600, rule: "walk" };
    const legs = [ride("subway", "A", "B"), walk, ride("subway", "X", "C")];
    const outside = estimateFare(journey(...legs), tables(), { inSystem: () => false });
    assert.equal(outside.totalCents, 600); assert.equal(outside.parts.length, 2); assert.deepEqual(outside.parts[1]!.legs, [2]);
    assert.equal(estimateFare(journey(...legs), tables(), { inSystem: () => true }).totalCents, 300);
    assert.equal(estimateFare(journey(...legs), tables()).totalCents, 300);
  }],
  ["NJT route conditions: Waterfront fare only via Newark Penn, Secaucus fare only with a Secaucus change, direct only for one train", () => {
    const t = tables();
    t.njtRail = { ...t.njtRail!, symmetric: false,
      stations: { "njt-rail:X": "XX", "njt-rail:NP": "NP", "njt-rail:TS": "TS", "njt-rail:SE": "SE", "njt-rail:HB": "HB", "njt-rail:NY": "NY" },
      fares: { "njt-rail:X": { "njt-rail:HB": 1275, "njt-rail:NY": 1795, "njt-rail:TS": 900 } },
      conditions: { "njt-rail:X": { "njt-rail:HB": "waterfront", "njt-rail:NY": "secaucus", "njt-rail:TS": "direct" } } };
    const viaNewark = { ...ride("njt-rail", "X", "HB"), intermediate: [ride("njt-rail", "NP", "NP").board] };
    assert.equal(estimateFare(journey(viaNewark), t).totalCents, 1275);
    const viaSecaucus = journey(ride("njt-rail", "X", "TS"), transfer(), ride("njt-rail", "SE", "HB"));
    const e = estimateFare(viaSecaucus, t);
    assert.equal(e.totalCents, null); assert.equal(e.parts[0]!.reason, "other-route");
    assert.equal(estimateFare(journey(ride("njt-rail", "X", "TS"), transfer(), ride("njt-rail", "SE", "NY")), t).totalCents, 1795);
    assert.equal(estimateFare(journey(ride("njt-rail", "X", "NY")), t).parts[0]!.reason, "other-route");
    assert.equal(estimateFare(journey(ride("njt-rail", "X", "TS")), t).totalCents, 900);
    assert.equal(estimateFare(journey(ride("njt-rail", "X", "NP"), transfer(), ride("njt-rail", "NP", "TS")), t).parts[0]!.reason, "other-route");
  }],
  ["PATH change is one fare", () => {
    assert.equal(estimateFare(journey(ride("path", "A", "B"), transfer(), ride("path", "B", "C")), tables()).totalCents, 325);
  }],
  ["subway to PATH to subway starts a second subway ticket", () => {
    const e = estimateFare(journey(ride("subway", "A", "B"), ride("path", "A", "B"), ride("subway", "B", "C")), tables());
    assert.equal(e.totalCents, 925); assert.equal(e.parts.length, 3);
  }],
  ["LIRR Jamaica change is one ticket, peak if either ride is peak", () => {
    const e = estimateFare(journey(ride("lirr", "outer", "jamaica"), transfer(), ride("lirr", "jamaica", "city", "am")), tables());
    assert.equal(e.totalCents, 1350); assert.equal(e.parts.length, 1); assert.equal(e.parts[0]!.peak, true);
  }],
  ["LIRR PM outbound uses peak fare", () => {
    assert.equal(estimateFare(journey(ride("lirr", "city", "outer", "pm")), tables()).totalCents, 1350);
  }],
  ["weekday midday remains off-peak", () => {
    const e = estimateFare(journey(ride("lirr", "city", "outer")), tables()); assert.equal(e.totalCents, 1000); assert.equal(e.parts[0]!.peak, false);
  }],
  ["Saturday peak trip id is off-peak", () => {
    assert.equal(estimateFare(journey(ride("lirr", "city", "outer", "am", "20261017")), tables()).totalCents, 1000);
  }],
  ["Sunday peak trip id is off-peak across DST", () => {
    assert.equal(estimateFare(journey(ride("lirr", "city", "outer", "pm", "20261101")), tables()).totalCents, 1000);
  }],
  ["holiday and day after Thanksgiving override weekday peak", () => {
    for (const day of ["20261126", "20261127"]) assert.equal(estimateFare(journey(ride("lirr", "outer", "city", "am", day)), tables()).totalCents, 1000);
  }],
  ["each ride's own serviceDate controls peak classification", () => {
    const e = estimateFare(journey(ride("lirr", "outer", "jamaica", "am", "20261017"), ride("lirr", "jamaica", "city", "am", "20261019")), tables());
    assert.equal(e.totalCents, 1350);
  }],
  ["outer zones use numeric symmetric pair lookup", () => {
    assert.equal(estimateFare(journey(ride("lirr", "far", "outer", "am")), tables()).totalCents, 825);
  }],
  ["HBLR is excluded once and breaks other agency groups", () => {
    const e = estimateFare(journey(ride("path", "A", "B"), ride("njt-hblr", "A", "B"), ride("njt-hblr", "B", "C"), ride("path", "B", "C")), tables());
    assert.equal(e.totalCents, 650); assert.equal(e.parts.length, 2); assert.deepEqual(e.excluded, ["njt-hblr"]); assert.equal(e.asOf["njt-hblr"], undefined);
  }],
  ["HBLR-only itinerary has zero included fare", () => {
    const e = estimateFare(journey(ride("njt-hblr", "A", "B")), tables()); assert.equal(e.totalCents, 0); assert.equal(e.complete, true);
  }],
  ["missing NJT pair gives partial total and known subtotal", () => {
    const e = estimateFare(journey(ride("njt-rail", "B", "C"), ride("path", "A", "B")), tables());
    assert.equal(e.totalCents, null); assert.equal(e.complete, false); assert.equal(e.knownCents, 325); assert.equal(e.parts[0]!.reason, "not-listed");
  }],
  ["absent NJT table is partial", () => {
    const t = tables(); delete t.njtRail;
    const e = estimateFare(journey(ride("njt-rail", "A", "C")), t); assert.equal(e.totalCents, null); assert.deepEqual(e.asOf, {});
  }],
  ["missing LIRR zone is not guessed", () => {
    const e = estimateFare(journey(ride("lirr", "unknown", "city", "am")), tables()); assert.equal(e.parts[0]!.reason, "no-zone"); assert.equal(e.totalCents, null);
  }],
  ["known zones with missing pair are not listed", () => {
    const e = estimateFare(journey(ride("lirr", "jamaica", "city")), tables()); assert.equal(e.parts[0]!.reason, "not-listed");
  }],
  ["reverse NJT lookup requires explicit symmetry", () => {
    const t = tables(); const i = journey(ride("njt-rail", "C", "A"));
    assert.equal(estimateFare(i, t).totalCents, 500); t.njtRail!.symmetric = false; assert.equal(estimateFare(i, t).totalCents, null);
  }],
  ["zero fares count as known", () => {
    const t = tables(); t.flat.path!.single = 0; assert.equal(estimateFare(journey(ride("path", "A", "B")), t).totalCents, 0);
  }],
  ["pure estimate retains inputs and uses scheduled trip identity despite realtime delay", () => {
    const t = tables(), i = journey(ride("lirr", "city", "outer", "pm"));
    const leg = i.legs[0]!; if (leg.kind === "transit") leg.board.time = { scheduledMs: 0, predictedMs: 999999999, source: "live" };
    const before = JSON.stringify([i, t]); assert.equal(estimateFare(i, t).totalCents, 1350); assert.equal(JSON.stringify([i, t]), before);
  }],
  ["compiled JSON round-trips into independent tables", () => {
    const t = tables(), loaded = loadFareTables(JSON.stringify(t)); assert.deepEqual(loaded, t); loaded.flat.path!.single = 0; assert.equal(t.flat.path!.single, 325);
  }],
  ["compiled JSON rejects fractional cents, negative fares and unknown versions", () => {
    for (const bad of [-1, 3.25, NaN]) { const t = tables(); t.flat.path!.single = bad; assert.throws(() => loadFareTables(t)); }
    assert.throws(() => loadFareTables({ ...tables(), version: 2 })); assert.throws(() => loadFareTables({ ...tables(), currency: "EUR" }));
  }],
  ["compiled JSON rejects malformed dates, ids, holidays and missing shapes", () => {
    const badDate = tables(); badDate.lirr!.offPeakHolidays = ["2026-02-30"]; assert.throws(() => loadFareTables(badDate));
    const badId = tables(); badId.lirr!.zones["subway:x"] = "1"; assert.throws(() => loadFareTables(badId));
    assert.throws(() => loadFareTables({ version: 1, currency: "USD" }));
  }],
  ["NJT tariff: exception rows beat the zone table, both directions", () => {
    const t = tariffTables();
    assert.equal(estimateFare(journey(ride("njt-rail", "a", "b")), t).totalCents, 250);
    assert.equal(estimateFare(journey(ride("njt-rail", "b", "a")), t).totalCents, 250);
    assert.equal(estimateFare(journey(ride("njt-rail", "a", "h")), t).totalCents, 450);
    assert.equal(estimateFare(journey(ride("njt-rail", "h", "c")), t).totalCents, 630);
  }],
  ["NJT tariff: zones price any other pair, including a trip with a change", () => {
    const t = tariffTables();
    assert.equal(estimateFare(journey(ride("njt-rail", "c", "a")), t).totalCents, 365);
    const e = estimateFare(journey(ride("njt-rail", "a", "c"), transfer(), ride("njt-rail", "c", "d")), t);
    assert.equal(e.totalCents, 505); assert.equal(e.parts.length, 1); assert.equal(e.asOf["njt-rail"], "2026-07-01");
  }],
  ["NJT tariff: route-limited prices apply only on their route; otherwise the zone table, collected fares, or other-route", () => {
    const t = tariffTables();
    const viaSecaucus = journey(ride("njt-rail", "d", "se"), transfer(), ride("njt-rail", "ts", "w"));
    assert.equal(estimateFare(viaSecaucus, t).totalCents, 975);
    const viaNewark = journey({ ...ride("njt-rail", "d", "w"), intermediate: [ride("njt-rail", "np", "np").board] });
    assert.equal(estimateFare(viaNewark, t).totalCents, 420);
    const e = estimateFare(journey(ride("njt-rail", "d", "w")), t);
    assert.equal(e.totalCents, null); assert.equal(e.parts[0]!.reason, "other-route");
    t.njtRail!.fares = { "njt-rail:d": { "njt-rail:w": 1111 } };
    assert.equal(estimateFare(journey(ride("njt-rail", "d", "w")), t).totalCents, 1111);
  }],
  ["NJT tariff: unzoned pairs without a printed price fall back to collected fares, else not listed", () => {
    const t = tariffTables();
    assert.equal(estimateFare(journey(ride("njt-rail", "h", "w")), t).parts[0]!.reason, "not-listed");
    t.njtRail!.fares = { "njt-rail:h": { "njt-rail:w": 1234 } };
    assert.equal(estimateFare(journey(ride("njt-rail", "h", "w")), t).totalCents, 1234);
  }],
  ["compiled tariff round-trips and rejects malformed keys, zones and routes", () => {
    const t = tariffTables();
    assert.deepEqual(loadFareTables(JSON.stringify(t)).njtRail!.tariff, t.njtRail!.tariff);
    const flipped = tariffTables(); flipped.njtRail!.tariff!.pairs = { "njt-rail:h": { "njt-rail:a": [{ cents: 450 }] } };
    assert.throws(() => loadFareTables(flipped), /lower id first/);
    const zone = tariffTables(); zone.njtRail!.tariff!.zones["njt-rail:a"] = "Z";
    assert.throws(() => loadFareTables(zone), /tariff zone/);
    const key = tariffTables(); key.njtRail!.tariff!.zoneFares = { "2|1": 365 };
    assert.throws(() => loadFareTables(key), /zone pair/);
    const route = tariffTables(); route.njtRail!.tariff!.pairs["njt-rail:d"]!["njt-rail:w"]![0]!.route = "scenic" as never;
    assert.throws(() => loadFareTables(route), /route condition/);
  }],
  ["NJT: a ticket that changes at New York Penn has no listed price; at Hoboken only a Waterfront price applies", () => {
    const t = tariffTables();
    t.njtRail!.stations = { ...t.njtRail!.stations, "njt-rail:ny": "NY", "njt-rail:hb": "HB" };
    const viaNewYork = journey(ride("njt-rail", "a", "ny"), transfer(), ride("njt-rail", "ny", "c"));
    const e = estimateFare(viaNewYork, t);
    assert.equal(e.totalCents, null); assert.equal(e.parts[0]!.reason, "other-route");
    const viaHoboken = journey(ride("njt-rail", "a", "hb"), transfer(), ride("njt-rail", "hb", "c"));
    assert.equal(estimateFare(viaHoboken, t).parts[0]!.reason, "other-route");
    const waterfront = journey(ride("njt-rail", "d", "hb"), transfer(), { ...ride("njt-rail", "hb", "w"), intermediate: [ride("njt-rail", "np", "np").board] });
    assert.equal(estimateFare(waterfront, t).totalCents, 420);
    t.njtRail!.fares = { "njt-rail:a": { "njt-rail:c": 999 } };
    assert.equal(estimateFare(viaHoboken, t).parts[0]!.reason, "other-route");
    assert.equal(estimateFare(journey(ride("njt-rail", "a", "c")), t).totalCents, 365);
  }],
];
