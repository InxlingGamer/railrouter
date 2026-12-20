import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Session } from 'node:inspector/promises';
import { dirname, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { addDays, decodeTimetable, mergeTimetables, wallClockToMs,
  type AgencyId, type Network, type PlanQuery, type PlanResult, type ServiceDayTimetable } from '../../packages/core/src/index.ts';
import { plan } from '../../packages/engine/src/index.ts';
import { validateItinerary } from '../../packages/verify/src/index.ts';
import { canonicalJson } from './canonical.ts';

interface Manifest {
  generation: string;
  network: string;
  days: Record<string, Record<string, { file: string }>>;
}

const root = resolve(import.meta.dirname, '../..');
const options = new Map(process.argv.slice(2).map((arg) => {
  const match = /^--(dates|snapshot|check|profile|repetitions|report)=(.+)$/.exec(arg);
  if (!match) throw new Error(`Unknown option: ${arg}; see tools/bench/README.md`);
  return [match[1]!, match[2]!] as const;
}));
if (options.has('snapshot') && options.has('check')) throw new Error('Use either --snapshot or --check, not both');
const build = join(root, 'data/build');
const manifest = JSON.parse(await readFile(join(build, 'manifest.json'), 'utf8')) as Manifest;
const network = JSON.parse(gunzipSync(await readFile(join(build, manifest.network))).toString()) as Network;
// Match cli/plan.ts: current-generation manifest/network, decoded per-agency days, independent validator.
const days = new Map<string, ServiceDayTimetable>();
const missing: { agency: AgencyId; date: string }[] = [];
const agencies: AgencyId[] = ['njt-rail', 'njt-hblr', 'path', 'lirr', 'subway'];
for (const [date, entry] of Object.entries(manifest.days)) {
  const parts: ServiceDayTimetable[] = [];
  for (const agency of agencies) {
    const file = entry[agency];
    if (file) parts.push(decodeTimetable(gunzipSync(await readFile(join(build, file.file)))));
    else missing.push({ agency, date });
  }
  if (parts.length) days.set(date, mergeTimetables(parts));
}
const rules = JSON.parse(await readFile(join(root, 'config/rules.json'), 'utf8'));
const dateParts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
}).formatToParts(new Date());
const tomorrow = addDays(['year', 'month', 'day'].map((type) => dateParts.find((p) => p.type === type)!.value).join(''), 1);
if (!options.has('dates') && !days.has(tomorrow)) throw new Error(`Tomorrow (${tomorrow}) is not in generation ${manifest.generation}; rebuild timetables`);
const dates = options.get('dates')?.split(',') ?? [tomorrow];
for (const date of dates) {
  if (!/^\d{8}$/.test(date) || !days.has(date)) throw new Error(`Benchmark date unavailable: ${date}`);
}
if (options.has('snapshot') || options.has('check')) {
  const weekend = dates.some((date) => [0, 6].includes(new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T12:00:00Z`).getUTCDay()));
  if (new Set(dates).size < 2 || !weekend) throw new Error('Equality checks require at least two dates including a weekend; use --dates=YYYYMMDD,YYYYMMDD');
}

const pairs = [
  ['ninth-st-congress', 'bellmore'], ['bellmore', 'union-nj'], ['union-nj', 'bellmore'],
  ['njt-ez', 'ny-penn'], ['njt-st', 'subway-127'], ['ny-penn', 'bellmore'],
  ['njt-tr', 'lirr-141'], // Trenton -> Montauk
  ['njt-po', 'lirr-179'], // Port Jervis -> Ronkonkoma
  ['lirr-141', 'njt-st'], // Montauk -> Summit
] as const;
const clocks = [[8, 0], [12, 0], [17, 30]] as const;
const REPETITIONS = Number(options.get('repetitions') ?? 3);
if (!Number.isSafeInteger(REPETITIONS) || REPETITIONS < 1) throw new Error('--repetitions must be a positive integer');
const samples: { mode: 'depart' | 'arrive'; pair: string; ms: number; options: number; rejected: number; status: string }[] = [];
const results: { date: string; fromId: string; toId: string; mode: 'depart' | 'arrive'; query: PlanQuery; result: PlanResult }[] = [];
const station = (id: string) => {
  const found = network.complexes.find((c) => c.id === id);
  if (!found) throw new Error(`Benchmark station missing: ${id}`);
  return found;
};

// Profile only planning (including warmups), excluding bundle decoding and artifact serialization.
const profiler = options.has('profile') ? new Session() : undefined;
if (profiler) {
  profiler.connect();
  await profiler.post('Profiler.enable');
  await profiler.post('Profiler.setSamplingInterval', { interval: 1000 });
  await profiler.post('Profiler.start');
}
for (const date of dates) for (const [fromId, toId] of pairs) {
  const from = station(fromId);
  const to = station(toId);
  for (const mode of ['depart', 'arrive'] as const) {
    for (const [hour, minute] of clocks) {
      const atMs = wallClockToMs(date, hour, minute);
      const query: PlanQuery = {
        originStops: from.stops.map((s) => network.stops[s]!.id),
        destinationStops: to.stops.map((s) => network.stops[s]!.id),
        ...(mode === 'depart' ? { departAfterMs: atMs } : { arriveByMs: atMs }),
        bufferSec: 0, maxTransfers: 4, windowSec: 7200,
      };
      const run = () => plan({ network, days, missing,
        validate: (it, used) => validateItinerary(it, { network, days: used, rules, query }),
      }, query);
      const result = run(); // One unmeasured warmup per OD/time/mode; file loading is excluded.
      if (options.has('snapshot') || options.has('check')) results.push({ date, fromId, toId, mode, query, result });
      for (let repeat = 0; repeat < REPETITIONS; repeat++) {
        const start = performance.now();
        const result = run();
        samples.push({ mode, pair: `${from.name} → ${to.name}`, ms: performance.now() - start,
          options: result.itineraries.length, rejected: result.rejected.length, status: result.status.kind });
      }
    }
  }
}

async function artifact(file: string, contents: string) {
  await mkdir(dirname(resolve(file)), { recursive: true });
  await writeFile(file, contents);
}
if (profiler) {
  const { profile } = await profiler.post('Profiler.stop');
  profiler.disconnect();
  await artifact(options.get('profile')!, JSON.stringify(profile));
  console.log(`CPU profile: ${options.get('profile')}`);
}
if (options.has('snapshot') || options.has('check')) {
  const contents = canonicalJson({ generation: manifest.generation, dates, pairs, clocks, results });
  const hash = createHash('sha256').update(contents).digest('hex');
  if (options.has('check')) {
    const expected = await readFile(options.get('check')!);
    if (!expected.equals(Buffer.from(contents))) throw new Error(`Results differ from ${options.get('check')}; revert the engine change`);
    console.log(`Byte-identical: ${results.length} full PlanResults; SHA-256 ${hash}`);
  } else {
    await artifact(options.get('snapshot')!, contents);
    console.log(`Snapshot: ${results.length} full PlanResults; SHA-256 ${hash}`);
  }
}

function stats(rows: typeof samples) {
  const sorted = rows.map((r) => r.ms).sort((a, b) => a - b);
  const percentile = (p: number) => sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)]!.toFixed(1);
  return `${rows.length} | ${percentile(0.5)} | ${percentile(0.95)} | ${percentile(1)} | ${rows.filter((r) => r.options === 0).length} | ${rows.reduce((n, r) => n + r.rejected, 0)}`;
}
const table = [
  '## Engine benchmark',
  '',
  `Generation \`${manifest.generation}\`; dates ${dates.map((d) => `\`${d}\``).join(', ')} in America/New_York; ${REPETITIONS} repetitions at 08:00, 12:00, 17:30.`,
  'Warm runs include independent validation; exclude bundle loading. Report only: no timing thresholds.',
  '',
  '| Query | Samples | p50 ms | p95 ms | Max ms | Empty results | Validator rejections |',
  '|---|---:|---:|---:|---:|---:|---:|',
  ...(['depart', 'arrive'] as const).map((mode) => `| **${mode} (all OD pairs)** | ${stats(samples.filter((r) => r.mode === mode))} |`),
  ...pairs.flatMap(([from, to]) => (['depart', 'arrive'] as const).map((mode) => {
    const pair = `${station(from).name} → ${station(to).name}`;
    return `| ${mode}: ${pair} | ${stats(samples.filter((r) => r.pair === pair && r.mode === mode))} |`;
  })),
  '',
  `Result status counts: ${JSON.stringify(samples.reduce<Record<string, number>>((counts, sample) => {
    counts[sample.status] = (counts[sample.status] ?? 0) + 1; return counts;
  }, {}))}`,
  '',
].join('\n');
console.log(table);
if (options.has('report')) await artifact(options.get('report')!, table);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, table);
