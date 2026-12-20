import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { wallClockToMs, type Network } from '../../../packages/core/src/index.ts';
import type { ComplexesConfig } from '../../../packages/pipeline/src/compile/network.ts';
import { root, work, json, loadBundle, checkPrepared, cell, WALK_SPEED, save } from './common.ts';
import { coordinate, Otp } from './otp.ts';

export function expandMember(network: Network, id: string): number[] {
  const exact = network.stops.flatMap((s, i) => s.id === id ? [i] : []);
  // MTA parent station identities expand to their directional platforms, exactly as the compiler does.
  return exact.length ? exact : network.stops.flatMap((s, i) => s.agency === 'subway' && (s.id === `${id}N` || s.id === `${id}S`) ? [i] : []);
}
export function walkFlag(curated: number, otp: number): string {
  const d = otp - curated;
  if (d > 60 || (curated > 0 && d / curated > 0.2)) return 'TOO OPTIMISTIC';
  if (d < -60 || (curated > 0 && d / curated < -0.2)) return 'MUCH SHORTER (interiors?)';
  return 'OK';
}
export async function runWalks() {
  const bundle = await loadBundle();
  await checkPrepared(bundle);
  const otp = await Otp.connect(), curated = await json<ComplexesConfig>(join(root, 'config/complexes.json'));
  const { network } = bundle, at = wallClockToMs(bundle.date, 12, 0);
  const entries: { table: string; label: string; from?: number; to?: number; sec: number }[] = [];
  curated.walks.forEach((w, index) => {
    const a = w.a.flatMap((id) => expandMember(network, id)), b = w.b.flatMap((id) => expandMember(network, id));
    const missing = [...w.a, ...w.b].filter((id) => !expandMember(network, id).length);
    if (missing.length) entries.push({ table: 'Curated', label: `#${index + 1} missing: ${missing.join(', ')}`, sec: w.walkSec });
    // Check every platform combination, in both directions; no optimistic minimum over multiple entrances.
    for (const from of a) for (const to of b) for (const [x, y] of [[from, to], [to, from]] as const) {
      entries.push({ table: 'Curated', label: `#${index + 1} ${network.stops[x]!.id} → ${network.stops[y]!.id}`, from: x, to: y, sec: w.walkSec });
    }
  });
  const seen = new Set<string>();
  const inferred = network.transfers.filter((t) => {
    if (t.source !== 'estimate' || t.from === t.to) return false;
    const a = network.stops[t.from]!, b = network.stops[t.to]!;
    const major = (s: typeof a) => /penn|herald|times|fulton|world trade|secaucus|hoboken/i.test(network.complexes[s.complex]!.name);
    // Most same-complex directional platform links come from GTFS transfers (source "feed").
    // Include inferred street links incident to these complexes to supply the requested top 30.
    if (!major(a) && !major(b)) return false;
    const key = [t.from, t.to].sort((x, y) => x - y).join(':');
    if (seen.has(key)) return false; seen.add(key); return true;
  }).sort((a, b) => b.walkSec - a.walkSec || a.from - b.from || a.to - b.to).slice(0, 30);
  for (const t of inferred) for (const [from, to] of [[t.from, t.to], [t.to, t.from]] as const) entries.push({
    table: 'Inferred', label: `${network.complexes[network.stops[from]!.complex]!.name} → ${network.complexes[network.stops[to]!.complex]!.name}: ${network.stops[from]!.id} → ${network.stops[to]!.id}`,
    from, to, sec: t.walkSec,
  });
  // MTA transfers.txt links between platforms at different coordinates, once per parent-station pair (N/S share a walk).
  const feedSeen = new Set<string>();
  const feed = network.transfers.filter((t) => {
    if (t.source !== 'feed' || t.from === t.to) return false;
    const a = network.stops[t.from]!, b = network.stops[t.to]!;
    if (a.lat === b.lat && a.lon === b.lon) return false;
    const key = [a.id.replace(/[NS]$/, ''), b.id.replace(/[NS]$/, '')].sort().join('>');
    if (feedSeen.has(key)) return false; feedSeen.add(key); return true;
  }).sort((a, b) => b.walkSec - a.walkSec || a.from - b.from || a.to - b.to);
  for (const t of feed) for (const [from, to] of [[t.from, t.to], [t.to, t.from]] as const) entries.push({
    table: 'Feed', label: `${network.complexes[network.stops[from]!.complex]!.name} → ${network.complexes[network.stops[to]!.complex]!.name}: ${network.stops[from]!.id} → ${network.stops[to]!.id}`,
    from, to, sec: t.walkSec,
  });
  const cache = new Map<string, { sec: number; distance: number }>();
  const results: { table: string; pair: string; curatedSec: number; otpSec?: number; distance?: number; flag: string }[] = [];
  for (const entry of entries) {
    if (entry.from === undefined || entry.to === undefined) { results.push({ table: entry.table, pair: entry.label, curatedSec: entry.sec, flag: 'MISSING STOP' }); continue; }
    const a = network.stops[entry.from]!, b = network.stops[entry.to]!;
    const key = `${a.lat},${a.lon}>${b.lat},${b.lon}`;
    try {
      let walk = cache.get(key);
      if (!walk) {
        const paths = await otp.plan(coordinate(a.lat, a.lon), coordinate(b.lat, b.lon), at, true);
        const best = paths[0];
        if (!best) throw new Error('No OSM walking path');
        walk = { sec: Math.round((best.endTime - best.startTime) / 1000), distance: Math.round(best.walkDistance) };
        cache.set(key, walk);
      }
      results.push({ table: entry.table, pair: entry.label, curatedSec: entry.sec, otpSec: walk.sec, distance: walk.distance, flag: walkFlag(entry.sec, walk.sec) });
    } catch (e) { results.push({ table: entry.table, pair: entry.label, curatedSec: entry.sec, flag: `UNAVAILABLE: ${e instanceof Error ? e.message : e}` }); }
    if (results.length % 30 === 0) console.log(`Walk checks ${results.length}/${entries.length}`);
  }
  const optimistic = results.filter((r) => r.flag === 'TOO OPTIMISTIC'), shorter = results.filter((r) => r.flag.startsWith('MUCH SHORTER'));
  const unavailable = results.filter((r) => r.otpSec === undefined);
  const proposals = curated.walks.flatMap((w, index) => {
    const flagged = optimistic.filter((r) => r.table === 'Curated' && r.pair.startsWith(`#${index + 1} `));
    if (!flagged.length) return [];
    const longest = Math.max(...flagged.map((r) => r.otpSec!));
    return [`| #${index + 1}: ${cell(w.note ?? `${w.a.join(', ')} → ${w.b.join(', ')}`)} | ${w.walkSec} | ${longest} | ${Math.ceil(longest / 30) * 30} |`];
  });
  const table = (kind: string) => [
    `## ${kind} walks`, '',
    ...(kind === 'Feed' ? ['MTA `transfers.txt` minimums between platforms at different coordinates, one platform pair per parent-station pair, both directions. The engine requires max(300, walk + 120) s, so a feed walk of 180 s or less is already held to 300 s. OTP routes via OSM street entrances where in-system passageways are unmapped, so a longer OTP time is a prompt to check the station, not a measurement.', ''] : []),
    ...(kind === 'Inferred' ? ['Only seven undirected inferred links lie wholly within the named major complexes in this bundle; most internal platform links have source `feed`. To reach the requested top 30, this table includes inferred street links incident to those complexes. Longest walkSec first; both directions checked.', ''] : []),
    '| Pair (directed platforms) | Curated/estimate s | OTP s | OTP distance m | OTP − ours s | Flag |', '|---|---:|---:|---:|---:|---|',
    ...results.filter((r) => r.table === kind).map((r) => `| ${cell(r.pair)} | ${r.curatedSec} | ${r.otpSec ?? '—'} | ${r.distance ?? '—'} | ${r.otpSec === undefined ? '—' : r.otpSec - r.curatedSec} | ${cell(r.flag)} |`), '',
  ].join('\n');
  const report = `# OTP walk check\n\nGeneration ${bundle.manifest.generation}; date ${bundle.date}; OTP default walk speed explicitly set to ${WALK_SPEED} m/s.\n${curated.walks.length} curated definitions expanded in both directions; ${inferred.length} longest inferred undirected links in major complexes and ${feed.length} MTA feed transfer links, checked both ways.\n\n${results.length} directed comparisons; ${optimistic.length} too optimistic; ${shorter.length} much shorter; ${unavailable.length} unavailable. Flags use **>20% OR >60 s** longer; shorter uses the symmetric thresholds. Missing paths are not agreement.\n\nStation interiors, paid areas, mezzanines, elevators and deep platforms are often missing from OSM. OTP can snap to a street or route outside; a much shorter result does not justify reducing an interior walk. Platform coordinates can coincide even though stairs take time. Review every flag before changing config. Distances and durations are OTP outputs, not straight-line estimates. No config changes were made.\n\n## Config review candidates\n\nProposed increases to review after checking the actual interior/entrance route. The candidate rounds the longest flagged OTP observation up to 30s; it is a proposal, not a measured timetable value or an automatic replacement. Do not reduce any walk from this street-only check.\n\n| Curated definition | Current s | Longest flagged OTP s | Candidate for review s |\n|---|---:|---:|---:|\n${proposals.join('\n')}\n\n${table('Curated')}\n${table('Inferred')}\n${table('Feed')}`;
  await save('walks-results.json', results);
  await writeFile(join(work, 'walks-report.md'), report);
  console.log(`Wrote data/otp/walks-report.md: ${optimistic.length} optimistic, ${unavailable.length} unavailable`);
  if (unavailable.length) process.exitCode = 1;
}
