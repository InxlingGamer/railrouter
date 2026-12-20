import assert from 'node:assert/strict';
export const endpointName = value => String(value ?? '').toUpperCase().replace(/\[RR\]/g, '')
  .replace(/\b(STATION|RAILROAD|RAIL|TRANSIT CENTER|STREET|ST)\b/g, '').replace(/[^A-Z0-9]/g, '');
export function endpointResolver(stations, mappings) {
  const codes = new Map();
  const add = (label, code) => {
    const key = endpointName(label); if (!key) return;
    const old = codes.get(key); assert.ok(old === undefined || old === code, `Ambiguous endpoint name: ${label}`);
    codes.set(key, code);
  };
  for (const m of mappings) {
    const station = stations.find(s => s.id === m.id); assert.ok(station);
    for (const label of [station.name, station.publicName, m.title, ...(m.aliases ?? [])]) add(label, m.stationCode);
  }
  // Explicit names visible in NJT's public PDF/API descriptions. These are not
  // fuzzy matches; airport code 101 means its rail station, not an EWR terminal.
  for (const [label, code] of [['NEWARK AIRPORT', '101'], ['PENN STATION NY', '0'],
    ['PHILADELPHIA', '182'], ['SECAUCUS', '10'], ['NEWARK BROAD STREET', '508']]) {
    if (mappings.some(m => m.stationCode === code)) add(label, code);
  }
  return label => codes.get(endpointName(label)) ?? null;
}
export function matchesRequestedEndpoints(quote, fromCode, toCode, resolve) {
  return Array.isArray(quote.route) && quote.route.length > 0 &&
    resolve(quote.route[0].from) === fromCode && resolve(quote.route.at(-1).to) === toCode;
}
