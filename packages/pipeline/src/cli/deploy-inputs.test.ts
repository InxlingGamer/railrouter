import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipBytes } from "../zip-write.ts";
import { compareInputs, compareLive, parseRecord, readFeedHashes, readLive, relayFrameOk, sha256Hex, zipContentSha256, type BuildInputs, type DeployRecord } from "./deploy-inputs.ts";

// Synthetic hashes, commits and generations.
const A = "a".repeat(64), B = "b".repeat(64), C = "c".repeat(64);
const inputs: BuildInputs = { v: 2, commit: "1".repeat(40), date: "20261219", site: C, feeds: { lirr: `content:${A}`, path: `content:${B}` } };
const record: DeployRecord = { ...inputs, build: "123-1", generation: "0123456789ab", csp: A };
const live = { build: "123-1", generation: "0123456789ab", csp: A, relayOk: true };

describe("compareInputs", () => {
  it("defers to the production check only when commit, date, site and every feed match", () => {
    assert.equal(compareInputs("schedule", inputs, structuredClone(record)), undefined);
  });
  it("always runs pushes and manual runs in full", () => {
    assert.equal(compareInputs("push", inputs, record)?.full, true);
    assert.equal(compareInputs("workflow_dispatch", inputs, record)?.full, true);
  });
  it("runs in full without a record, on a new commit, a new New York date or a new site config", () => {
    assert.equal(compareInputs("schedule", inputs, undefined)?.full, true);
    assert.equal(compareInputs("schedule", { ...inputs, commit: "2".repeat(40) }, record)?.full, true);
    const daily = compareInputs("schedule", { ...inputs, date: "20261220" }, record);
    assert.equal(daily?.full, true);
    assert.match(daily!.reason, /daily full run/);
    assert.equal(compareInputs("schedule", { ...inputs, site: B }, record)?.full, true);
  });
  it("runs in full when a feed changed, appeared or disappeared", () => {
    for (const feeds of [{ lirr: `content:${A}`, path: `content:${C}` }, { ...inputs.feeds, "path-web": `file:${C}` }, { lirr: `content:${A}` }]) {
      const d = compareInputs("schedule", { ...inputs, feeds }, record);
      assert.equal(d?.full, true);
      assert.match(d!.reason, /path/);
    }
  });
});

describe("compareLive", () => {
  it("skips only when production serves the recorded generation and CSP and the relay answers", () => {
    assert.equal(compareLive(record, live).full, false);
    assert.equal(compareLive(record, { ...live, generation: "ba9876543210" }).full, true);
    // A rollback to a build with the same data and CSP is still caught by the build id.
    assert.equal(compareLive(record, { ...live, build: "122-1" }).full, true);
    const { build: _, ...noStamp } = live;
    assert.equal(compareLive(record, noStamp).full, true);
    assert.equal(compareLive(record, { ...live, csp: B }).full, true);
    assert.equal(compareLive(record, { ...live, relayOk: false }).full, true);
    assert.equal(compareLive(record, { relayOk: false, error: "timeout" }).full, true);
  });
});

describe("parseRecord", () => {
  it("reads a valid record and rejects malformed or injected values", () => {
    assert.deepEqual(parseRecord(JSON.stringify(record)), record);
    assert.equal(parseRecord(undefined), undefined);
    assert.equal(parseRecord("not json"), undefined);
    assert.equal(parseRecord(JSON.stringify({ ...record, v: 1 })), undefined);
    assert.equal(parseRecord(JSON.stringify({ ...record, date: "20261219\nfull=false" })), undefined);
    assert.equal(parseRecord(JSON.stringify({ ...record, feeds: { "a\nb": `content:${A}` } })), undefined);
    assert.equal(parseRecord(JSON.stringify({ ...inputs })), undefined);
    assert.equal(parseRecord(JSON.stringify({ ...record, build: "123-1\nfull=false" })), undefined);
  });
});

