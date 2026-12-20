export interface Station { id: string; name: string; lat: number; lon: number; code?: string }
export interface StationMapping {
  id: string; name: string; code: string | null;
  publicStopId: string | null; publicCode: string | null; publicName: string | null;
  distanceMetres: number | null; method: string; reason: string | null;
}

export function normalizeName(name: string): string {
  const normalized = name.toUpperCase().replace(/\bSTATION\b/g, '').replace(/[^A-Z0-9]/g, '');
  // Confirmed against public stops.txt: these names are 68 metres apart.
  return normalized === 'WAYNEROUTE23TRANSITCENTERRR' ? 'ROUTE23' : normalized;
}

export function distanceMetres(a: Station, b: Station): number {
  const rad = Math.PI / 180;
  const lat = (b.lat - a.lat) * rad, lon = (b.lon - a.lon) * rad;
  const h = Math.sin(lat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(lon / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** IDs belong to different feeds: do not match on their numeric suffix. */
export function mapStation(station: Station, publicStations: readonly Station[]): StationMapping {
  const base = { id: station.id, name: station.name, code: station.code ?? null };
  const nearby = publicStations.filter(s => distanceMetres(station, s) <= 500);
  const named = nearby.filter(s => normalizeName(s.name) === normalizeName(station.name));
  const exact = nearby.filter(s => distanceMetres(station, s) <= 25);
  const candidates = named.length ? named : exact;
  const selected = candidates.length === 1 ? candidates[0] : undefined;
  if (!selected) return { ...base, publicStopId: null, publicCode: null, publicName: null, distanceMetres: null,
    method: 'unmatched', reason: candidates.length > 1 ? 'Ambiguous public rail stops' : 'No unique name/coordinate match' };
  return { ...base, publicStopId: selected.id, publicCode: selected.code ?? null, publicName: selected.name,
    distanceMetres: Math.round(distanceMetres(station, selected)),
    method: named.length ? 'name-and-coordinates' : 'unique-coordinates-within-25m', reason: null };
}
