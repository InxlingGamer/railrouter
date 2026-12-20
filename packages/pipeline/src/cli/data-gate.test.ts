import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { addDays, encodeTimetable, localDateOf, type AgencyId, type Mode, type Network, type ServiceDayTimetable, wallClockToMs } from "@railrouter/core";
import { STOP_FLOORS, checkDataGate, generationFile, readGateData, tripFloor, type GateData } from "./data-gate.ts";

interface FixtureJourney { agency: AgencyId; from: string; to: string; origin: string; destination: string; mode: Mode; feedId: string }
const { journeys } = JSON.parse(await readFile(new URL("../test/fixtures/c21.json", import.meta.url), "utf8")) as { journeys: FixtureJourney[] };
const generation = "012345abcdef";
const now = wallClockToMs("20261012", 12, 0);

/** All synthetic data originates in test/fixtures; times below are synthetic too. */
function fixture(nowMs = now): GateData {
  const today = localDateOf(nowMs), tomorrow = addDays(today, 1);
  const network: Network = { version: generation, builtAt: "", agencies: [], stops: [], routes: [], complexes: [], transfers: [], floorSec: 300, feeds: [] };
  const data: GateData = {
    network, rules: { floorSec: 300, pairRules: [] }, stations: [], timetables: new Map(),
    manifest: { generation, network: `${generation}/network.json.gz`, rules: `${generation}/rules.json`, stations: `${generation}/stations.json`, coverage: {}, days: {} },
  };
  for (const j of journeys) {
    network.routes.push({ id: `${j.agency}:r`, agency: j.agency, mode: j.mode, shortName: "R", longName: "Synthetic", color: "000000", textColor: "FFFFFF" });
    for (const [id, complexId] of [[j.origin, j.from], [j.destination, j.to]]) {
      let index = network.complexes.findIndex((c) => c.id === complexId);
      if (index < 0) { index = network.complexes.length; network.complexes.push({ id: complexId!, name: complexId!, locality: "", aliases: [], agencies: [], lat: 40, lon: -74, stops: [] }); }
      const complex = network.complexes[index]!;
      complex.stops.push(network.stops.length); complex.agencies.push(j.agency);
      network.stops.push({ id: id!, name: id!, agency: j.agency, complex: index, lat: 40, lon: -74 });
    }
    data.manifest.coverage[j.feedId] = { first: "20260101", last: "20261231" };
  }
  // Synthetic filler so each agency meets its stop floor; served by no trip.
  for (const agency of new Set(journeys.map((j) => j.agency))) {
    const complex = network.stops.find((s) => s.agency === agency)!.complex;
    for (let i = network.stops.filter((s) => s.agency === agency).length; i < STOP_FLOORS[agency]; i++) {
      network.stops.push({ id: `${agency}:filler${i}`, name: "Synthetic", agency, complex, lat: 40, lon: -74 });
    }
  }
  data.stations = network.complexes.map((c) => ({ id: c.id, stops: c.stops.map((s) => network.stops[s]!.id) }));
  for (const date of [today, tomorrow, addDays(tomorrow, 1)]) {
    const parts = new Map<AgencyId, ServiceDayTimetable>();
    data.manifest.days[date] = {};
    for (const [route, j] of journeys.entries()) {
      const count = tripFloor(j.agency, date) + 1;
      const trips = Array.from({ length: count }, (_, i) => ({ id: `${j.agency}:t${i}`, route, headsign: "Synthetic", trainNumber: "", directionId: 0 }));
      const times = Int32Array.from({ length: count * 2 }, (_, i) => i % 2 === 0 ? 36060 : 36300);
      parts.set(j.agency, { date, networkVersion: generation, trips, patterns: [{ route, stops: Int32Array.from([route * 2, route * 2 + 1]), sequences: Int32Array.from([1, 2]), flags: new Uint8Array(2), trips: Int32Array.from({ length: count }, (_, i) => i), arrivals: times, departures: times.slice() }] });
      data.manifest.days[date]![j.agency] = { file: `${generation}/tt/${date}/${j.agency}.bin.gz`, feedId: j.feedId, coverage: "full" };
    }
    data.timetables.set(date, parts);
  }
  return data;
}

