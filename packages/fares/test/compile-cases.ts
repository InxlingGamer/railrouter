import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { estimateFare } from "../src/estimate.ts";
import { compileFares, compileNjtTariff, computePeakTrips, njtRouteOf, serializeFareTables } from "../../pipeline/src/compile/fares.ts";
import { configs, feed, journey, network, ride, tariffConfig, tariffNetwork, trip } from "./fixtures/synthetic.ts";

export const compileCases: [string, () => void][] = [
  ["source dollars convert to exact integer cents and preserve provenance", () => {
    const { tables, warnings } = compileFares(network(), configs(), []);
    assert.equal(tables.flat.path!.single, 325); assert.equal(tables.njtRail!.fares["njt-rail:A"]!["njt-rail:C"], 500);
    assert.deepEqual(tables.lirr!.fares["1|4"], { peak: 1350, offPeak: 1000 }); assert.equal(tables.lirr!.source, "https://example.invalid/synthetic-fares"); assert.deepEqual(warnings, []);
  }],
  ["an announced flat price compiles to cents with its own provenance, or is rejected", () => {
    const source = "https://example.invalid/synthetic-fare-change";
    const withNext = (next: Record<string, unknown>) => {
      const c = configs();
      Object.assign((c.flat as { agencies: { path: object } }).agencies.path, { next: { single: 3.5, effectiveFrom: "2027-01-11", source, ...next } });
      return c;
    };
    const { tables } = compileFares(network(), withNext({}), []);
    assert.deepEqual(tables.flat.path!.next, { single: 350, effectiveFrom: "2027-01-11", source });
    assert.equal(tables.flat.path!.single, 325); assert.equal(Object.hasOwn(tables.flat.subway!, "next"), false);
    for (const bad of [{ effectiveFrom: "2026-01-04" }, { effectiveFrom: "2025-12-31" }, { effectiveFrom: "2027-02-30" },
      { source: "http://example.invalid/synthetic-fare-change" }, { single: 3.501 }, { single: undefined }]) {
      assert.throws(() => compileFares(network(), withNext(bad), []), /path\.next/, JSON.stringify(bad));
    }
  }],
  ["the real flat config charges $3.25 for PATH on 2027-01-10 and $3.50 from 2027-01-11", () => {
    const c = configs();
    c.flat = JSON.parse(readFileSync(new URL("../../../config/fares/flat.json", import.meta.url), "utf8"));
    const { tables } = compileFares(network(), c, []);
    for (const [day, cents] of [["2027-01-10", 325], ["2027-01-11", 350]] as const) {
      const r = ride("path", "A", "B");
      r.board.time.scheduledMs = Date.parse(`${day}T12:00:00-05:00`);
      assert.equal(estimateFare(journey(r), tables).totalCents, cents, day);
    }
  }],
  ["peak set detects inbound AM and outbound PM, excludes opposing directions", () => {
    const f = feed([trip("am", [1, 0], [5*3600, 8*3600]), trip("pm", [0, 1], [17*3600, 18*3600]),
      trip("am-outbound", [0, 1], [8*3600, 9*3600]), trip("pm-inbound", [1, 0], [17*3600, 18*3600]), trip("midday", [1, 0], [11*3600, 12*3600])]);
    assert.deepEqual(computePeakTrips([f], ["lirr:city"]), ["lirr:am", "lirr:pm"]);
  }],
  ["GTFS times beyond 24h never wrap into peak windows", () => {
    const f = feed([trip("30h", [1, 0], [29*3600, 30*3600]), trip("40h", [0, 1], [40*3600, 41*3600]), trip("25h", [1, 0], [24*3600, 25*3600])]);
    assert.deepEqual(computePeakTrips([f], ["lirr:city"]), []);
  }],
  ["peak interval starts included, ends excluded", () => {
    const f = feed([trip("06", [1, 0], [5*3600, 6*3600]), trip("10", [1, 0], [9*3600, 10*3600]), trip("16", [0, 1], [16*3600, 17*3600]), trip("20", [0, 1], [20*3600, 21*3600])]);
    assert.deepEqual(computePeakTrips([f], ["lirr:city"]), ["lirr:06", "lirr:16"]);
  }],
  ["intermediate NYC terminal contributes its actual arrival/departure event", () => {
    const f = feed([trip("through", [1, 2, 0], [5*3600, 6*3600, 7*3600])]);
    assert.deepEqual(computePeakTrips([f], ["lirr:jamaica"]), ["lirr:through"]);
  }],
  ["known peak ids deduplicate and sort across feed predecessors", () => {
    const a = feed([trip("z", [1, 0], [5*3600, 8*3600]), trip("a", [1, 0], [5*3600, 9*3600])]);
    assert.deepEqual(computePeakTrips([a, a], ["lirr:city"]), ["lirr:a", "lirr:z"]);
  }],
  ["compiled bytes deterministic under config and feed insertion order changes", () => {
    const a = configs(), b = configs();
    b.flat = { currency: "USD", agencies: { subway: { source: "https://example.invalid/synthetic-fares", single: 3, effectiveFrom: "2026-01-04" }, path: { single: 3.25, source: "https://example.invalid/synthetic-fares", effectiveFrom: "2026-01-04" } } };
    const fa = feed([trip("z", [1, 0], [5*3600, 8*3600])]), fb = feed([trip("a", [1, 0], [5*3600, 9*3600])]);
    assert.equal(serializeFareTables(compileFares(network(), a, [fa, fb]).tables), serializeFareTables(compileFares({stops:network().stops.toReversed()}, b, [fb, fa]).tables));
  }],
  ["unknown referenced stop ids warn and drop in LIRR and NJT maps", () => {
    const c = configs(); const l = c.lirr as Record<string, unknown>, n = c.njtRail as Record<string, unknown>;
    l.zones = { ...(l.zones as object), "lirr:unknown": "1" }; l.terminals = ["lirr:city", "lirr:unknown"];
    n.stations = { ...(n.stations as object), "njt-rail:unknown": "X" };
    n.fares = { "njt-rail:A": { "njt-rail:unknown": 4, "njt-rail:C": 5 }, "njt-rail:unknown": { "njt-rail:B": 3, "njt-rail:also-unknown": 6 } };
    const { tables, warnings } = compileFares(network(), c, []);
    assert.equal(warnings.length, 3); assert.equal(tables.lirr!.zones["lirr:unknown"], undefined); assert.deepEqual(tables.lirr!.terminals, ["lirr:city"]);
    assert.deepEqual(tables.njtRail!.fares, { "njt-rail:A": { "njt-rail:C": 500 } }); assert.equal(tables.njtRail!.stations["njt-rail:unknown"], undefined);
  }],
  ["NJT fares follow station codes across a stop-id renumbering, never a reused number", () => {
    // Synthetic: the feed renumbered A→Z and gave the old number "njt-rail:A" to a station with code Q.
    const renumbered = { stops: network().stops.map(s => s.id === "njt-rail:A" ? { ...s, id: "njt-rail:Z" } : s).concat({ id: "njt-rail:A", agency: "njt-rail", name: "other", lat: 0, lon: 0, complex: 0, code: "Q" }) };
    const { tables } = compileFares(renumbered, configs(), []);
    assert.deepEqual(tables.njtRail!.fares, { "njt-rail:Z": { "njt-rail:B": 250, "njt-rail:C": 500 } });
    assert.equal(tables.njtRail!.stations["njt-rail:Z"], "A"); assert.equal(tables.njtRail!.stations["njt-rail:A"], undefined);
  }],
  ["unmapped network LIRR stop is a visible gap and warning", () => {
    const c = configs(); delete (c.lirr as {zones:Record<string,string>}).zones["lirr:far"];
    const {tables, warnings} = compileFares(network(), c, []); assert.deepEqual(tables.lirr!.gaps, ["lirr:far"]); assert.match(warnings[0]!, /no zone lirr:far/);
  }],
  ["NJT absence is supported without fabricating fares", () => {
    const c = configs(); delete c.njtRail; const {tables, warnings} = compileFares(network(), c, []);
    assert.equal(tables.njtRail, undefined); assert.match(warnings[0]!, /NJT config absent/);
  }],
  ["NJT symmetry defaults false and malformed values fail", () => {
    const c = configs(), n = c.njtRail as Record<string,unknown>; delete n.symmetric;
    assert.equal(compileFares(network(), c, []).tables.njtRail!.symmetric, false); n.symmetric = "true"; assert.throws(() => compileFares(network(), c, []));
  }],
  ["raw config rejects fractional pennies, bad agencies and bad dates", () => {
    const c = configs(); (c.flat as {agencies:{path:{single:number}}}).agencies.path.single = 3.251; assert.throws(() => compileFares(network(), c, []));
    const wrong = configs(); (wrong.njtRail as Record<string,unknown>).agency = "subway"; assert.throws(() => compileFares(network(), wrong, []));
    const day = configs(); (day.lirr as Record<string,unknown>).effectiveFrom = "2026-02-30"; assert.throws(() => compileFares(network(), day, []));
  }],
  ["conflicting reverse zone pair fails instead of selecting an arbitrary price", () => {
    const c = configs(); (c.lirr as {fares:Record<string,unknown>}).fares["4|1"] = {peak:1,offPeak:1}; assert.throws(() => compileFares(network(), c, []));
  }],
  ["NJT printed conditions become route rules; notes are dropped; unknown wording drops the fare", () => {
    const c = configs();
    (c.njtRail as Record<string, unknown>).fareConditions = { "njt-rail:A": {
      "njt-rail:B": "Travel via the Waterfront Connection between Newark Penn and Hoboken, rather than transferring at Secaucus.",
      "njt-rail:C": "Some new wording NJT might print one day." } };
    (c.njtRail as { fares: Record<string, Record<string, number>> }).fares["njt-rail:B"] = { "njt-rail:A": 2.5 };
    (c.njtRail as Record<string, unknown>).fareConditions = { ...(c.njtRail as { fareConditions: object }).fareConditions,
      "njt-rail:B": { "njt-rail:A": "Quoted for a direct single-train journey: B to A (NEC). Use the quoted total without adding per-leg fares or airport fees." } };
    const { tables, warnings } = compileFares(network(), c, []);
    assert.deepEqual(tables.njtRail!.conditions, { "njt-rail:A": { "njt-rail:B": "waterfront" } });
    assert.equal(tables.njtRail!.fares["njt-rail:B"]!["njt-rail:A"], 250);
    assert.equal(tables.njtRail!.fares["njt-rail:A"]!["njt-rail:C"], undefined);
    assert.ok(warnings.some((w) => w.includes("unrecognised condition")));
    assert.equal(njtRouteOf("Travel to New York Penn via Secaucus, changing from the lower to the upper level."), "secaucus");
    assert.equal(njtRouteOf("Primary $5.05 fare requires a direct train between Newark Penn and Secaucus Upper Level."), "direct");
    assert.equal(njtRouteOf("Airport fare includes the printed $8.50 station access fee; do not add that fee again."), null);
  }],
  ["NJT tariff compiles to current ids: exception rows before hub tables, Waterfront continuations, zone fares", () => {
    const warnings: string[] = [];
    const { tariff, stations } = compileNjtTariff(tariffNetwork(), tariffConfig(), (w) => warnings.push(w));
    assert.deepEqual(warnings, []);
    assert.deepEqual(tariff.zones, { "njt-rail:a": "1", "njt-rail:b": "2", "njt-rail:c": "2", "njt-rail:d": "3" });
    assert.deepEqual(tariff.zoneFares, { "1|1": 265, "1|2": 365, "2|2": 265, "1|3": 505, "2|3": 365, "3|3": 265 });
    assert.deepEqual(tariff.pairs["njt-rail:a"]!["njt-rail:h"], [{ cents: 450 }]); // exception row; the hub table's 505 never applies
    assert.deepEqual(tariff.pairs["njt-rail:c"]!["njt-rail:h"], [{ cents: 630 }]);
    assert.deepEqual(tariff.pairs["njt-rail:c"]!["njt-rail:d"], [{ cents: 420 }]);
    assert.deepEqual(tariff.pairs["njt-rail:d"]!["njt-rail:w"], [{ cents: 975, route: "secaucus" }, { cents: 420, route: "waterfront" }]);
    assert.equal(stations["njt-rail:np"], "NP"); // every station keeps its code for the route rules
  }],
  ["NJT tariff: unknown codes warn and drop; a station in two zones, bad ids and unknown routes fail", () => {
    const c = tariffConfig(); (c.pairFares as { fares: unknown[][] }[])[0]!.fares.push(["njt-rail@ZZ", "njt-rail@A", 3]);
    const warnings: string[] = [];
    const { tariff } = compileNjtTariff(tariffNetwork(), c, (w) => warnings.push(w));
    assert.deepEqual(warnings, ["fares: NJT tariff station njt-rail@ZZ is not in the network"]); assert.equal(tariff.pairs["njt-rail:a"]!["njt-rail:zz"], undefined);
    const twice = tariffConfig(); (twice.zones as Record<string, string[]>)["3"]!.push("njt-rail@A");
    assert.throws(() => compileNjtTariff(tariffNetwork(), twice, () => {}), /zones 1 and 3/);
    const rawId = tariffConfig(); (rawId.zones as Record<string, string[]>)["1"] = ["njt-rail:105"];
    assert.throws(() => compileNjtTariff(tariffNetwork(), rawId, () => {}), /station code/);
    const route = tariffConfig(); (route.pairFares as { fares: unknown[][] }[])[1]!.fares[0]![3] = "scenic";
    assert.throws(() => compileNjtTariff(tariffNetwork(), route, () => {}), /unknown route/);
  }],
  ["NJT tariff gate: a collected fare that disagrees with the tariff stops the build", () => {
    const net = { stops: [...network().stops.filter((s) => s.agency === "lirr"), ...tariffNetwork().stops] };
    const collected = (cents: number) => ({ ...configs(), njtTariff: tariffConfig(), njtRail: { agency: "njt-rail", currency: "USD", effectiveFrom: "2026-07-01", source: "https://example.invalid/synthetic-fares",
      stations: { "njt-rail:a": "A", "njt-rail:d": "D", "njt-rail:h": "H", "njt-rail:w": "W" },
      fares: { "njt-rail:a": { "njt-rail:d": cents }, "njt-rail:h": { "njt-rail:w": 12.34 } } } });
    const { tables } = compileFares(net, collected(5.05), []);
    assert.equal(tables.njtRail!.tariff!.zoneFares["1|3"], 505); assert.equal(tables.njtRail!.fares["njt-rail:h"]!["njt-rail:w"], 1234);
    assert.equal(tables.njtRail!.sources!["synthetic tariff"], "https://example.invalid/synthetic-tariff.pdf");
    assert.throws(() => compileFares(net, collected(5), []), /disagrees with 1 collected fare[\s\S]*A->D: collected 500, tariff 505/);
  }],
  ["NJT tariff alone makes the NJT table, and the compiled bytes stay deterministic", () => {
    const net = { stops: [...network().stops.filter((s) => s.agency === "lirr"), ...tariffNetwork().stops] };
    const c = { ...configs(), njtTariff: tariffConfig() }; delete c.njtRail;
    const a = serializeFareTables(compileFares(net, c, []).tables), b = serializeFareTables(compileFares({ stops: net.stops.toReversed() }, c, []).tables);
    assert.equal(a, b); assert.equal(JSON.parse(a).njtRail.tariff.pairs["njt-rail:b"]["njt-rail:d"][0].cents, 180);
  }],
];
