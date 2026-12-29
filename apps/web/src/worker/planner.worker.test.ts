import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";
import { describe, it } from "vitest";
import * as core from "@railrouter/core";
import * as engine from "@railrouter/engine";
import * as realtime from "@railrouter/realtime";
import * as verify from "@railrouter/verify";
import * as fares from "@railrouter/fares";
import { RecoveryState } from "./recovery-state";
import { parseFrame } from "./relay-frame";
import type { PlannerApi } from "./planner.worker";

// Synthetic timetable and in-memory transport; execute the actual worker API with its clock injected.
const date = "20261013";
const tripId = "njt-rail:2147722";
const at = (h: number, m: number) => core.wallClockToMs(date, h, m);
const network: core.Network = {
  version: "test", builtAt: "", agencies: [], feeds: ["njt-rail-api", "njt-rail"].map((id, i) => ({ id, fetchedAt: `2026-10-13T0${i}:00:00Z`, sha256: "", firstDate: "", lastDate: "" })), floorSec: 300, transfers: [],
  complexes: ["union-nj", "ny-penn"].map((id, i) => ({ id, name: id, locality: "", aliases: [], agencies: ["njt-rail"], lat: 0, lon: 0, stops: [i] })),
  stops: ["105", "0"].map((id, i) => ({ id: `njt-rail:${id}`, agency: "njt-rail", name: id, lat: 0, lon: 0, complex: i })),
  routes: [{ id: "njt-rail:1", agency: "njt-rail", mode: "rail", shortName: "rail", longName: "", color: "000000", textColor: "FFFFFF" }],
};
const timetable: core.ServiceDayTimetable = {
  date, networkVersion: "test", trips: [{ id: tripId, route: 0, headsign: "Penn", trainNumber: "3833", directionId: 0 }],
  patterns: [{ route: 0, stops: Int32Array.of(0, 1), sequences: Int32Array.of(1, 2), flags: new Uint8Array(2), trips: Int32Array.of(0), arrivals: Int32Array.of(87840, 88680), departures: Int32Array.of(87840, 88680) }],
};
const manifest = {
  generation: "test", builtAt: "", network: "network.gz", rules: "rules.json", fares: "fares.json", coverage: {},
  days: Object.fromEntries(["20261011", "20261012", date, "20261014", "20261015"].map((d) => [d, { "njt-rail": { file: `${d}.gz`, coverage: "full", feedId: "njt-rail-api" } }])),
};
const query = (ms = at(23, 40)): core.PlanQuery => ({ originStops: [network.stops[0]!.id], destinationStops: [network.stops[1]!.id], departAfterMs: ms, bufferSec: 0, maxTransfers: 0, windowSec: 7200 });

function frame(parts: { name: string; body: unknown }[]): Uint8Array {
  const enc = new TextEncoder();
  const fields = parts.map((p) => ({ name: enc.encode(p.name), body: enc.encode(JSON.stringify(p.body)) }));
  const bytes = new Uint8Array(6 + fields.reduce((n, p) => n + 15 + p.name.length + p.body.length, 0));
  bytes.set(enc.encode("RRRT"));
  bytes[4] = 1; bytes[5] = fields.length;
  const view = new DataView(bytes.buffer);
  let o = 6;
  for (const p of fields) {
    bytes[o++] = p.name.length; bytes.set(p.name, o); o += p.name.length;
    view.setUint16(o, 200, true); o += 2;
    view.setFloat64(o, at(23, 40), true); o += 8;
    view.setUint32(o, p.body.length, true); o += 4;
    bytes.set(p.body, o); o += p.body.length;
  }
  return bytes;
}

