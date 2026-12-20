import fc from "fast-check";
import { addDays, serviceDayOriginMs } from "@railrouter/core";
import type { Pattern } from "@railrouter/core";
import type { ValidationContext } from "../../src/context.ts";
import { network, query, timetable } from "./networks.ts";

/** Small raw networks for engine/reference comparisons; trips in a pattern never overtake. */
export function arbitraryNetwork(): fc.Arbitrary<ValidationContext> {
  const pattern = fc.record({
    stops: fc.array(fc.integer({ min: 0, max: 3 }), { minLength: 2, maxLength: 4 }),
    start: fc.integer({ min: -1800, max: 93000 }),
    run: fc.integer({ min: 60, max: 900 }),
    dwell: fc.integer({ min: 0, max: 120 }),
    headway: fc.integer({ min: 60, max: 900 }),
    count: fc.integer({ min: 1, max: 2 }),
    flags: fc.array(fc.integer({ min: 0, max: 15 }), { minLength: 4, maxLength: 4 }),
  });
  return fc.record({
    date: fc.constantFrom("20261013", "20261031", "20261101", "20270313"),
    dayCount: fc.integer({ min: 1, max: 2 }),
    patterns: fc.array(pattern, { minLength: 1, maxLength: 3 }),
    edges: fc.array(fc.record({ from: fc.integer({ min: 0, max: 3 }), to: fc.integer({ min: 0, max: 3 }),
      requiredSec: fc.integer({ min: 0, max: 1000 }) }), { maxLength: 4 }),
    departure: fc.integer({ min: -1800, max: 93000 }),
    buffer: fc.integer({ min: 0, max: 900 }),
    maxTransfers: fc.integer({ min: 0, max: 2 }),
    origin: fc.integer({ min: 0, max: 3 }),
    destination: fc.integer({ min: 0, max: 3 }),
    pairMin: fc.integer({ min: 300, max: 1200 }),
    bidirectional: fc.boolean(),
  }).map((input) => {
    const net = network(["path:0", "path:1", "path:2", "path:3"]);
    for (const edge of input.edges) net.transfers.push({ ...edge, walkSec: 0, kind: "street", source: "synthetic" });
    const days = Array.from({ length: input.dayCount }, (_, d) => {
      const day = timetable(addDays(input.date, d));
      input.patterns.forEach((seed, pi) => {
        const trips: number[] = [];
        const arrivals: number[] = [];
        const departures: number[] = [];
        for (let t = 0; t < seed.count; t++) {
          trips.push(day.trips.length);
          day.trips.push({ id: `path:p${pi}-t${t}`, route: 0, headsign: "Test", trainNumber: "", directionId: 0 });
          seed.stops.forEach((_, i) => {
            const arrival = seed.start + t * seed.headway + i * (seed.run + seed.dwell);
            arrivals.push(arrival);
            departures.push(arrival + seed.dwell);
          });
        }
        const p: Pattern = { route: 0, stops: Int32Array.from(seed.stops), sequences: Int32Array.from(seed.stops.map((_, i) => 2 * i + 1)),
          flags: Uint8Array.from(seed.flags.slice(0, seed.stops.length)), trips: Int32Array.from(trips),
          arrivals: Int32Array.from(arrivals), departures: Int32Array.from(departures) };
        day.patterns.push(p);
      });
      return day;
    });
    const q = query(net, input.date, input.departure);
    q.originStops = [net.stops[input.origin]!.id];
    q.destinationStops = [net.stops[input.destination]!.id];
    q.maxTransfers = input.maxTransfers;
    q.bufferSec = input.buffer;
    // Also exercise a later absolute departure with both service dates present.
    q.departAfterMs = serviceDayOriginMs(input.date) + input.departure * 1000;
    return { network: net, days, query: q, rules: { floorSec: 300,
      pairRules: [{ id: "synthetic-pair", a: ["path:1"], b: ["path:2"], minSec: input.pairMin, bidirectional: input.bidirectional }] } };
  });
}