describe("pre-deploy data gate", () => {
  it("requires an independently validated journey on each of five agencies", () => {
    const result = checkDataGate(fixture(), now);
    assert.deepEqual(result.errors, []);
    assert.equal(result.observations.filter((s) => s.includes("validated itineraries")).length, 5);
  });
  it("fails when an agency loses stations below its stop floor", () => {
    const data = fixture();
    const keep = STOP_FLOORS["njt-rail"] - 1;
    // Fillers come last, so dropping some keeps every journey stop's index.
    let fillers = keep - data.network.stops.filter((s) => s.agency === "njt-rail" && !s.id.includes(":filler")).length;
    data.network.stops = data.network.stops.filter((s) => s.agency !== "njt-rail" || !s.id.includes(":filler") || fillers-- > 0);
    const result = checkDataGate(data, now);
    assert.ok(result.errors.some((e) => e.startsWith(`njt-rail: ${keep} stops below floor ${STOP_FLOORS["njt-rail"]}`)), result.errors.join("\n"));
  });
  it("fails for a namespace with zero stops or routes", () => {
    for (const field of ["stops", "routes"] as const) {
      const data = fixture();
      if (field === "stops") data.network.stops = data.network.stops.filter((s) => s.agency !== "path");
      else data.network.routes = data.network.routes.filter((s) => s.agency !== "path");
      assert.ok(checkDataGate(data, now).errors.some((s) => s === "path: zero stops or routes"));
    }
  });
  it("fails for missing and empty timetables on either covered day", () => {
    for (const date of ["20261012", "20261013"]) {
      for (const empty of [false, true]) {
        const data = fixture(), parts = data.timetables.get(date)!;
        if (empty) { const tt = parts.get("path")!; tt.trips = []; tt.patterns = []; }
        else { parts.delete("path"); delete data.manifest.days[date]!.path; }
        assert.ok(checkDataGate(data, now).errors.some((s) => s === `path ${date}: no nonempty timetable within feed coverage`));
      }
    }
  });
  it("recognizes predecessor, public HBLR and regular subway feed coverage", () => {
    for (const [agency, feed] of [["njt-rail", "njt-rail-api-prev"], ["njt-hblr", "njt-rail"], ["subway", "subway-base"]] as const) {
      const data = fixture(); data.manifest.coverage = { [feed]: { first: "20261012", last: "20261013" } }; data.timetables.get("20261012")!.delete(agency);
      assert.ok(checkDataGate(data, now).errors.some((s) => s === `${agency} 20261012: no nonempty timetable within feed coverage`));
    }
  });
  it("warns for uncovered missing today, while still checking tomorrow's journey", () => {
    const data = fixture(); data.manifest.coverage.path = { first: "20261013", last: "20261031" }; data.timetables.get("20261012")!.delete("path");
    const result = checkDataGate(data, now);
    assert.deepEqual(result.errors, []);
    assert.ok(result.warnings.includes("path 20261012: no nonempty timetable; outside feed coverage"));
  });
  it("does not block deploys when an agency's published timetable ends today", () => {
    // PATH 2026-11-14: the agency had not yet published the next timetable. The rest still deploy.
    const data = fixture(); data.manifest.coverage.path = { first: "20260101", last: "20261012" };
    for (const date of ["20261013", "20261014"]) { data.timetables.get(date)!.delete("path"); delete data.manifest.days[date]!.path; }
    const result = checkDataGate(data, now);
    assert.deepEqual(result.errors, []);
    assert.ok(result.warnings.includes("path 20261013: no nonempty timetable; outside feed coverage"));
    assert.ok(result.warnings.includes("path: journey check skipped; 20261013 is outside feed coverage"));
    assert.equal(result.observations.filter((s) => s.includes("validated itineraries")).length, 4);
  });
  it("treats PATH's holidays inside path-web's range as deliberate gaps, not errors (ADR-014)", () => {
    // path-web covers the dates but has no service on a holiday: no PATH timetable, and no error.
    const data = fixture(); data.manifest.coverage.path = { first: "20260101", last: "20261011" };
    data.manifest.coverage["path-web"] = { first: "20261001", last: "20261031" };
    data.manifest.noService = { "path-web": ["20261013"] };
    data.timetables.get("20261013")!.delete("path"); delete data.manifest.days["20261013"]!.path;
    const result = checkDataGate(data, now);
    assert.deepEqual(result.errors, []);
    assert.ok(result.warnings.includes("path 20261013: no nonempty timetable; outside feed coverage"));
    // Any other missing date inside path-web's range is still an error.
    data.manifest.noService = { "path-web": [] };
    assert.ok(checkDataGate(data, now).errors.includes("path 20261013: no nonempty timetable within feed coverage"));
  });
  it("still fails an agency with no dated feed coverage at all", () => {
    const data = fixture(); delete data.manifest.coverage.path;
    for (const parts of data.timetables.values()) parts.delete("path");
    assert.ok(checkDataGate(data, now).errors.includes("path: no feed has service dates"));
  });
  it("fails below the tomorrow floor and accepts the exact floor", () => {
    const data = fixture(), tt = data.timetables.get("20261013")!.get("path")!;
    tt.trips.length = tripFloor("path", "20261013");
    for (const p of tt.patterns) { p.trips = p.trips.slice(0, tt.trips.length); p.arrivals = p.arrivals.slice(0, tt.trips.length * 2); p.departures = p.departures.slice(0, tt.trips.length * 2); }
    assert.deepEqual(checkDataGate(data, now).errors, []);
    tt.trips.pop();
    assert.ok(checkDataGate(data, now).errors.some((s) => s.includes("279 trips below floor 280")));
  });
  it("uses separate weekend floors and New York dates near UTC midnight", () => {
    const lateFriday = Date.parse("2026-10-17T02:00:00Z");
    const result = checkDataGate(fixture(lateFriday), lateFriday);
    assert.deepEqual(result.errors, []);
    assert.ok(result.observations.includes("path 20261017: 151 trips (floor 150)"));
    assert.equal(tripFloor("path", "20261018"), 150);
    assert.equal(tripFloor("path", "20261019"), 280);
  });
  it("warns for regular schedule coverage", () => {
    const data = fixture(); data.manifest.days["20261013"]!.subway!.coverage = "regular-schedule";
    assert.ok(checkDataGate(data, now).warnings.includes("subway 20261013: regular schedule only"));
  });
  it("fails a positive check when counts pass but no tomorrow train can be boarded", () => {
    const data = fixture();
    for (const parts of data.timetables.values()) for (const p of parts.get("path")!.patterns) p.flags[0] = 1;
    assert.ok(checkDataGate(data, now).errors.some((s) => s.startsWith("path: positive journey check failed")));
  });
  it("does not allow another agency to mask missing PATH service", () => {
    const data = fixture(); data.stations.find((s) => s.id === "hoboken")!.stops.push("njt-rail:112"); data.stations.find((s) => s.id === "path-33rd")!.stops.push("njt-rail:109");
    for (const parts of data.timetables.values()) parts.delete("path");
    assert.ok(checkDataGate(data, now).errors.some((s) => s.startsWith("path: positive journey check failed")));
  });
  it("drops validator-rejected journeys and fails the positive check", () => {
    const data = fixture();
    for (const parts of data.timetables.values()) for (const trip of parts.get("path")!.trips) trip.route = 0;
    const result = checkDataGate(data, now);
    assert.ok(result.errors.some((s) => s.startsWith("path: positive journey check failed")));
    assert.ok(result.warnings.some((s) => s.startsWith("path: validator rejected")));
  });
  it("fails unknown journey stations and mixed generations/dates", () => {
    const data = fixture(); data.stations = data.stations.filter((s) => s.id !== "path-33rd"); data.network.version = "wrong";
    data.timetables.get("20261013")!.get("lirr")!.date = "20261014";
    data.timetables.get("20261013")!.get("subway")!.networkVersion = "wrong";
    const result = checkDataGate(data, now);
    assert.ok(result.errors.includes("Network generation differs from manifest"));
    assert.ok(result.errors.some((s) => s.startsWith("path: journey stations missing agency stops for every check pair")));
    assert.ok(result.errors.includes("lirr 20261013: timetable date/generation mismatch"));
    assert.ok(result.errors.includes("subway 20261013: timetable date/generation mismatch"));
  });
  it("rejects asset paths outside the manifest's generation", () => {
    for (const file of ["../network.json.gz", `${generation}/../network.json.gz`, "other/network.json.gz", `${generation}\\network.json.gz`, `${generation}//network.json.gz`]) assert.throws(() => generationFile("build", generation, file), /Invalid generation/);
  });
  it("reads the named generation and rejects missing/corrupt files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "railrouter-c21-gate-")), data = fixture();
    try {
      const out = join(dir, generation); await mkdir(out);
      await writeFile(join(dir, "manifest.json"), JSON.stringify(data.manifest));
      await writeFile(join(out, "network.json.gz"), gzipSync(JSON.stringify(data.network)));
      await writeFile(join(out, "rules.json"), JSON.stringify(data.rules));
      await writeFile(join(out, "stations.json"), JSON.stringify({ generation, stations: data.stations }));
      for (const [date, parts] of data.timetables) {
        await mkdir(join(out, "tt", date), { recursive: true });
        for (const [agency, tt] of parts) await writeFile(join(out, "tt", date, `${agency}.bin.gz`), gzipSync(encodeTimetable(tt)));
      }
      assert.deepEqual(checkDataGate(await readGateData(dir, now), now).errors, []);
      const path = join(out, "tt", "20261013", "path.bin.gz");
      await writeFile(path, "corrupt"); await assert.rejects(readGateData(dir, now));
      await rm(path); await assert.rejects(readGateData(dir, now), /ENOENT/);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
