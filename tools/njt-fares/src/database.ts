import type { CachedResponse } from './client.ts';
import type { ChartRow, ParsedChart } from './fare-parser.ts';
import type { StationMapping } from './mapping.ts';

export interface MappedRow extends ChartRow { originIds: string[]; stationIds: string[]; mappingReason: string | null }
export interface MappedChart extends Omit<ParsedChart, 'rows'> { title: string; url: string; metadata: CachedResponse; rows: MappedRow[] }
export interface Evidence { origin: string; destination: string; cents: number; chart: string; label: string; section: string; condition: string | null }
export const HUBS = ['njt-rail:109', 'njt-rail:112', 'njt-rail:63'] as const;

export function buildDatabase(charts: readonly MappedChart[], stations: readonly StationMapping[]) {
  const prices: Record<string, Record<string, number>> = {};
  const conditions: Record<string, Record<string, string>> = {};
  const evidence = new Map<string, Evidence>();
  const mismatches: { primary: Evidence; conditional: Evidence }[] = [];
  const overrides: { old: Evidence; printedException: Evidence }[] = [];
  const selectedByChart = new Map<string, Evidence[]>();
  for (const chart of charts) {
    if (!chart.symmetric) throw new Error('This builder requires an explicit to/from heading');
    const selected = new Map<string, Evidence>();
    for (const row of chart.rows) {
      if (row.cents === null || row.mappingReason) continue;
      for (const origin of row.originIds) for (const destination of row.stationIds) {
        if (origin === destination) continue;
        const key = origin + '/' + destination;
        const next: Evidence = { origin, destination, cents: row.cents, chart: chart.title, label: row.station, section: row.section, condition: null };
        const old = selected.get(key);
        if (old && old.cents !== next.cents) {
          if (row.section !== 'exception' || old.section !== 'main') throw new Error(`Contradictory printed fares within ${chart.title}: ${key}`);
          overrides.push({ old, printedException: next });
        }
        selected.set(key, next);
      }
    }
    selectedByChart.set(chart.title, [...selected.values()]);
  }
  const add = (item: Evidence) => {
    for (const [origin, destination] of [[item.origin, item.destination], [item.destination, item.origin]]) {
      if (!origin || !destination || origin === destination) continue;
      const key = origin + '/' + destination;
      const old = evidence.get(key);
      if (old && old.cents !== item.cents) {
        if (!item.condition) throw new Error(`Conflicting primary source: ${key}`);
        // Keep the explicit named-hub quote. Preserve the route-qualified alternative for review.
        if (origin === item.origin) mismatches.push({ primary: old, conditional: item });
        continue;
      }
      if (old) continue;
      evidence.set(key, { ...item, origin, destination });
      (prices[origin] ??= {})[destination] = item.cents / 100;
      if (item.condition) (conditions[origin] ??= {})[destination] = item.condition;
    }
  };
  for (const items of selectedByChart.values()) for (const item of items) add(item);
  for (const chart of charts) {
    if (!chart.continuationText) continue;
    if (!/via Waterfront Connection/i.test(chart.continuationText)) throw new Error('Unrecognized continuation restriction');
    const origin = chart.title === 'Hoboken Station' ? 'njt-rail:112' : 'njt-rail:63';
    for (const item of selectedByChart.get(chart.title) ?? []) {
      if (origin !== item.destination) add({ ...item, origin, condition: 'via Waterfront Connection' });
    }
  }
  const sources = Object.fromEntries(HUBS.map(hub => [hub, charts.filter(c =>
    [...evidence.values()].some(e => e.chart === c.title && (e.origin === hub || e.destination === hub)))
    .map(c => ({ url: c.url, titleText: c.titleText, dateText: c.dateText, continuationText: c.continuationText,
      role: c.rows.some(r => r.originIds.includes(hub)) ? 'named-hub table' :
        c.continuationText ? 'other named-hub pairs and via Waterfront Connection only' : 'other named-hub pair',
      retrievedAt: c.metadata.requestedAt, sha256: c.metadata.sha256 }))]));
  const database = {
    $comment: 'NJ TRANSIT rail adult one-way fares, bought before boarding, from four official PDFs. Hub coverage plus explicitly listed ACRL pairs; missing means unknown. Printed exception rows supersede main-table rows. Some Hoboken/Newark fares require the Waterfront Connection: retain fareConditions when quoting. Keys are compiled API stop IDs, not public ZIP IDs. See tools/njt-fares and docs/reports/njt-fares-2026-10.md.',
    agency: 'njt-rail', currency: 'USD', effectiveFrom: '2026-07-01',
    retrievedAt: charts.map(c => c.metadata.requestedAt).sort().at(-1), source: charts.map(c => c.url),
    symmetric: true, coverage: 'hubs', hubs: [...HUBS], sources,
    lineSources: charts.filter(c => c.title === 'Atlantic City Rail Line').map(c => ({ url: c.url, titleText: c.titleText, dateText: c.dateText,
      retrievedAt: c.metadata.requestedAt, sha256: c.metadata.sha256 })),
    stations: Object.fromEntries(stations.map(s => [s.id, s.code ?? s.name])), fares: prices, fareConditions: conditions,
  };
  return { database, evidence: [...evidence.values()], mismatches, overrides, selectedByChart };
}

export function decreasingFares(ids: readonly string[], prices: Readonly<Record<string, number>>): { closer: string; farther: string; closerFare: number; fartherFare: number }[] {
  const found = ids.filter(id => prices[id] !== undefined);
  const outliers = [];
  for (let i = 1; i < found.length; i++) {
    const closer = found[i - 1], farther = found[i];
    if (!closer || !farther) continue;
    const closerFare = prices[closer], fartherFare = prices[farther];
    if (closerFare !== undefined && fartherFare !== undefined && fartherFare < closerFare) outliers.push({ closer, farther, closerFare, fartherFare });
  }
  return outliers;
}
