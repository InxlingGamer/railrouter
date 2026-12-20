import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { decodeTimetable, fromServiceSeconds, type Network, type ServiceDayTimetable } from "@railrouter/core";
import { decodeFeedMessage, ProtoReader } from "../../../src/decode.ts";
import { matchLirr, matchSubway, nyctIdentity } from "../../../src/match.ts";
import { RealtimeState } from "../../../src/state.ts";
import type { FeedMessage, RealtimeTripUpdate, StopTimeUpdate } from "../../../src/model.ts";
export type Register = (name: string, test: () => void) => unknown;
const fixture = (name: string) => readFileSync(new URL(`../recorded-20261009/${name}`, import.meta.url));
const v = (n: bigint | number): number[] => { let x = BigInt(n), b: number[] = []; do { const byte = Number(x & 127n); x >>= 7n; b.push(byte | (x ? 128 : 0)); } while (x); return b; };
const field = (n: number, value: number[] | string | number | bigint): number[] => {
  if (typeof value === "number" || typeof value === "bigint") return [...v(n * 8), ...v(value)];
  const b = typeof value === "string" ? [...new TextEncoder().encode(value)] : value;
  return [...v(n * 8 + 2), ...v(b.length), ...b];
};
const header = field(1, [...field(1, "2.0"), ...field(3, 1791568049)]);
const bytes = (...parts: number[][]) => Uint8Array.from(parts.flat());
const recorded = (name: string) => decodeFeedMessage(fixture(`${name}.pb`));
export function decoderCases(it: Register): void {
  it("decodes recorded LIRR counts and hand-inspected negative delay/track fields", () => {
    const f = recorded("lirr"); assert.equal(f.entity.length, 182); assert.equal(f.entity.filter(e => e.tripUpdate).length, 118);
    assert.equal(f.header.timestamp, 1791568049);
    const u = f.entity[0]!.tripUpdate!;
    assert.equal(u.trip.tripId, "GO202_26_809"); assert.equal(u.trip.startDate, "20261009");
    assert.deepEqual(u.stopTimeUpdate[0]!.railroad, { track: "4", trainStatus: "" });
    assert.equal(u.stopTimeUpdate[1]!.arrival!.delay, -20); assert.equal(u.stopTimeUpdate[0]!.stopId, "113");
    assert.equal(f.entity.flatMap(e => e.tripUpdate?.stopTimeUpdate ?? []).filter(s => s.railroad).length, 1338);
  });
  it("decodes recorded ACE NYCT trip and stop extensions", () => {
    const f = recorded("subway-ace"); assert.equal(f.entity.length, 236); assert.equal(f.entity.filter(e => e.tripUpdate).length, 118);
    assert.equal(f.header.timestamp, 1791568045);
    assert.deepEqual(f.entity[0]!.tripUpdate!.trip.nyct, { trainId: "1A 1215 207/FAR", isAssigned: true, direction: 3 });
    assert.equal(f.entity[0]!.tripUpdate!.trip.tripId, "073500_A..S58R");
    assert.deepEqual(f.entity[0]!.tripUpdate!.stopTimeUpdate[0]!.nyct, { scheduledTrack: "F3", actualTrack: "F3" });
  });
  it("decodes recorded numbered subway feed", () => {
    const f = recorded("subway-123456s"); assert.equal(f.entity.length, 379); assert.equal(f.entity.filter(e => e.tripUpdate).length, 232);
    assert.equal(f.entity[0]!.tripUpdate!.trip.tripId, "072800_1..N15R");
    assert.equal(f.entity[0]!.tripUpdate!.stopTimeUpdate[0]!.stopId, "142N");
    assert.deepEqual(f.entity[0]!.tripUpdate!.stopTimeUpdate[0]!.nyct, { scheduledTrack: "4" });
  });
  it("reads multibyte varints, signed int32/int64 and zigzag", () => {
    assert.equal(new ProtoReader(bytes(v(300))).uint(), 300);
    assert.equal(new ProtoReader(bytes(v(2 ** 40))).uint(), 2 ** 40);
    assert.equal(new ProtoReader(bytes(v(0xffffffffffffffffn))).int32(), -1);
    assert.equal(new ProtoReader(bytes(v(0xffffffffffffffffn))).int64(), -1);
    assert.equal(new ProtoReader(bytes(v(599))).sint(), -300);
    assert.equal(new ProtoReader(bytes(v(600))).sint(), 300);
  });
  it("decodes nested added trip and both extension messages", () => {
    const stop = [...field(1, 4), ...field(4, "237"), ...field(2, field(2, 1791568100)), ...field(1005, [...field(1, "7"), ...field(2, "ON TIME")])];
    const u = [...field(1, [...field(1, "extra"), ...field(4, 1)]), ...field(2, stop)];
    const f = decodeFeedMessage(bytes(header, field(2, [...field(1, "e"), ...field(3, u)])));
    assert.equal(f.entity[0]!.tripUpdate!.trip.scheduleRelationship, 1);
    assert.deepEqual(f.entity[0]!.tripUpdate!.stopTimeUpdate[0]!.railroad, { track: "7", trainStatus: "ON TIME" });
  });
  it("decodes vehicle float/double position and alert selectors/translations", () => {
    const buf = new ArrayBuffer(12), view = new DataView(buf); view.setFloat32(0, 40.5, true); view.setFloat64(4, 1234.5, true);
    const position = [...v(13), ...new Uint8Array(buf, 0, 4), ...v(21), ...new Uint8Array(buf, 0, 4), ...v(33), ...new Uint8Array(buf, 4, 8)];
    const alert = [...field(1, field(1, 123)), ...field(5, [...field(2, "A"), ...field(5, "A27N")]), ...field(10, field(1, [...field(1, "No service"), ...field(2, "en")]))];
    const f = decodeFeedMessage(bytes(header, field(2, [...field(1, "vehicle"), ...field(4, field(2, position))]), field(2, [...field(1, "alert"), ...field(5, alert)])));
    assert.equal(f.entity[0]!.vehicle!.position!.latitude, 40.5); assert.equal(f.entity[0]!.vehicle!.position!.odometer, 1234.5);
    assert.equal(f.entity[1]!.alert!.headerText!.translation[0]!.text, "No service"); assert.equal(f.entity[1]!.alert!.informedEntity[0]!.stopId, "A27N");
  });
  it("safely skips all unknown wire formats including groups", () => {
    const unknown = [...field(100, 1), ...field(101, "unknown"), ...v(102 * 8 + 1), ...Array(8).fill(0), ...v(103 * 8 + 5), ...Array(4).fill(0), ...v(104 * 8 + 3), ...field(1, 12), ...v(104 * 8 + 4)];
    assert.deepEqual(decodeFeedMessage(bytes(header, unknown)), decodeFeedMessage(bytes(header)));
  });
  it("rejects truncation at each byte of a required nested message", () => {
    const b = bytes(header, field(2, [...field(1, "e"), ...field(3, field(1, field(1, "trip")))]));
    for (let i = 0; i < b.length; i++) if (i !== header.length) assert.throws(() => decodeFeedMessage(b.subarray(0, i)));
  });
  it("rejects invalid tags, wires, groups, oversized varints and unsafe integers", () => {
    for (const b of [bytes(header, [0]), bytes(header, [15]), bytes(header, [8, 0]), bytes(header, [...v(803), ...v(812)]), bytes(header, [...v(803)]), bytes(header, [128]), bytes(header, [...Array(10).fill(128)])]) assert.throws(() => decodeFeedMessage(b));
    assert.throws(() => new ProtoReader(bytes(v(2n ** 63n))).uint());
    assert.throws(() => new ProtoReader(bytes([...Array(9).fill(255), 2])).varint());
  });
}
function synthetic(): { network: Network; tt: ServiceDayTimetable } {
  const network: Network = { version: "synthetic", builtAt: "", agencies: [], complexes: [], transfers: [], feeds: [], floorSec: 300, routes: [{ id: "lirr:1", agency: "lirr", mode: "rail", shortName: "1", longName: "", color: "", textColor: "" }, { id: "subway:A", agency: "subway", mode: "subway", shortName: "A", longName: "", color: "", textColor: "" }], stops: ["lirr:a", "lirr:b", "subway:A01N", "subway:A02N"].map(id => ({ id, agency: id.startsWith("lirr") ? "lirr" : "subway", name: "", lat: 0, lon: 0, complex: 0 })) };
  const tt: ServiceDayTimetable = { date: "20261101", networkVersion: "synthetic", trips: [{ id: "lirr:t", route: 0, headsign: "", trainNumber: "1", directionId: 0 }, { id: "subway:prefix_006000_A..N01R", route: 1, headsign: "", trainNumber: "", directionId: 0 }], patterns: [0, 1].map(i => ({ route: i, stops: Int32Array.from([i * 2, i * 2 + 1]), sequences: Int32Array.from([3, 9]), flags: new Uint8Array(2), trips: Int32Array.of(i), arrivals: Int32Array.from([3600, 4200]), departures: Int32Array.from([3600, 4200]) })) };
  return { network, tt };
}
function input(tripId = "t", stops: StopTimeUpdate[] = [{ stopId: "a", departure: { time: 1791568000 } }], relationship = 0): FeedMessage {
  return { header: { gtfsRealtimeVersion: "2.0", timestamp: 1791568049 }, entity: [{ id: "e", tripUpdate: { trip: { tripId, startDate: "20261101", routeId: tripId === "t" || tripId === "extra" ? "1" : "A", scheduleRelationship: relationship }, stopTimeUpdate: stops } }] };
}
export function matcherCases(it: Register): void {
  it("pins snapshot normalization counts against the recorded static generation", () => {
    const network = JSON.parse(gunzipSync(fixture("network.json.gz")).toString()) as Network;
    for (const [name, accepted, unmatched, ambiguous] of [["lirr", 117, 1, 0], ["subway-ace", 109, 5, 4], ["subway-123456s", 229, 3, 0]] as const) {
      const f = recorded(name), tt = decodeTimetable(gunzipSync(fixture(`${name === "lirr" ? "lirr" : "subway"}.bin.gz`)));
      const r = (name === "lirr" ? matchLirr : matchSubway)(f, [tt], network);
      assert.equal(r.matched.length, accepted); assert.equal(r.unmatched.length, unmatched); assert.equal(r.ambiguous.length, ambiguous);
      assert.ok(r.matched.every(u => u.serviceDate === "20261009" && u.observedAtMs === f.header.timestamp! * 1000));
      if (name === "lirr") assert.equal(f.entity.filter(e => e.tripUpdate && tt.trips.some(t => t.id === `lirr:${e.tripUpdate!.trip.tripId}`)).length, 117);
    }
  });
  it("matches LIRR exact id/date and preserves original sequences", () => { const { tt, network } = synthetic(); const r = matchLirr(input(), [tt], network); assert.equal(r.matched[0]!.tripId, "lirr:t"); assert.equal(r.matched[0]!.stops[0]!.stopSequence, 3); });
  it("does not infer service date from upstream clock or match another day", () => { const { tt, network } = synthetic(); const f = input(); delete f.entity[0]!.tripUpdate!.trip.startDate; assert.equal(matchLirr(f, [tt], network).unmatched.length, 1); f.entity[0]!.tripUpdate!.trip.startDate = "20261102"; assert.equal(matchLirr(f, [tt], network).matched.length, 0); });
  it("uses NYCT departure/direction instead of full path suffix", () => { const { tt, network } = synthetic(); const r = matchSubway(input("006000_A..N99R", [{ stopId: "A01N" }]), [tt], network); assert.equal(r.matched[0]!.tripId, tt.trips[1]!.id); assert.deepEqual(nyctIdentity("150000_A..S99R"), { hundredths: 150000, direction: 1 }); });
  it("fails closed on ambiguous subway candidates", () => { const { tt, network } = synthetic(); tt.trips.push({ ...tt.trips[1]!, id: "subway:other_006000_A..N02R" }); tt.patterns.push({ ...tt.patterns[1]!, trips: Int32Array.of(2) }); const r = matchSubway(input("006000_A..N99R", []), [tt], network); assert.equal(r.matched.length, 0); assert.equal(r.ambiguous[0]!.candidates.length, 2); });
  it("rejects contradictory direction and wrong route", () => { const { tt, network } = synthetic(); const f = input("006000_A..N99R", []); f.entity[0]!.tripUpdate!.trip.nyct = { direction: 3 }; assert.equal(matchSubway(f, [tt], network).unmatched.length, 1); f.entity[0]!.tripUpdate!.trip.nyct = {}; f.entity[0]!.tripUpdate!.trip.routeId = "bus"; assert.equal(matchSubway(f, [tt], network).unmatched.length, 1); });
  it("normalizes cancellation and skipped stops without inventing times", () => { const { tt, network } = synthetic(); const r = matchLirr(input("t", [{ stopId: "b", scheduleRelationship: 1 }], 3), [tt], network); assert.equal(r.matched[0]!.status, "canceled"); assert.deepEqual(r.matched[0]!.stops[0], { stopId: "lirr:b", stopSequence: 9, skipped: true }); });
  it("converts event delays with DST-safe scheduled times and honors NO_DATA", () => { const { tt, network } = synthetic(); const r = matchLirr(input("t", [{ stopSequence: 3, departure: { delay: -30 } }, { stopId: "b", scheduleRelationship: 2, arrival: { time: 123 } }]), [tt], network); assert.equal(r.matched[0]!.stops[0]!.departureMs, fromServiceSeconds(tt.date, 3570)); assert.equal(r.matched[0]!.stops[1]!.arrivalMs, undefined); });
  it("admits added trips only with known route/stops and ordered absolute times", () => { const { tt, network } = synthetic(); const f = input("extra", [{ stopId: "a", stopSequence: 1, departure: { time: 100 } }, { stopId: "b", stopSequence: 2, arrival: { time: 200 } }], 1); assert.equal(matchLirr(f, [tt], network).matched[0]!.status, "added"); for (const change of [() => { f.entity[0]!.tripUpdate!.trip.routeId = "bus"; }, () => { f.entity[0]!.tripUpdate!.trip.routeId = "1"; f.entity[0]!.tripUpdate!.stopTimeUpdate[1]!.arrival = {}; }, () => { f.entity[0]!.tripUpdate!.stopTimeUpdate[1]!.arrival = { time: 50 }; }]) { change(); assert.equal(matchLirr(f, [tt], network).matched.length, 0); } });
  it("skips unknown stops of a matched trip; rejects unsupported relationships and missing timestamp", () => { const { tt, network } = synthetic(); const unknownStop = matchLirr(input("t", [{ stopId: "unknown" }]), [tt], network); assert.equal(unknownStop.matched.length, 1); assert.equal(unknownStop.matched[0]!.stops.length, 0); assert.equal(matchLirr(input("t", [], 2), [tt], network).unmatched.length, 1); const f = input(); delete f.header.timestamp; assert.equal(matchLirr(f, [tt], network).unmatched.length, 1); });
  it("ignores occurrences absent from the static pattern and rejects unsafe event milliseconds", () => { const { tt, network } = synthetic(); const conflicting = matchLirr(input("t", [{ stopId: "b", stopSequence: 3 }]), [tt], network); assert.equal(conflicting.matched.length, 1); assert.equal(conflicting.matched[0]!.stops.length, 0); assert.equal(matchLirr(input("t", [{ stopId: "a", arrival: { time: Number.MAX_SAFE_INTEGER } }]), [tt], network).matched.length, 0); });
  it("matches v2 ids whose path is a destination name, taking direction from the NYCT extension", () => {
    // Synthetic, shaped like v2 7-train ids observed 2026-11-06 ("027750_7..MAIN ST34", NYCT direction SOUTH).
    assert.deepEqual(nyctIdentity("027750_7..MAIN ST34"), { hundredths: 27750 });
    assert.deepEqual(nyctIdentity("000000_7..SHEA"), { hundredths: 0 });
    assert.deepEqual(nyctIdentity("078800_L..S"), { hundredths: 78800, direction: 1 });
    const { tt, network } = synthetic();
    const f = input("006000_A..MAIN ST34", [{ stopId: "A01N" }]);
    f.entity[0]!.tripUpdate!.trip.nyct = { direction: 1 };
    assert.equal(matchSubway(f, [tt], network).matched[0]!.tripId, tt.trips[1]!.id);
    f.entity[0]!.tripUpdate!.trip.nyct = { direction: 3 };
    assert.equal(matchSubway(f, [tt], network).matched.length, 0);
  });
  it("places a v2 subway update by stop id when its path-based stop_sequence differs from the timetable", () => {
    // Synthetic: static A02N is sequence 9; NYCT v2 numbers it 12 along a rerouted path.
    const { tt, network } = synthetic();
    const r = matchSubway(input("006000_A..N99R", [{ stopId: "A02N", stopSequence: 12, departure: { delay: 60 } }]), [tt], network);
    assert.deepEqual(r.matched[0]!.stops, [{ stopId: "subway:A02N", stopSequence: 9, skipped: false, departureMs: fromServiceSeconds(tt.date, 4260) }]);
    // A matching sequence still wins, and LIRR keeps requiring both to agree.
    assert.equal(matchSubway(input("006000_A..N99R", [{ stopId: "A01N", stopSequence: 3 }]), [tt], network).matched[0]!.stops[0]!.stopSequence, 3);
    assert.equal(matchLirr(input("t", [{ stopId: "b", stopSequence: 12 }]), [tt], network).matched[0]!.stops.length, 0);
  });
  it("rejects added collisions and unknown or untimed passenger stops", () => { const { tt, network } = synthetic(); const stops = [{ stopId: "a", departure: { time: 100 } }, { stopId: "b", arrival: { time: 200 } }]; assert.equal(matchLirr(input("t", stops, 1), [tt], network).matched.length, 0); assert.equal(matchLirr(input("extra", [{ stopId: "unknown", departure: { time: 100 } }, stops[1]!], 1), [tt], network).matched.length, 0); assert.equal(matchLirr(input("extra", [{ stopId: "a", departure: { delay: 0 } }, stops[1]!], 1), [tt], network).matched.length, 0); });
  it("matches after-midnight NYCT instances against their service date", () => { const { tt, network } = synthetic(); tt.trips[1]!.id = "subway:prefix_150000_A..N01R"; tt.patterns[1]!.arrivals = Int32Array.from([90000, 90600]); tt.patterns[1]!.departures = Int32Array.from([90000, 90600]); const f = input("150000_A..N99R", [{ stopSequence: 3, departure: { delay: 60 } }]); const r = matchSubway(f, [tt], network); assert.equal(r.matched[0]!.serviceDate, "20261101"); assert.equal(r.matched[0]!.stops[0]!.departureMs, fromServiceSeconds(tt.date, 90060)); });
  it("matches NYCT trips dated by calendar day after midnight to the previous service day", () => {
    // Live feed 2026-10-12: "000800_A..N04R" with start 20261012 is the static 20261011 trip leaving at 24:08 (144800).
    const { tt, network } = synthetic(); tt.trips[1]!.id = "subway:prefix_144800_A..N01R"; tt.patterns[1]!.arrivals = Int32Array.from([86880, 87480]); tt.patterns[1]!.departures = Int32Array.from([86880, 87480]);
    const f = input("000800_A..N99R", [{ stopSequence: 3, departure: { delay: 60 } }]); f.entity[0]!.tripUpdate!.trip.startDate = "20261102";
    const r = matchSubway(f, [tt], network);
    assert.equal(r.matched[0]!.tripId, "subway:prefix_144800_A..N01R"); assert.equal(r.matched[0]!.serviceDate, "20261101"); assert.equal(r.matched[0]!.stops[0]!.departureMs, fromServiceSeconds("20261101", 86940));
    // Only the immediately preceding service day is tried.
    f.entity[0]!.tripUpdate!.trip.startDate = "20261103"; assert.equal(matchSubway(f, [tt], network).matched.length, 0);
  });
  it("resolves a 24:00+ NYCT id on the calendar date to the instance nearest the feed time", () => {
    // Live feed 2026-10-12 00:05: "144000_6..N04X001" with start 20261012 is the 20261011 trip at 24:00, not tonight's.
    const { tt, network } = synthetic(); tt.trips[1]!.id = "subway:prefix_144000_A..N01R"; tt.patterns[1]!.arrivals = Int32Array.from([86400, 87000]); tt.patterns[1]!.departures = Int32Array.from([86400, 87000]);
    const next: ServiceDayTimetable = { ...tt, date: "20261102" };
    const f = input("144000_A..N99R", [{ stopSequence: 3, departure: { delay: 0 } }]); f.entity[0]!.tripUpdate!.trip.startDate = "20261102";
    f.header.timestamp = Math.round(fromServiceSeconds("20261101", 86700) / 1000);
    assert.equal(matchSubway(f, [tt, next], network).matched[0]!.serviceDate, "20261101");
    f.header.timestamp = Math.round(fromServiceSeconds("20261102", 86100) / 1000);
    assert.equal(matchSubway(f, [tt, next], network).matched[0]!.serviceDate, "20261102");
  });
  it("trusts the NYCT trip id and extension over a contradicting generic direction_id", () => {
    // L feed 2026-10-12: "000200_L..S", NYCT direction SOUTH, direction_id 0.
    const { tt, network } = synthetic(); tt.trips[1]!.id = "subway:prefix_006000_A..S01R"; tt.trips[1]!.directionId = 1;
    const f = input("006000_A..S99R", [{ stopId: "A01N" }]); f.entity[0]!.tripUpdate!.trip.directionId = 0; f.entity[0]!.tripUpdate!.trip.nyct = { direction: 3 };
    assert.equal(matchSubway(f, [tt], network).matched[0]!.tripId, "subway:prefix_006000_A..S01R");
    f.entity[0]!.tripUpdate!.trip.nyct = { direction: 1 }; assert.equal(matchSubway(f, [tt], network).unmatched[0]!.reason, "invalid/conflicting NYCT departure or direction");
  });
}
export function lifecycleCases(it: Register): void {
  const setup = () => { const { tt } = synthetic(); return { tt, state: new RealtimeState([tt]), observed: fromServiceSeconds(tt.date, 3600) }; };
  const u = (at: number, status: RealtimeTripUpdate["status"] = "scheduled", skipped = false): RealtimeTripUpdate => ({ feed: "lirr", tripId: "lirr:t", serviceDate: "20261101", observedAtMs: at, status, stops: [{ stopId: "lirr:a", stopSequence: 3, departureMs: at + 10000, skipped, track: "4" }] });
  it("expires predictions strictly after five minutes and stales after ninety seconds", () => { const { state, observed } = setup(); assert.equal(state.isStale("lirr", observed), true); state.apply({ feed: "lirr", observedAtMs: observed, updates: [u(observed)] }, observed); assert.equal(state.isStale("lirr", observed + 90000), false); assert.equal(state.isStale("lirr", observed + 90001), true); assert.equal(state.getUpdates(observed + 300000).length, 1); assert.equal(state.getUpdates(observed + 300001).length, 0); });
  it("retains cancellation until scheduled end plus thirty minutes", () => { const { state, tt, observed } = setup(); state.apply({ feed: "lirr", observedAtMs: observed, updates: [u(observed, "canceled")] }, observed); const end = fromServiceSeconds(tt.date, 4200) + 1800000; assert.equal(state.getUpdates(end)[0]!.status, "canceled"); assert.equal(state.getUpdates(end)[0]!.stops.length, 0); assert.equal(state.getUpdates(end + 1).length, 0); });
  it("retains skips while removing stale predictions and tracks", () => { const { state, observed } = setup(); state.apply({ feed: "lirr", observedAtMs: observed, updates: [u(observed, "scheduled", true)] }, observed); assert.deepEqual(state.getUpdates(observed + 300001)[0]!.stops, [{ stopId: "lirr:a", stopSequence: 3, skipped: true }]); });
  it("newer explicit instance updates supersede controls, omissions do not", () => { const { state, observed } = setup(); state.apply({ feed: "lirr", observedAtMs: observed, updates: [u(observed, "canceled")] }, observed); state.apply({ feed: "lirr", observedAtMs: observed + 1000, updates: [] }, observed + 1000); assert.equal(state.getUpdates(observed + 1000)[0]!.status, "canceled"); state.apply({ feed: "lirr", observedAtMs: observed + 2000, updates: [u(observed + 2000)] }, observed + 2000); assert.equal(state.getUpdates(observed + 2000)[0]!.status, "scheduled"); });
  it("ignores out-of-order/equal updates and isolates service-date instances", () => { const { state, observed } = setup(); state.apply({ feed: "lirr", observedAtMs: observed, updates: [u(observed, "canceled")] }, observed); state.apply({ feed: "lirr", observedAtMs: observed - 1000, updates: [u(observed - 1000)] }, observed); state.apply({ feed: "lirr", observedAtMs: observed, updates: [u(observed)] }, observed); assert.equal(state.getUpdates(observed)[0]!.status, "canceled"); const next = { ...u(observed + 1000), serviceDate: "20261102" }; state.apply({ feed: "lirr", observedAtMs: observed + 1000, updates: [next] }, observed + 1000); assert.equal(state.getUpdates(observed + 1000).length, 2); });
  it("copies input/output and accepts empty snapshots for freshness", () => { const { state, observed } = setup(); const update = u(observed); state.apply({ feed: "lirr", observedAtMs: observed, updates: [update] }, observed); update.status = "canceled"; const output = state.getUpdates(observed); output[0]!.status = "added"; assert.equal(state.getUpdates(observed)[0]!.status, "scheduled"); state.apply({ feed: "subway", observedAtMs: observed, updates: [] }, observed); assert.equal(state.isStale("subway", observed), false); });
  it("rejects control updates without static end and mixed feed/timestamp atomically", () => { const { state, observed } = setup(); const bad = { ...u(observed, "canceled"), serviceDate: "20261102" }; assert.throws(() => state.apply({ feed: "lirr", observedAtMs: observed, updates: [bad] }, observed)); assert.equal(state.isStale("lirr", observed), true); assert.throws(() => state.apply({ feed: "subway", observedAtMs: observed, updates: [u(observed)] }, observed)); });
}

