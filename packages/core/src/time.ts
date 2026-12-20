/** All RailRouter clock math happens in the agencies' timezone, regardless of the device's. */
export const TRANSIT_TZ = "America/New_York";

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TRANSIT_TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function localParts(epochMs: number): LocalParts {
  const out: Record<string, number> = {};
  for (const p of partsFormatter.formatToParts(new Date(epochMs))) if (p.type !== "literal") out[p.type] = Number(p.value);
  return { year: out.year!, month: out.month!, day: out.day!, hour: out.hour!, minute: out.minute!, second: out.second! };
}

/** Offset of New York local time from UTC at an instant, in ms (e.g. -4h during EDT). */
export function tzOffsetMs(epochMs: number): number {
  const p = localParts(epochMs);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

export function parseServiceDate(date: string): { year: number; month: number; day: number } {
  if (!/^\d{8}$/.test(date)) throw new Error(`Bad service date "${date}"`);
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(4, 6)), day: Number(date.slice(6, 8)) };
}

export function formatServiceDate(year: number, month: number, day: number): string {
  return `${year}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}`;
}

/** Shift a YYYYMMDD date by whole days (calendar arithmetic, timezone-independent). */
export function addDays(date: string, days: number): string {
  const { year, month, day } = parseServiceDate(date);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return formatServiceDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Epoch ms of the GTFS service-day origin: "noon minus 12 hours" local time on `date`.
 * On DST-change days this differs from local midnight by ±1 h, which is exactly what GTFS
 * stop_times expect (so 01:30 on 2026-11-01 means 12 h − 10.5 h before local noon).
 */
export function serviceDayOriginMs(date: string): number {
  const { year, month, day } = parseServiceDate(date);
  const noonAsUtc = Date.UTC(year, month - 1, day, 12);
  // DST never switches at noon, so the offset at the guessed instant is the offset at local noon.
  const offset = tzOffsetMs(noonAsUtc - 5 * 3600_000);
  return noonAsUtc - offset - 12 * 3600_000;
}

/** Local service date (YYYYMMDD) whose calendar day contains the instant. */
export function localDateOf(epochMs: number): string {
  const p = localParts(epochMs);
  return formatServiceDate(p.year, p.month, p.day);
}

/** Convert an instant to seconds relative to a service day's origin. */
export function toServiceSeconds(date: string, epochMs: number): number {
  return Math.floor((epochMs - serviceDayOriginMs(date)) / 1000);
}

export function fromServiceSeconds(date: string, seconds: number): number {
  return serviceDayOriginMs(date) + seconds * 1000;
}

/** "7:05 PM"-style local clock time for an instant. */
export function formatClock(epochMs: number, opts: { hour12?: boolean } = {}): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: TRANSIT_TZ, hour: "numeric", minute: "2-digit", hour12: opts.hour12 ?? true }).format(epochMs);
}

/**
 * New York wall-clock time → epoch ms. On the DST-end night the repeated 1:xx hour resolves to
 * its first (EDT) occurrence (ADR-003); in the spring-forward gap the time is moved forward.
 */
export function wallClockToMs(date: string, hour: number, minute: number): number {
  const { year, month, day } = parseServiceDate(date);
  const naive = Date.UTC(year, month - 1, day, hour, minute);
  const candidates = [-4, -5]
    .map((h) => naive - h * 3600_000)
    .filter((ms) => {
      const p = localParts(ms);
      return p.year === year && p.month === month && p.day === day && p.hour === hour && p.minute === minute;
    })
    .sort((a, b) => a - b);
  if (candidates.length) return candidates[0]!;
  // Nonexistent local time (spring forward): use the instant one hour later on the wall clock.
  // e.g. 2:30 (nonexistent) → 7:30Z = 3:30 EDT: interpret with the pre-change EST offset.
  return naive + 5 * 3600_000;
}
