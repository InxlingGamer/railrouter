/** Parse a GTFS "H:MM:SS" / "HH:MM:SS" time (may exceed 24:00:00) into seconds after service-day "midnight". */
export function parseGtfsTime(value: string): number {
  const parts = value.trim().split(":");
  if (parts.length !== 3) throw new Error(`Bad GTFS time "${value}"`);
  const [h, m, s] = parts.map(Number) as [number, number, number];
  if (![h, m, s].every(Number.isInteger) || m > 59 || s > 59 || h < 0) throw new Error(`Bad GTFS time "${value}"`);
  return h * 3600 + m * 60 + s;
}