function worker(board = false, regularDates: string[] = []) {
  let now = at(23, 40);
  let reply: Uint8Array | Error = frame([]);
  let api: PlannerApi | undefined;
  let relayCalls = 0;
  const relayUrls: string[] = [];
  const navigator = { onLine: true };
  const unavailable = new Set<string>();
  const validations: core.Itinerary[] = [];
  const diagnostics: unknown[][] = [];
  const signals = new Map<string, AbortSignal>();
  const net = structuredClone(network);
  if (board) net.stops[0]!.code = "UN";
  const fetchMemory = async (input: string, init?: RequestInit): Promise<Response> => {
    if (init?.signal) signals.set(input, init.signal);
    if (input.includes("/rt?")) {
      relayCalls++;
      relayUrls.push(input);
      if (reply instanceof Error) throw reply;
      return new Response(reply.slice());
    }
    if (input.endsWith("manifest.json")) {
      const days = Object.entries(manifest.days).map(([d, day]) => [d, regularDates.includes(d) ? { "njt-rail": { ...day["njt-rail"]!, coverage: "regular" } } : day]);
      return Response.json({ ...manifest, days: Object.fromEntries(days) });
    }
    if (input.endsWith("fares.json")) return new Promise<Response>(() => {});
    if (input.endsWith("rules.json")) return Response.json({ floorSec: 300, pairs: [] });
    if (input.endsWith("network.gz")) return new Response(gzipSync(JSON.stringify(net)));
    const d = /\/(\d{8})\.gz$/.exec(input)![1]!;
    if (unavailable.has(d)) throw new Error("timetable not saved offline");
    const tt = d === date ? timetable : { date: d, networkVersion: "test", patterns: [], trips: [] };
    return new Response(gzipSync(core.encodeTimetable(tt)));
  };
  const modules: Record<string, unknown> = {
    comlink: { expose: (value: PlannerApi) => { api = value; } },
    "@railrouter/core": core, "@railrouter/engine": engine, "@railrouter/fares": fares,
    "@railrouter/verify": { ...verify, validateItinerary: (it: core.Itinerary, ctx: verify.ValidationContext) => { validations.push(it); return verify.validateItinerary(it, ctx); } },
    "@railrouter/realtime": { ...realtime, decodeFeedMessage: (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) },
    "./recovery-state": { RecoveryState }, "./relay-frame": { parseFrame },
  };
  const source = readFileSync(new URL("./planner.worker.ts", import.meta.url), "utf8");
  const js = transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2023 } }).outputText;
  class Clock extends Date { static override now() { return now; } }
  new Function("require", "exports", "fetch", "navigator", "Date", "console", js)((id: string) => {
    assert.ok(id in modules, `unexpected worker import ${id}`);
    return modules[id];
  }, {}, fetchMemory, navigator, Clock, { ...console, error: (...args: unknown[]) => { diagnostics.push(args); } });
  assert.ok(api);
  return { api, signals, relayUrls, unavailable, validations, diagnostics, setOnline: (online: boolean) => { navigator.onLine = online; }, setReply: (r: Uint8Array | Error) => { reply = r; }, setNow: (ms: number) => { now = ms; }, calls: () => relayCalls };
}

function gtfs(control: "cancel" | "skip" | "running", observed: number) {
  return frame([{ name: "njt-rail", body: {
    header: { gtfsRealtimeVersion: "2.0", timestamp: observed / 1000 },
    entity: [{ id: "test", tripUpdate: { trip: { tripId: tripId.slice(9), startDate: date, scheduleRelationship: control === "cancel" ? 3 : 0 }, stopTimeUpdate: control === "skip" ? [{ stopId: "105", stopSequence: 1, scheduleRelationship: 1 }] : [] } }],
  } }]);
}

describe("worker start", () => {
  it("lists fetch times only for feeds that supply a loaded day", async () => {
    const info = await worker().api.init("/data/", "");
    assert.deepEqual(info.feeds, [{ id: "njt-rail-api", fetchedAt: "2026-10-13T00:00:00Z" }]);
  });
});