/** A synthetic relay frame (format of apps/edge/src/relay.ts): magic, version 1, count, then per part name, status, fetchedAt, length, body. */
function frame(parts: { name: string; status: number; body?: number[] }[], version = 1): Uint8Array {
  const chunks: number[] = [..."RRRT"].map((c) => c.charCodeAt(0)).concat([version, parts.length]);
  for (const p of parts) {
    const head = new DataView(new ArrayBuffer(14));
    head.setUint16(0, p.status, true); head.setFloat64(2, 1_766_000_000_000, true); head.setUint32(10, p.body?.length ?? 0, true);
    chunks.push(p.name.length, ...[...p.name].map((c) => c.charCodeAt(0)), ...new Uint8Array(head.buffer), ...(p.body ?? []));
  }
  return Uint8Array.from(chunks);
}

describe("production probe", () => {
  const good = frame([{ name: "lirr", status: 200, body: [1, 2, 3] }]);
  it("accepts only a complete frame with exactly the lirr part at status 200", () => {
    assert.equal(relayFrameOk(200, good), true);
    assert.equal(relayFrameOk(502, good), false);
    assert.equal(relayFrameOk(200, good.subarray(0, good.length - 1)), false);
    assert.equal(relayFrameOk(200, frame([{ name: "lirr", status: 200 }], 2)), false);
    assert.equal(relayFrameOk(200, frame([{ name: "path", status: 200 }])), false);
    assert.equal(relayFrameOk(200, frame([{ name: "lirr", status: 502 }])), false);
  });

  it("reads build id, generation, CSP and relay health from production", async () => {
    const csp = "default-src 'self'";
    const fake = (relayBytes: Uint8Array, build = "123-1") => async (url: string) => {
      if (url.includes("/build.json")) return new Response(JSON.stringify({ build }));
      if (url.includes("/data/manifest.json")) return new Response(JSON.stringify({ generation: "0123456789ab" }));
      if (url.includes("/rt?")) return new Response(Buffer.from(relayBytes));
      return new Response("<html>RailRouter</html>", { headers: { "content-security-policy": csp } });
    };
    const ok = await readLive("https://site.test", "https://relay.test", fake(good));
    assert.deepEqual(ok, { build: "123-1", generation: "0123456789ab", csp: sha256Hex(csp), relayOk: true });
    assert.equal(compareLive({ ...record, csp: sha256Hex(csp) }, ok).full, false);
    const truncated = await readLive("https://site.test", "https://relay.test", fake(good.subarray(0, 12)));
    assert.equal(compareLive({ ...record, csp: sha256Hex(csp) }, truncated).full, true);
    const noRelay = await readLive("https://site.test", undefined, fake(good));
    assert.equal(noRelay.relayOk, false);
    const failing = await readLive("https://site.test", "https://relay.test", async () => { throw new TypeError("network"); });
    assert.equal(compareLive(record, failing).full, true);
  });
});

/** The same archive with every entry's DOS modification time and date set (local + central headers). */
function restamp(zip: Buffer, time: number, date: number): Buffer {
  const out = Buffer.from(zip);
  for (let i = 0; i + 4 <= out.length; i++) {
    const sig = out.readUInt32LE(i);
    if (sig === 0x04034b50) { out.writeUInt16LE(time, i + 10); out.writeUInt16LE(date, i + 12); }
    else if (sig === 0x02014b50) { out.writeUInt16LE(time, i + 12); out.writeUInt16LE(date, i + 14); }
  }
  return out;
}

