import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { AGENCY_IDS, addDays, localDateOf, decodeTimetable, mergeTimetables,
  type AgencyId, type Network, type ServiceDayTimetable } from '../../../packages/core/src/index.ts';
import type { RulesConfig } from '../../../packages/pipeline/src/compile/network.ts';

export const root = resolve(import.meta.dirname, '../../..');
export const work = join(root, 'data/otp');
export const graphDir = join(work, 'graph');
export const WALK_SPEED = 1.35; // OTP 2.10 default, explicitly pinned for reproducibility.
export const MAX_WALK_SEC = 900; // apps/web/src/lib/storage.ts DEFAULT_SETTINGS.maxWalkMin = 15.
export const WINDOW_SEC = 7200;
export const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
export const option = (key: string) => {
  const i = process.argv.indexOf(`--${key}`);
  if (i < 0) return undefined;
  const value = process.argv[i + 1];
  if (!value || value.startsWith('--')) throw new Error(`Missing --${key} value`);
  return value;
};
export const json = async <T>(path: string): Promise<T> => JSON.parse(await readFile(path, 'utf8')) as T;
export async function save(name: string, value: unknown) {
  await mkdir(work, { recursive: true });
  await writeFile(join(work, name), JSON.stringify(value, null, 2) + '\n');
}
export const cell = (s: unknown) => String(s ?? '—').replaceAll('|', '\\|').replaceAll('\n', ' ');
export const clock = (ms: number) => new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
}).format(ms);
export interface Manifest {
  generation: string; network: string; rules: string;
  days: Record<string, Record<string, { file: string; feedId: string; sha256: string; coverage: string }>>;
}
export async function loadBundle() {
  const manifest = await json<Manifest>(join(root, 'data/build/manifest.json'));
  const network = JSON.parse(gunzipSync(await readFile(join(root, 'data/build', manifest.network))).toString()) as Network;
  const rules = await json<RulesConfig>(join(root, 'data/build', manifest.rules));
  const full = (date: string) => AGENCY_IDS.every((ns) => manifest.days[date]?.[ns]?.coverage === 'full');
  const prepared = await json<{ generation: string; date: string }>(join(work, 'prepared.json')).catch(() => undefined);
  const date = option('date') ?? (prepared?.generation === manifest.generation ? prepared.date : undefined) ?? Object.keys(manifest.days).sort().find((d) =>
    d >= localDateOf(Date.now()) && ![0, 6].includes(new Date(`${isoDate(d)}T12:00:00Z`).getUTCDay()) &&
    [addDays(d, -1), d, addDays(d, 1)].every(full));
  if (!date || !/^\d{8}$/.test(date) || [0, 6].includes(new Date(`${isoDate(date)}T12:00:00Z`).getUTCDay()) ||
    ![addDays(date, -1), date, addDays(date, 1)].every(full)) throw new Error('Need a weekday with complete D-1/D/D+1 coverage; specify --date YYYYMMDD.');
  const dates = [addDays(date, -1), date, addDays(date, 1)];
  const days = new Map<string, ServiceDayTimetable>();
  for (const d of dates) {
    const parts = await Promise.all(AGENCY_IDS.map(async (ns) => {
      const entry = manifest.days[d]![ns]!;
      const bytes = await readFile(join(root, 'data/build', entry.file));
      if (sha256(bytes) !== entry.sha256) throw new Error(`Bundle checksum mismatch: ${entry.file}`);
      return decodeTimetable(gunzipSync(bytes));
    }));
    days.set(d, mergeTimetables(parts));
  }
  return { manifest, network, rules, date, dates, days };
}
export type Bundle = Awaited<ReturnType<typeof loadBundle>>;
export const isoDate = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
export interface Prepared {
  generation: string; date: string; dates: string[];
  feeds: { ns: AgencyId; file: string; sha256: string; trips: number }[];
  inputs: { id: string; sha256: string; fetchedAt: string }[];
  // Maps OTP feed-scoped trip IDs back to agency trip identities and service dates.
  trips: Record<string, { id: string; date: string }>;
}
export async function checkPrepared(bundle: Bundle) {
  const p = await json<Prepared>(join(work, 'prepared.json'));
  if (p.generation !== bundle.manifest.generation || p.date !== bundle.date) throw new Error('Graph inputs differ from bundle/date; rerun setup --prepare and --build.');
  for (const f of p.feeds) if (sha256(await readFile(join(graphDir, f.file))) !== f.sha256) throw new Error(`Modified GTFS input: ${f.file}`);
  const built = await json<{ preparedHash: string; osmHash: string; graphHash: string }>(join(work, 'built.json'));
  if (built.preparedHash !== sha256(await readFile(join(work, 'prepared.json')))) throw new Error('Graph is stale; run setup --build.');
  if (built.osmHash !== sha256(await readFile(join(graphDir, 'core.osm.pbf')))) throw new Error('OSM changed; rebuild graph.');
  if (built.graphHash !== sha256(await readFile(join(graphDir, 'graph.obj')))) throw new Error('Graph changed; rebuild graph.');
  return p;
}