describe("worker recovery", () => {
  it.each(["cancel", "skip"] as const)("retains %s across midnight date changes and a relay outage", async (control) => {
    const w = worker();
    await w.api.init("/data/", "https://relay.test");
    assert.equal((await w.api.plan(query())).result.itineraries.length, 1);
    w.setReply(gtfs(control, at(23, 40)));
    assert.equal((await w.api.plan(query(), { live: true })).result.itineraries.length, 0);
    w.setReply(new Error("relay down"));
    w.setNow(at(23, 42));
    await w.api.plan(query(core.wallClockToMs("20261014", 0, 30)), { live: true });
    assert.equal((await w.api.plan(query(), { live: true })).result.itineraries.length, 0);
    // Explicit newer supersession; a successful omitted trip must first leave the control intact.
    w.api.connectionRestored();
    w.setReply(frame([{ name: "njt-rail", body: { header: { timestamp: at(23, 42) / 1000 }, entity: [] } }]));
    assert.equal((await w.api.plan(query(), { live: true })).result.itineraries.length, 0);
    w.setNow(at(23, 43));
    w.setReply(gtfs("running", at(23, 43)));
    assert.equal((await w.api.plan(query(), { live: true })).result.itineraries.length, 1);
  });

  it.each([new TextEncoder().encode("garbage"), new Uint8Array(), new TextEncoder().encode("RRRT\u0001\u0001"), frame([])])("falls back and backs off for a bad or empty relay response (%#)", async (bad) => {
    const w = worker(); await w.api.init("/data/", "https://relay.test");
    w.setReply(gtfs("cancel", at(23, 40)));
    await w.api.plan(query(), { live: true });
    w.setNow(at(23, 41)); w.setReply(bad);
    const result = await w.api.plan(query(), { live: true });
    assert.equal(result.result.itineraries.length, 0); // Durable cancellation survives the malformed frame.
    assert.equal(result.live[0]!.ok, false);
    const calls = w.calls(); w.setNow(at(23, 41) + 5000);
    await w.api.plan(query(), { live: true });
    assert.equal(w.calls(), calls);
    w.setNow(at(23, 41) + 16000);
    await w.api.plan(query(), { live: true });
    assert.equal(w.calls(), calls + 1);
    const fresh = worker(); await fresh.api.init("/data/", "https://relay.test"); fresh.setReply(bad);
    assert.equal((await fresh.api.plan(query(), { live: true })).result.itineraries.length, 1);
  });

  it("backs off after an alert-only relay failure beyond the live horizon (C28 finding 6)", async () => {
    const w = worker(); w.setNow(at(18, 0)); await w.api.init("/data/", "https://relay.test");
    w.setReply(new Error("relay down"));
    // 23:40 is more than 3 h ahead: only the alert feed is asked for, and it fails.
    const first = await w.api.plan(query(), { live: true });
    assert.equal(first.result.itineraries.length, 1);
    assert.equal(w.calls(), 1);
    w.setNow(at(18, 0) + 5000);
    await w.api.plan(query(), { live: true });
    assert.equal(w.calls(), 1);
    w.setNow(at(18, 0) + 16000);
    await w.api.plan(query(), { live: true });
    assert.equal(w.calls(), 2);
  });

  it.each(["", "1"])("reinstates a board cancellation with a newer row, TRACK=%s, retaining seconds", async (track) => {
    const w = worker(true); await w.api.init("/data/", "https://relay.test");
    const boardReply = (items: unknown[]) => frame([
      { name: "njt-rail", body: { header: { timestamp: at(23, 40) / 1000 }, entity: [] } },
      { name: "njt-board-UN", body: { STATION_2CHAR: "UN", ITEMS: items } },
    ]);
    const row = { SCHED_DEP_DATE: "14-Oct-2026 12:24:00 AM", TRAIN_ID: "3833", LAST_MODIFIED: "13-Oct-2026 11:40:10 PM", STATUS: "CANCELLED", TRACK: "" };
    w.setReply(boardReply([row]));
    assert.equal((await w.api.plan(query(), { live: true })).result.itineraries.length, 0);
    w.setNow(at(23, 42)); w.setReply(new Error("relay down"));
    assert.equal((await w.api.plan(query(), { live: true })).result.itineraries.length, 0);
    w.api.connectionRestored(); w.setReply(boardReply([]));
    assert.equal((await w.api.plan(query(), { live: true })).result.itineraries.length, 0);
    w.setNow(at(23, 43));
    w.setReply(boardReply([{ ...row, LAST_MODIFIED: "13-Oct-2026 11:40:40 PM", STATUS: "ON TIME", TRACK: track }]));
    assert.equal((await w.api.plan(query(), { live: true })).result.itineraries.length, 1);
  });

  it("becomes routing-ready while the optional fare fetch never resolves; all init fetches have deadlines", async () => {
    const w = worker();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([w.api.init("/data/", "https://relay.test"), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("init waited for fares")), 1000); })]);
      assert.equal((await w.api.plan(query())).result.itineraries.length, 1);
      for (const file of ["manifest.json", "network.gz", "rules.json", "fares.json"]) assert.ok(w.signals.has(`/data/${file}`), file);
    } finally { clearTimeout(timer); }
  });
});

