import { wallClockToMs } from "@railrouter/core";
import { dayLabel, localInputs } from "./format.ts";

export type TimeMode = "now" | "depart" | "arrive";
export type TimeOccurrence = "first" | "second";

/** Validate controls before converting the New York wall clock (ADR-003). */
export function searchTimeMs(date: string, time: string, occurrence: TimeOccurrence = "first"): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return undefined;
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  if (!year || !month || !day || month > 12 || hour! > 23 || minute! > 59) return undefined;
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return undefined;
  try {
    const first = wallClockToMs(date.replaceAll("-", ""), hour!, minute!);
    if (!Number.isFinite(first)) return undefined;
    // Core selects the first occurrence. Add an hour only if the wall clock repeats.
    return occurrence === "second" && repeatsAt(first, date, time) ? first + 3600_000 : first;
  } catch {
    return undefined;
  }
}

function repeatsAt(first: number, date: string, time: string): boolean {
  const second = localInputs(first + 3600_000);
  return second.date === date && second.time === time;
}

export function isAmbiguousTime(date: string, time: string): boolean {
  const first = searchTimeMs(date, time);
  return first !== undefined && repeatsAt(first, date, time);
}

export function timetableBounds(dates: readonly string[]): { min: string; max: string } | undefined {
  if (!dates.length) return undefined;
  const inputDate = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  return { min: inputDate(dates[0]!), max: inputDate(dates[dates.length - 1]!) };
}

/** Dates are sorted YYYYMMDD values from the worker's manifest. */
export function outsideTimetableRange(date: string, dates: readonly string[]): boolean {
  const bounds = timetableBounds(dates);
  return !!bounds && (date < bounds.min || date > bounds.max);
}

export function timetableRangeHint(date: string, dates: readonly string[]): string {
  const bounds = timetableBounds(dates);
  if (!bounds) return "No timetables are loaded yet.";
  const label = (d: string) => dayLabel(searchTimeMs(d, "12:00")!);
  return date < bounds.min
    ? `Timetables are loaded from ${label(bounds.min)} through ${label(bounds.max)}.`
    : `Timetables are loaded through ${label(bounds.max)}.`;
}

/** Missing adjacent bundles are a build limit, not evidence of unpublished agency schedules. */
export function timetableUnavailableMessage(date: string, dates: readonly string[], missing: readonly { date: string }[], regular: readonly string[]): string {
  const loaded = new Set(dates);
  if (!loaded.has(date.replaceAll("-", ""))) {
    return `Timetables for that date aren't loaded yet — ${timetableRangeHint(date, dates).replace("Timetables are loaded", "RailRouter covers")}`;
  }
  if (missing.length > 0 && missing.every((m) => !loaded.has(m.date))) {
    return `Timetables for some dates around this trip aren't loaded yet. ${timetableRangeHint("", dates)}`;
  }
  if (missing.some((m) => loaded.has(m.date))) return "One or more agencies haven't published schedules for this date yet. Try a date closer to today.";
  if (regular.length) return "Only regular schedules are loaded for some services on this date. Try another date or time.";
  return "Timetable data is unavailable for this date. Try another loaded date.";
}
