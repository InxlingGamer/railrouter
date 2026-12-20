import type { CsvRow } from "./gtfs-zip.ts";

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;

/** YYYYMMDD → weekday index (0 = Sunday), computed in UTC so it is timezone-independent. */
export function weekdayOf(yyyymmdd: string): number {
  const y = Number(yyyymmdd.slice(0, 4));
  const m = Number(yyyymmdd.slice(4, 6));
  const d = Number(yyyymmdd.slice(6, 8));
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Service ids active on a date per GTFS rules: calendar.txt weekday flag within
 * [start_date, end_date], then calendar_dates.txt exceptions (1 = added, 2 = removed).
 */
export function activeServices(date: string, calendar: CsvRow[], calendarDates: CsvRow[]): Set<string> {
  const active = new Set<string>();
  const dayCol = WEEKDAYS[weekdayOf(date)]!;
  for (const c of calendar) {
    if (c.start_date! <= date && date <= c.end_date! && c[dayCol] === "1") active.add(c.service_id!);
  }
  for (const cd of calendarDates) {
    if (cd.date !== date) continue;
    if (cd.exception_type === "1") active.add(cd.service_id!);
    else if (cd.exception_type === "2") active.delete(cd.service_id!);
  }
  return active;
}

/** Earliest and latest date on which any service runs (from both calendar files). */
export function serviceDateRange(calendar: CsvRow[], calendarDates: CsvRow[]): { first?: string; last?: string } {
  let first: string | undefined;
  let last: string | undefined;
  const take = (d: string | undefined) => {
    if (!d) return;
    if (!first || d < first) first = d;
    if (!last || d > last) last = d;
  };
  for (const c of calendar) {
    take(c.start_date);
    take(c.end_date);
  }
  for (const cd of calendarDates) if (cd.exception_type === "1") take(cd.date);
  const out: { first?: string; last?: string } = {};
  if (first) out.first = first;
  if (last) out.last = last;
  return out;
}