describe("zip content hashes", () => {
  const files = { "stops.txt": "stop_id,stop_name\n1,Synthetic A\n", "trips.txt": "trip_id\nt1\n" };

  it("ignore timestamps and entry order but see changed tables", async () => {
    const dir = await mkdtemp(join(tmpdir(), "deploy-inputs-"));
    try {
      const p = (n: string) => join(dir, n);
      await writeFile(p("a.zip"), zipBytes(files));
      await writeFile(p("b.zip"), restamp(zipBytes(files), 0x7a40, 0x5d93));
      await writeFile(p("c.zip"), zipBytes({ "trips.txt": files["trips.txt"], "stops.txt": files["stops.txt"] }));
      await writeFile(p("d.zip"), zipBytes({ ...files, "trips.txt": "trip_id\nt2\n" }));
      const a = await zipContentSha256(p("a.zip"));
      assert.equal(await zipContentSha256(p("b.zip")), a);
      assert.equal(await zipContentSha256(p("c.zip")), a);
      assert.notEqual(await zipContentSha256(p("d.zip")), a);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("follow the GTFS reader: the last entry with a basename wins, so reordering duplicates changes the hash", async () => {
    const dir = await mkdtemp(join(tmpdir(), "deploy-inputs-"));
    try {
      await writeFile(join(dir, "x.zip"), zipBytes({ "old/stops.txt": "stop_id\n1\n", "new/stops.txt": "stop_id\n2\n" }));
      await writeFile(join(dir, "y.zip"), zipBytes({ "new/stops.txt": "stop_id\n2\n", "old/stops.txt": "stop_id\n1\n" }));
      await writeFile(join(dir, "z.zip"), zipBytes({ "stops.txt": "stop_id\n2\n" }));
      assert.notEqual(await zipContentSha256(join(dir, "x.zip")), await zipContentSha256(join(dir, "y.zip")));
      assert.equal(await zipContentSha256(join(dir, "x.zip")), await zipContentSha256(join(dir, "z.zip")));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reject corrupt archives and oversized entries", async () => {
    const dir = await mkdtemp(join(tmpdir(), "deploy-inputs-"));
    try {
      await writeFile(join(dir, "bad.zip"), "not a zip");
      await assert.rejects(zipContentSha256(join(dir, "bad.zip")));
      await writeFile(join(dir, "big.zip"), zipBytes({ "stops.txt": "x".repeat(100) }));
      await assert.rejects(zipContentSha256(join(dir, "big.zip"), { maxEntryBytes: 10, maxTotalBytes: 1000 }), /limit/);
      await writeFile(join(dir, "two.zip"), zipBytes({ "stops.txt": "x".repeat(60), "trips.txt": "y".repeat(60) }));
      await assert.rejects(zipContentSha256(join(dir, "two.zip"), { maxEntryBytes: 100, maxTotalBytes: 100 }), /total exceeds/);
      await writeFile(join(dir, "lie.zip"), zipBytes({ "stops.txt": "x".repeat(100) }, { file: "stops.txt", bytes: 5 }));
      await assert.rejects(zipContentSha256(join(dir, "lie.zip"), { maxEntryBytes: 10, maxTotalBytes: 1000 }));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("readFeedHashes: content hashes, meta fallback, NJT fetch dates, errors", async () => {
    const dir = await mkdtemp(join(tmpdir(), "deploy-inputs-"));
    try {
      await writeFile(join(dir, "lirr.meta.json"), JSON.stringify({ id: "lirr", sha256: A }));
      await writeFile(join(dir, "lirr.zip"), zipBytes(files));
      await writeFile(join(dir, "path-web.meta.json"), JSON.stringify({ id: "path-web", sha256: C }));
      await writeFile(join(dir, "njt-rail-api.meta.json"), JSON.stringify({ sha256: B, fetchedAt: "2026-12-19T04:30:00Z" }));
      await mkdir(join(dir, "njt-probe"));
      await writeFile(join(dir, "njt-probe", "x.meta.json"), JSON.stringify({ sha256: B }));
      const h = await readFeedHashes(dir);
      assert.deepEqual(Object.keys(h).sort(), ["lirr", "njt-rail-api", "path-web"]);
      assert.match(h.lirr!, /^content:[0-9a-f]{64}$/);
      assert.equal(h["path-web"], `file:${C}`);
      assert.equal(h["njt-rail-api"], `file:${B}@20261218`); // 04:30 UTC = 23:30 New York, the day before
      await writeFile(join(dir, "path.meta.json"), JSON.stringify({ id: "path" }));
      await assert.rejects(readFeedHashes(dir), /path\.meta\.json: no sha256/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
