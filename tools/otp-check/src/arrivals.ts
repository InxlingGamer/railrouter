import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { wallClockToMs, type Itinerary, type PlanQuery, type StationComplex, type Network } from '../../../packages/core/src/index.ts';
import { plan } from '../../../packages/engine/src/index.ts';
import { validateItinerary } from '../../../packages/verify/src/index.ts';
import { work, loadBundle, checkPrepared, save, clock, cell, MAX_WALK_SEC, WINDOW_SEC, WALK_SPEED, type Bundle } from './common.ts';
import { Otp, stopLocation, type OtpItinerary } from './otp.ts';

export function rng(seed: number) {
  let state = seed >>> 0;
  return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4294967296; };
}
export function samplePairs(complexes: StationComplex[], active: Set<number>, seed = 15015): [StationComplex, StationComplex][] {
  const find = (id: string) => {
    const c = complexes.find((c) => c.id === id || c.formerIds?.includes(id));
    if (!c) throw new Error(`Priority complex missing: ${id}`); return c;
  };
  const origin = find('ninth-st-congress');
  const pairs: [StationComplex, StationComplex][] = ['bellmore', 'union-nj', 'njt-ez', 'subway-127'].map((id) => [origin, find(id)]);
  const seen = new Set(pairs.map(([a, b]) => `${a.id}>${b.id}`));
  const candidates = complexes.filter((c) => c.stops.some((s) => active.has(s)));
  const random = rng(seed);
  for (let attempts = 0; pairs.length < 60 && attempts < 10000; attempts++) {
    const a = candidates[Math.floor(random() * candidates.length)]!, b = candidates[Math.floor(random() * candidates.length)]!;
    const key = `${a.id}>${b.id}`;
    if (a.id === b.id || seen.has(key)) continue;
    seen.add(key); pairs.push([a, b]);
  }
  if (pairs.length !== 60) throw new Error('Insufficient distinct active complexes for 60 OD pairs');
  return pairs;
}
export function compare(oursMs: number, otpMs: number) {
  const delta = (oursMs - otpMs) / 1000;
  return { delta, agreement: Math.abs(delta) <= 120, earlier: delta < 0, later: delta > 120 };
}
export function endpointCompatible(it: OtpItinerary, origins: Set<string>, destinations: Set<string>, atMs: number) {
  const transit = it.legs.filter((l) => l.transitLeg);
  const first = transit[0], last = transit.at(-1);
  return !!first && !!last && origins.has(first.from.stop?.gtfsId ?? '') && destinations.has(last.to.stop?.gtfsId ?? '') &&
    first.startTime >= atMs && first.startTime < atMs + WINDOW_SEC * 1000 &&
    // Exact-stop endpoints: the engine includes no street access/egress. OTP cannot start by walking to a different complex.
    !it.legs.slice(0, it.legs.indexOf(first)).some((l) => l.duration > 0) &&
    !it.legs.slice(it.legs.indexOf(last) + 1).some((l) => l.duration > 0) &&
    it.legs.every((l) => l.transitLeg ? ['RAIL', 'SUBWAY', 'TRAM'].includes(l.mode) : l.mode === 'WALK' && l.duration <= MAX_WALK_SEC) && it.numberOfTransfers <= 4;
}
const summaryOurs = (it: Itinerary) => it.legs.map((l) => l.kind === 'transit' ?
  `${l.routeName} [${l.tripId}@${l.serviceDate}] ${l.board.stopId} ${clock(l.board.time.scheduledMs)} → ${l.alight.stopId} ${clock(l.alight.time.scheduledMs)}` :
  `change ${l.fromStopId} → ${l.toStopId}: walk ${l.walkSec}s, required ${l.requiredSec}s, available ${l.availableSec}s (${l.rule})`).join('; ');
const summaryOtp = (it: OtpItinerary) => it.legs.map((l) => l.transitLeg ?
  `${l.route?.shortName || l.route?.longName || l.mode} [${l.trip?.gtfsId}] ${l.from.stop?.gtfsId} ${clock(l.startTime)} → ${l.to.stop?.gtfsId} ${clock(l.endTime)}` :
  `walk ${l.from.name} → ${l.to.name} ${Math.round(l.duration)}s/${Math.round(l.distance)}m`).join('; ');

