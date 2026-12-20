import { freemem } from 'node:os';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { graphDir, work, loadBundle, json, save, sha256, MAX_WALK_SEC, WALK_SPEED, isoDate } from './common.ts';
import { prepare } from './prepare.ts';

const MiB = 1048576;
export function requireMemory(free = freemem()) {
  if (free < 6 * 1024 ** 3) throw new Error(`Graph build stopped: ${(free / 1024 ** 3).toFixed(2)} GiB free; at least 6 GiB required. Close applications and retry. Java heap stays capped at 4 GiB.`);
}
export async function download(url: string, path: string, limit: number) {
  if ((await stat(path).catch(() => undefined))?.size) return;
  const response = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok || !response.body) throw new Error(`Download HTTP ${response.status}: ${url}`);
  if (Number(response.headers.get('content-length')) > limit) { await response.body.cancel(); throw new Error(`Download exceeds ${(limit / MiB).toFixed(0)} MiB: ${url}`); }
  let size = 0;
  const bounded = new Transform({ transform(chunk: Buffer, _encoding, callback) {
    size += chunk.length; callback(size > limit ? new Error('Download size cap exceeded') : null, chunk);
  } });
  try {
    await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), bounded, createWriteStream(`${path}.part`));
    await rename(`${path}.part`, path);
  } catch (e) { await rm(`${path}.part`, { force: true }); throw e; }
}
async function java(jar: string, args: string[]) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn('java', ['-Xmx4G', '-XX:ActiveProcessorCount=2', '-jar', jar, ...args, graphDir], { stdio: 'inherit', windowsHide: true });
    child.on('error', (e) => reject(new Error(`Java could not start (${e.message}). Run the exact commands in tools/otp-check/README.md outside this sandbox.`)));
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`OTP exited ${code}; inspect output. No success marker was written.`)));
  });
}
export async function setup() {
  const args = new Set(process.argv.slice(2));
  if (!['--download', '--prepare', '--build', '--serve'].some((a) => args.has(a))) throw new Error('Use setup.ts --download / --prepare / --build / --serve [--date YYYYMMDD].');
  await mkdir(graphDir, { recursive: true });
  if (args.has('--download')) {
    const response = await fetch('https://api.github.com/repos/opentripplanner/OpenTripPlanner/releases', { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`GitHub release API HTTP ${response.status}`);
    const releases = await response.json() as { tag_name: string; draft: boolean; prerelease: boolean; assets: { name: string; browser_download_url: string; digest?: string }[] }[];
    const release = releases.find((r) => /^v2\./.test(r.tag_name) && !r.draft && !r.prerelease);
    const asset = release?.assets.find((a) => /^otp-shaded-.*\.jar$/.test(a.name));
    if (!release || !asset) throw new Error('No stable OTP 2.x shaded jar found.');
    console.log(`Downloading stable ${release.tag_name}: ${asset.name}`);
    await download(asset.browser_download_url, join(work, asset.name), 512 * MiB);
    const hash = sha256(await readFile(join(work, asset.name)));
    if (asset.digest && asset.digest !== `sha256:${hash}`) throw new Error('OTP release digest mismatch');
    await save('release.json', { version: release.tag_name, jar: asset.name, sha256: hash, url: asset.browser_download_url });
    // Metro extract, not a state download. Published polygon bounds -74.36,40.48 to -73.67,40.96.
    const osmUrl = 'https://download.bbbike.org/osm/bbbike/NewYork/NewYork.osm.pbf';
    await download(osmUrl, join(graphDir, 'core.osm.pbf'), 150 * MiB);
    await save('osm.json', { url: osmUrl, downloadedAt: new Date().toISOString(), bytes: (await stat(join(graphDir, 'core.osm.pbf'))).size,
      sha256: sha256(await readFile(join(graphDir, 'core.osm.pbf'))), bbox: [-74.36, 40.48, -73.67, 40.96],
      caveat: 'No streets outside metro bbox; transit-only stop endpoints can still be outside it. Unlinked stops/errors are reported, never treated as agreement.' });
  }
  if (args.has('--prepare')) await prepare(await loadBundle());
  if (args.has('--build')) {
    requireMemory();
    const bundle = await loadBundle();
    const p = await json<{ generation: string; date: string; feeds: { ns: string; file: string }[] }>(join(work, 'prepared.json'));
    if (p.generation !== bundle.manifest.generation || p.date !== bundle.date) throw new Error('Prepared inputs stale; rerun --prepare with the same --date.');
    const osm = await stat(join(graphDir, 'core.osm.pbf'));
    if (osm.size > 150 * MiB) throw new Error('OSM extract exceeds 150 MiB; supply a smaller extract.');
    await writeFile(join(graphDir, 'build-config.json'), JSON.stringify({
      osmCacheDataInMem: false, transitServiceStart: isoDate(bundle.dates[0]!), transitServiceEnd: isoDate(bundle.dates.at(-1)!),
      maxTransferDuration: '15m', osmDefaults: { timeZone: 'America/New_York' },
      transitFeeds: p.feeds.map((f) => ({ type: 'gtfs', feedId: f.ns, source: pathToFileURL(join(graphDir, f.file)).href })),
      osm: [{ source: pathToFileURL(join(graphDir, 'core.osm.pbf')).href, timeZone: 'America/New_York' }],
      gtfsDefaults: { blockBasedInterlining: false, discardMinTransferTimes: true },
    }, null, 2));
    await writeFile(join(graphDir, 'router-config.json'), JSON.stringify({ routingDefaults: {
      transferSlack: '300s', boardSlack: '0s', alightSlack: '0s', ignoreRealtimeUpdates: true,
      // Arrival endpoints are exact stops; enumerate all complex members without street access/egress.
      accessEgress: { maxDuration: '0s' }, walk: { speed: WALK_SPEED },
      maxJourneyDuration: '6h', numItineraries: 1000, searchWindow: '2h',
    } }, null, 2));
    await writeFile(join(graphDir, 'otp-config.json'), JSON.stringify({ otpFeatures: { GtfsGraphQlApi: true } }, null, 2));
    const release = await json<{ jar: string; sha256: string }>(join(work, 'release.json'));
    if (sha256(await readFile(join(work, release.jar))) !== release.sha256) throw new Error('Jar checksum mismatch');
    await rm(join(work, 'built.json'), { force: true });
    requireMemory(); // immediately before launching Java, not just before loading bundle inputs
    await java(join(work, release.jar), ['--build', '--save']);
    await save('built.json', { preparedHash: sha256(await readFile(join(work, 'prepared.json'))), graphHash: sha256(await readFile(join(graphDir, 'graph.obj'))),
      osmHash: sha256(await readFile(join(graphDir, 'core.osm.pbf'))), version: release, walkSpeed: WALK_SPEED, maxWalkSec: MAX_WALK_SEC, builtAt: new Date().toISOString() });
  }
  if (args.has('--serve')) {
    const release = await json<{ jar: string }>(join(work, 'release.json'));
    await java(join(work, release.jar), ['--load', '--serve', '--bindAddress', '127.0.0.1']);
  }
}