describe("worker regular-schedule-only notice", () => {
  const notice = async (regularDates: string[], q = query()) => {
    const w = worker(false, regularDates); await w.api.init("/data/", "");
    const response = await w.api.plan(q);
    return { rides: response.result.itineraries.length, regular: response.regularScheduleOnly };
  };
  const reversed = (): core.PlanQuery => ({ ...query(), originStops: query().destinationStops, destinationStops: query().originStops });

  it("ignores a regular-only previous day when no shown ride belongs to it", async () => {
    assert.deepEqual(await notice(["20261012"]), { rides: 1, regular: [] });
    assert.deepEqual(await notice(["20261012"], reversed()), { rides: 0, regular: [] });
  });

  it("reports an overnight ride from a regular-only previous day", async () => {
    assert.deepEqual(await notice([date], query(core.wallClockToMs("20261014", 0, 10))), { rides: 1, regular: ["njt-rail"] });
  });

  it("reports a ride on a regular-only next day", async () => {
    assert.deepEqual(await notice([date], query(core.wallClockToMs("20261012", 23, 40))), { rides: 1, regular: ["njt-rail"] });
  });

  it("reports a regular-only searched day, with or without results", async () => {
    assert.deepEqual(await notice([date]), { rides: 1, regular: ["njt-rail"] });
    assert.deepEqual(await notice([date], reversed()), { rides: 0, regular: ["njt-rail"] });
  });
});