function ruleExplanation(bundle: Bundle, otp: OtpItinerary, query: PlanQuery): string | undefined {
  const rides = otp.legs.filter((l) => l.transitLeg);
  const changes: { from: number; to: number; required: number; baseline: number; available: number; rule: string }[] = [];
  for (let i = 1; i < rides.length; i++) {
    const a = rides[i - 1]!, b = rides[i]!;
    const from = bundle.network.stops.findIndex((s) => s.id === a.to.stop?.gtfsId);
    const to = bundle.network.stops.findIndex((s) => s.id === b.from.stop?.gtfsId);
    const edge = bundle.network.transfers.filter((t) => t.from === from && t.to === to && t.walkSec <= MAX_WALK_SEC).sort((a, b) => a.requiredSec - b.requiredSec)[0];
    if (!edge) return undefined; // A topology mismatch is not a stricter-rule explanation.
    const available = (b.startTime - a.endTime) / 1000;
    if (available >= edge.requiredSec) continue;
    const baseline = Math.max(300, from === to ? 0 : edge.walkSec + 300);
    if (available < baseline || edge.requiredSec <= baseline) return undefined; // Physical walk disagreement, not just rules.
    changes.push({ from, to, required: edge.requiredSec, baseline, available, rule: edge.rule ?? 'requiredSec' });
  }
  if (!changes.length) return undefined;
  // Connection penalties can miss a train and amplify by a whole headway. Never subtract a sum of rule seconds from arrival time.
  // Demonstrate the earlier arrival by rerouting after relaxing ONLY the stricter edges witnessed in OTP's path.
  const relaxed: Network = { ...bundle.network, transfers: bundle.network.transfers.map((t) => {
    const change = changes.find((c) => c.from === t.from && c.to === t.to);
    return change ? { ...t, requiredSec: Math.min(t.requiredSec, change.baseline) } : t;
  }) };
  const diagnosticRules = { ...bundle.rules, pairRules: [], walkSlackSec: 0, earlyAlightSlackSec: 0 };
  const result = plan({ network: relaxed, days: bundle.days, missing: [],
    validate: (it, days) => validateItinerary(it, { network: relaxed, days, rules: diagnosticRules, query }) }, query);
  const best = result.itineraries.reduce<Itinerary | undefined>((best, it) => !best || it.arrivalMs < best.arrivalMs ? it : best, undefined);
  if (!best || Math.abs(best.arrivalMs - otp.endTime) > 120_000) return undefined;
  return changes.map((c) => `${bundle.network.stops[c.from]!.id} → ${bundle.network.stops[c.to]!.id}: ${c.rule}, need ${c.required}s vs OTP gap ${c.available}s; diagnostic baseline ${c.baseline}s`).join('; ') + `; independently validated diagnostic reroute arrives ${clock(best.arrivalMs)}`;
}
interface Row {
  from: string; to: string; hour: number; minute: number; status: string; deltaSec?: number;
  ours?: Itinerary; otp?: OtpItinerary; explanation?: string; error?: string; discarded: number; validatorRejections: number;
}
export async function runArrivals() {
  const bundle = await loadBundle(), prepared = await checkPrepared(bundle), otp = await Otp.connect();
  const active = new Set<number>();
  for (const p of bundle.days.get(bundle.date)!.patterns) for (const s of p.stops) active.add(s);
  const pairs = samplePairs(bundle.network.complexes, active);
  const rows: Row[] = [];
  const clocks = [[8, 0], [12, 0], [17, 30]] as const;
  await save('arrival-sample.json', { generation: bundle.manifest.generation, date: bundle.date, seed: 15015, pairs: pairs.map(([a, b]) => [a.id, b.id]), clocks });
  for (const [from, to] of pairs) for (const [hour, minute] of clocks) {
    const atMs = wallClockToMs(bundle.date, hour, minute);
    const origins = new Set(from.stops.map((s) => bundle.network.stops[s]!.id));
    const destinations = new Set(to.stops.map((s) => bundle.network.stops[s]!.id));
    const query: PlanQuery = { originStops: [...origins], destinationStops: [...destinations], departAfterMs: atMs,
      bufferSec: 0, maxTransfers: 4, maxWalkSec: MAX_WALK_SEC, windowSec: WINDOW_SEC };
    const result = plan({ network: bundle.network, days: bundle.days, missing: [],
      validate: (it, days) => validateItinerary(it, { network: bundle.network, days, rules: bundle.rules, query }) }, query);
    const ours = result.itineraries.reduce<Itinerary | undefined>((best, it) => !best || it.arrivalMs < best.arrivalMs ? it : best, undefined);
    const row: Row = { from: from.id, to: to.id, hour, minute, status: 'unavailable', discarded: 0, validatorRejections: result.rejected.length, ...(ours ? { ours } : {}) };
    try {
      const paths: OtpItinerary[] = [];
      // Enumerate exact platform pairs to give OTP the same zero-cost choice of station platforms as the engine.
      for (const a of origins) for (const b of destinations) {
        const returned = await otp.plan(stopLocation(a), stopLocation(b), atMs);
        for (const it of returned) {
          if (!endpointCompatible(it, origins, destinations, atMs)) { row.discarded++; continue; }
          if (it.legs.filter((l) => l.transitLeg).some((l) => !prepared.trips[l.trip?.gtfsId ?? ''])) throw new Error('OTP trip not in prepared manifest');
          paths.push(it);
        }
      }
      const best = paths.sort((a, b) => a.endTime - b.endTime)[0];
      if (best) row.otp = best;
      if (ours && best) {
        const c = compare(ours.arrivalMs, best.endTime); row.deltaSec = c.delta;
        row.status = c.earlier ? 'FLAG: ours earlier' : c.later ? 'FLAG: unexplained later' : 'agreement';
        if (c.later) {
          const reason = ruleExplanation(bundle, best, query);
          if (reason) { row.status = 'expected stricter rules'; row.explanation = reason; }
        }
      } else if (!best && row.discarded) { row.status = 'incomparable endpoints/walk cap'; }
      else if (!ours && !best) row.status = 'both no route';
      else if (!ours) row.status = 'FLAG: engine no route';
      else row.status = 'FLAG: OTP no route';
    } catch (e) { row.error = e instanceof Error ? e.message : String(e); }
    rows.push(row);
    // Persist progress so interruption cannot turn an incomplete run into a claimed agreement.
    await save('arrivals-results.json', rows);
    console.log(`${rows.length}/180 ${from.name} → ${to.name} ${hour}:${String(minute).padStart(2, '0')} ${row.status}${row.deltaSec === undefined ? '' : ` (${row.deltaSec}s)`}`);
  }
  const comparable = rows.filter((r) => r.ours && r.otp), agreed = comparable.filter((r) => Math.abs(r.deltaSec!) <= 120);
  const flagged = rows.filter((r) => r.status.startsWith('FLAG'));
  const unavailable = rows.filter((r) => r.error || r.status.startsWith('incomparable'));
  const detail = rows.filter((r) => r.status.startsWith('FLAG') || (r.deltaSec !== undefined && Math.abs(r.deltaSec) > 120) || r.error || r.status.startsWith('incomparable'));
  const report = [
    '# OTP earliest-arrival cross-check', '',
    `Generation ${bundle.manifest.generation}; weekday ${bundle.date} (America/New_York); seed 15015; 60 OD pairs × 08:00, 12:00, 17:30 = 180 searches.`,
    `Priority: 9th St–Congress St → Bellmore, Union, Elizabeth, Times Sq. All times scheduled; per-source fetch times/hashes in prepared.json.`,
    `OTP default walking speed ${WALK_SPEED} m/s; transfer slack 300s (OTP **adds** this to physical walking); max 4 transfers; departure window 2h; max journey 6h; max individual walk ${MAX_WALK_SEC}s.`,
    'OTP street transfers are precomputed only to 15m and every returned walk is checked again. Deprecated maxWalkDistance is deliberately not used (it has no effect in OTP 2.x). Exact platform endpoint pairs are enumerated; itineraries requiring street access/egress are excluded.', '',
    `**Agreement within 2 min: ${agreed.length}/${comparable.length} (${comparable.length ? (100 * agreed.length / comparable.length).toFixed(1) : 'N/A'}%).** ${rows.filter((r) => r.status === 'expected stricter rules').length} additional rule-explained later cases; ${flagged.length} flagged; ${unavailable.length} unavailable/incomparable; ${rows.filter((r) => r.status === 'both no route').length} both no route.`,
    `Independent validator rejections: ${rows.reduce((n, r) => n + r.validatorRejections, 0)}. Both-no-route and unavailable searches are excluded from the agreement denominator. Every earlier engine arrival is flagged, including differences below 2 min.`, '',
    'A later result is explained only when OTP violates a mapped stricter transfer, the physical walk and 300s baseline fit, and an independently validated diagnostic reroute relaxing those witnessed edges reproduces the OTP arrival within 2 min. This accounts for missed-train headways; summing rule margins cannot explain them. The diagnostic uses separate relaxed rules and never changes the primary network/query/config.', '',
    'OSM station interiors can be missing. OTP topology may allow street links absent from our network or miss permitted links. The metro extract lacks outer NJ/Long Island streets: endpoint/unlinked-stop errors are recorded. Debug itinerary filtering returns all candidates inside the window; OTP remains a cross-check, not proof of global optimum. Feed transfer shortcuts, shapes and block interlining are omitted; export timings/flags are verified against raw inputs.', '',
    '| OD | NY clock | Ours arrival | OTP arrival | Ours − OTP s | Result |', '|---|---|---|---|---:|---|',
    ...rows.map((r) => `| ${cell(r.from)} → ${cell(r.to)} | ${r.hour}:${String(r.minute).padStart(2, '0')} | ${r.ours ? clock(r.ours.arrivalMs) : '—'} | ${r.otp ? clock(r.otp.endTime) : '—'} | ${r.deltaSec ?? '—'} | ${cell(r.status)} |`), '',
    '## Disagreements and unavailable comparisons', '',
    ...detail.flatMap((r) => [
      `### ${r.from} → ${r.to} at ${r.hour}:${String(r.minute).padStart(2, '0')}`, '',
      `${r.status}; delta ${r.deltaSec ?? 'N/A'}s; discarded endpoint/walk alternatives ${r.discarded}; validator rejections ${r.validatorRejections}.`,
      ...(r.error ? [`OTP error: ${r.error}`] : []), ...(r.explanation ? [`Rule evidence: ${r.explanation}`] : []),
      `RailRouter: ${r.ours ? summaryOurs(r.ours) : 'no route'}`, `OTP: ${r.otp ? summaryOtp(r.otp) : 'no compatible route'}`, '',
    ]),
  ].join('\n');
  await writeFile(join(work, 'arrivals-report.md'), report + '\n');
  console.log(`Wrote data/otp/arrivals-report.md: ${agreed.length}/${comparable.length} agreement, ${flagged.length} flags, ${unavailable.length} unavailable`);
  if (unavailable.length) process.exitCode = 1;
}
