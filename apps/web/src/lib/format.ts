import { TRANSIT_TZ } from "@railrouter/core";

const clockFmt = new Intl.DateTimeFormat("en-US", { timeZone: TRANSIT_TZ, hour: "numeric", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: TRANSIT_TZ, weekday: "short", month: "short", day: "numeric" });

/**
 * Departures are shown rounded *down* and arrivals rounded *up* to the minute, so displayed
 * times are never more optimistic than the timetable (PATH publishes seconds).
 */
export const depClock = (ms: number) => clockFmt.format(Math.floor(ms / 60000) * 60000);
export const arrClock = (ms: number) => clockFmt.format(Math.ceil(ms / 60000) * 60000);
export const dayLabel = (ms: number) => dayFmt.format(ms);

export function duration(sec: number): string {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

/** "Near me" distance in miles, from a straight-line distance in km. */
export function milesAway(km: number): string {
  const mi = km / 1.609344;
  return mi < 0.1 ? "under 0.1 mi away" : `${mi.toFixed(1)} mi away`;
}

export function countdown(targetMs: number, nowMs: number): string {
  const diff = Math.floor((targetMs - nowMs) / 60000);
  if (diff < -1) return "departed";
  if (diff <= 0) return "now";
  if (diff < 60) return `in ${diff} min`;
  return `in ${duration(diff * 60)}`;
}

/**
 * Text color on a GTFS route color: white, like agency signage, wherever it reaches WCAG AA's 4.5:1
 * for small text; otherwise whichever of white and near-black contrasts more. Every current route
 * color reaches 4.5:1 one way or the other.
 */
export function contrastText(hex: string): string {
  const luminance = (color: string) => {
    const n = parseInt(color.replace(/^#/, ""), 16);
    const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
  };
  const bg = luminance(hex);
  const dark = luminance("0d1117");
  const darkRatio = (Math.max(bg, dark) + 0.05) / (Math.min(bg, dark) + 0.05);
  const whiteRatio = 1.05 / (bg + 0.05);
  return whiteRatio >= 4.5 || whiteRatio >= darkRatio ? "#ffffff" : "#0d1117";
}

/** "YYYY-MM-DD" and "HH:MM" in New York for <input type=date|time>. */
export function localInputs(ms: number): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TRANSIT_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(ms)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