describe("worker journey tracking", () => {
  const liveReply = () => frame([
    { name: "njt-rail", body: {
      header: { gtfsRealtimeVersion: "2.0", timestamp: at(23, 40) / 1000 },
      entity: [{ id: "test", tripUpdate: { trip: { tripId: tripId.slice(9), startDate: date }, stopTimeUpdate: [{ stopId: "105", stopSequence: 1, departure: { time: core.fromServiceSeconds(date, 87960) / 1000 } }] } }],
    } },
    { name: "njt-alerts", body: { header: { gtfsRealtimeVersion: "2.0" }, entity: [] } },
  ]);

  it("tracks the saved ride with live times from the relay", async () => {
    const w = worker(); await w.api.init("/data/", "https://relay.test");
    const saved = (await w.api.plan(query())).result.itineraries[0]!;
    w.setReply(liveReply());
    const response = await w.api.track(saved, { live: true });
    assert.equal(response.result.legs[0]!.status, "live");
    const leg = response.result.itinerary.legs[0] as core.TransitLeg;
    assert.equal(leg.board.time.predictedMs, core.fromServiceSeconds(date, 87960));
    assert.equal(leg.alight.time.predictedMs, core.fromServiceSeconds(date, 88800));
    assert.equal(response.generation, "test");
    assert.equal(response.liveAttempted, true);
    assert.equal(w.calls(), 1);
    assert.equal(response.result.itinerary.key, saved.key);
    assert.equal(response.result.itinerary.legs.length, saved.legs.length);
    const checked = w.validations.at(-1)!;
    assert.equal((checked.legs[0] as core.TransitLeg).board.time.source, "scheduled");
    assert.equal((checked.legs[0] as core.TransitLeg).board.time.predictedMs, undefined);
    assert.deepEqual(w.diagnostics, []);
  });

  it("uses schedule offline without a relay call, even after a live refresh", async () => {
    const w = worker(); await w.api.init("/data/", "https://relay.test");
    const saved = (await w.api.plan(query())).result.itineraries[0]!;
    w.setReply(liveReply());
    const live = await w.api.track(saved, { live: true });
    w.setOnline(false);
    const calls = w.calls(), response = await w.api.track(live.result.itinerary, { live: true });
    assert.equal(w.calls(), calls);
    assert.equal(response.liveAttempted, false);
    assert.deepEqual(response.live, []);
    assert.equal(response.result.legs[0]!.status, "scheduled");
    assert.equal((response.result.itinerary.legs[0] as core.TransitLeg).board.time.predictedMs, undefined);
  });

  it("requests only agency alerts beyond the live horizon", async () => {
    const w = worker(); await w.api.init("/data/", "https://relay.test");
    const saved = (await w.api.plan(query())).result.itineraries[0]!;
    w.setNow(at(18, 0));
    w.setReply(frame([{ name: "njt-alerts", body: { header: { gtfsRealtimeVersion: "2.0" }, entity: [] } }]));
    const response = await w.api.track(saved, { live: true });
    assert.equal(response.liveAttempted, false);
    assert.equal(response.result.legs[0]!.status, "scheduled");
    assert.deepEqual(w.relayUrls, ["https://relay.test/rt?feeds=njt-alerts"]);
  });

  for (const first of ["plan", "track"] as const) it(`shares one relay fetch for concurrent ${first} then ${first === "plan" ? "track" : "plan"}`, async () => {
    const w = worker(); await w.api.init("/data/", "https://relay.test");
    const saved = (await w.api.plan(query())).result.itineraries[0]!;
    w.setReply(liveReply());
    const results = await Promise.all(first === "plan" ? [w.api.plan(query(), { live: true }), w.api.track(saved, { live: true })] : [w.api.track(saved, { live: true }), w.api.plan(query(), { live: true })]);
    assert.equal(w.calls(), 1);
    assert.equal(results[0]!.live[0]!.ok, true);
    assert.equal(results[1]!.live[0]!.ok, true);
  });

  it("keeps the canceled ride rather than returning a different journey", async () => {
    const w = worker(); await w.api.init("/data/", "https://relay.test");
    const saved = (await w.api.plan(query())).result.itineraries[0]!;
    w.setReply(gtfs("cancel", at(23, 40)));
    const response = await w.api.track(saved, { live: true });
    assert.equal(response.result.legs[0]!.status, "canceled");
    assert.equal(response.result.itinerary.legs.length, 1);
    assert.equal((response.result.itinerary.legs[0] as core.TransitLeg).tripId, tripId);
  });

  it("reuses across date windows without extending the original fetch age", async () => {
    const w = worker(); await w.api.init("/data/", "https://relay.test");
    const saved = (await w.api.plan(query())).result.itineraries[0]!;
    w.setReply(liveReply());
    await w.api.track(saved, { live: true });
    w.setNow(at(23, 40) + 15_000);
    await w.api.plan(query(), { live: true });
    assert.equal(w.calls(), 1);
    w.setNow(at(23, 40) + 21_000);
    const response = await w.api.track(saved, { live: true });
    assert.equal(w.calls(), 2);
    assert.equal(response.liveAttempted, true);
  });

  it("reports no fetch attempt while relay backoff is active", async () => {
    const w = worker(); await w.api.init("/data/", "https://relay.test");
    const saved = (await w.api.plan(query())).result.itineraries[0]!;
    w.setReply(new Error("relay down"));
    assert.equal((await w.api.track(saved, { live: true })).liveAttempted, true);
    w.setNow(at(23, 40) + 5000);
    assert.equal((await w.api.track(saved, { live: true })).liveAttempted, false);
    assert.equal(w.calls(), 1);
  });

  it("reports missing and unsaved days offline without dropping the saved ride", async () => {
    const source = worker(); await source.api.init("/data/", "");
    const saved = (await source.api.plan(query())).result.itineraries[0]!;
    const w = worker(); await w.api.init("/data/", "https://relay.test");
    w.setOnline(false); w.unavailable.add(date);
    const response = await w.api.track(saved, { live: true });
    assert.deepEqual(response.unsaved, [date]);
    assert.ok(response.missingTimetables.some((missing) => missing.date === date && missing.agency === "njt-rail"));
    assert.equal(response.result.legs[0]!.status, "not-in-timetable");
    assert.deepEqual(response.result.itinerary, saved);
    assert.equal(response.liveAttempted, false);
    assert.equal(w.calls(), 0);
    assert.equal(w.diagnostics.length, 1);
  });

  it("continues processing the shared queue after a rejected tracking request", async () => {
    const w = worker(); await w.api.init("/data/", "https://relay.test");
    const saved = (await w.api.plan(query())).result.itineraries[0]!;
    await assert.rejects(w.api.track({ ...saved, legs: [] }), /without rides/);
    assert.equal((await w.api.plan(query())).result.itineraries.length, 1);
    assert.equal((await w.api.track(saved)).result.legs[0]!.status, "scheduled");
  });
});
