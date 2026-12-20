// Post-deploy smoke check against production (roadmap F5/A14). Run from apps/web after a deploy:
//   node scripts/smoke.mjs https://railrouter.app [relay-url]
// Proves the live site serves the artifact just built (same data generation and CSP script hashes
// as out/), its timetable files match their checksums, and the realtime relay answers. Exits 1 on
// any failure so the workflow run turns red (GitHub emails the failure). Read-only GETs only.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const base = (process.argv[2] ?? "https://railrouter.app").replace(/\/$/, "");
const relay = (process.argv[3] ?? process.env.NEXT_PUBLIC_RT_URL ?? "").replace(/\/$/, "");
const out = resolve("out");
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "✔" : "✘"} ${what}`); if (!ok) failures.push(what); };

const built = JSON.parse(await readFile(resolve(out, "data/manifest.json"), "utf8"));
const builtCsp = /Content-Security-Policy: ([^\n]+)/.exec(await readFile(resolve(out, "_headers"), "utf8"))?.[1];
// CI stamps out/build.json with its run id (the only identity unique to one site build); local builds have none.
const builtId = await readFile(resolve(out, "build.json"), "utf8").then((t) => JSON.parse(t).build, () => undefined);
const get = (path, init) => fetch(path.startsWith("http") ? path : base + path, { cache: "no-store", signal: AbortSignal.timeout(20_000), ...init });

// Pages can take a moment to serve a new deployment everywhere. Wait (≤ 3 min) until both the data
// generation and the CSP match this build: consecutive builds often share a generation, but the CSP
// carries this build's script hashes, so it tells the new deployment from the previous one.
// Each attempt reads all three afresh; only one complete attempt counts, never a mix of attempts.
let live;
let home;
let homeText = "";
let liveId;
for (const deadline = Date.now() + 180_000; ;) {
  let a;
  try {
    const manifest = await get(`/data/manifest.json?smoke=${Date.now()}`);
    const page = await get(`/?smoke=${Date.now()}`);
    const stamp = builtId ? await get(`/build.json?smoke=${Date.now()}`) : undefined;
    a = {
      live: manifest.ok ? await manifest.json() : undefined,
      home: page,
      homeText: await page.text(),
      liveId: stamp?.ok ? (await stamp.json()).build : undefined,
    };
  } catch {}
  if (a) ({ live, home, homeText, liveId } = a);
  if (a && a.live?.generation === built.generation && a.home.status === 200 && a.home.headers.get("content-security-policy") === builtCsp && a.liveId === builtId) break;
  if (Date.now() >= deadline) break;
  await new Promise((r) => setTimeout(r, 10_000));
}
check(live?.generation === built.generation, `live data generation ${live?.generation} = built ${built.generation}`);
if (builtId) check(liveId === builtId, `live site build ${liveId} = built ${builtId}`);
check(home?.status === 200, `GET / → ${home?.status}`);
check(home?.headers.get("content-security-policy") === builtCsp, "live CSP matches the built _headers (script hashes of this build)");
check(/max-age=\d{7,}/.test(home?.headers.get("strict-transport-security") ?? ""), "HSTS present");
check(homeText.includes("RailRouter"), "home page renders RailRouter");

const sw = await get("/sw.js");
check(sw.status === 200, `GET /sw.js → ${sw.status}`);

// One real timetable file of the first built day: present and byte-identical to its manifest checksum.
const day = Object.keys(built.days).sort()[0];
// New files can take longer to propagate than the page, and Pages has served a fresh file as HTTP 500
// for over a minute after a slow upload (run 39724538425): retry each for up to 3 minutes and log
// every failed attempt with its cf-ray, so a lasting failure can be told from an edge hiccup.
for (const entry of Object.values(built.days[day])) {
  let status = 0;
  let matches = false;
  const deadline = Date.now() + 180_000;
  for (let attempt = 1; !matches && Date.now() < deadline; attempt++) {
    if (attempt > 1) await new Promise((r) => setTimeout(r, 10_000));
    try {
      const res = await get(`/data/${entry.file}?smoke=${Date.now()}`);
      status = res.status;
      matches = status === 200 && createHash("sha256").update(Buffer.from(await res.arrayBuffer())).digest("hex") === entry.sha256;
      if (!matches) console.log(`  · ${entry.file} attempt ${attempt}: HTTP ${status}${status === 200 ? ", sha256 mismatch" : ""}, cf-ray ${res.headers.get("cf-ray") ?? "none"}`);
    } catch (err) {
      status = 0;
      console.log(`  · ${entry.file} attempt ${attempt}: ${err?.name ?? "error"} ${err?.message ?? err}`);
    }
  }
  check(matches, `timetable ${entry.file} → HTTP ${status}${status === 200 && !matches ? ", sha256 MISMATCH" : ""}`);
}

if (relay) {
  const res = await get(`${relay}/rt?feeds=lirr`, { headers: { origin: new URL(base).origin } });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const part = res.status === 200 ? lirrPart(bytes) : undefined;
  check(part?.status === 200, `relay ${relay}/rt?feeds=lirr → HTTP ${res.status}, LIRR part ${part ? part.status : "invalid frame"}`);
} else console.log("· relay URL not given; relay check skipped");

/**
 * The frame's only part if the whole frame is well formed (same rules as apps/web/src/worker/relay-frame.ts:
 * magic "RRRT", version 1, then per part name, u16 status, f64 fetchedAt, u32 length, body; no trailing
 * bytes) and that part is lirr; otherwise undefined.
 */
function lirrPart(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 6 || new TextDecoder().decode(bytes.subarray(0, 4)) !== "RRRT" || bytes[4] !== 1 || bytes[5] !== 1) return undefined;
  let o = 6;
  const n = bytes[o++];
  if (n === undefined || o + n + 14 > bytes.length) return undefined;
  const name = new TextDecoder().decode(bytes.subarray(o, o + n));
  o += n;
  const status = view.getUint16(o, true);
  const fetchedAt = view.getFloat64(o + 2, true);
  const len = view.getUint32(o + 10, true);
  o += 14;
  if (name !== "lirr" || !Number.isFinite(fetchedAt) || fetchedAt < 0 || o + len !== bytes.length) return undefined;
  return { status };
}

if (failures.length) {
  console.error(`\nSmoke check failed (${failures.length}). Roll back per docs/RUNBOOK.md if riders are affected.`);
  process.exit(1);
}
console.log("\nProduction smoke check passed.");
