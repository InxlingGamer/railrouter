import { addDays, localDateOf, TRANSIT_TZ } from "@railrouter/core";

const weekdayFmt = new Intl.DateTimeFormat("en-US", { timeZone: TRANSIT_TZ, weekday: "short", month: "short", day: "numeric" });
const zoneFmt = new Intl.DateTimeFormat("en-US", { timeZone: TRANSIT_TZ, timeZoneName: "short" });

/** Whole calendar days (New York) from `baseMs`'s date to `ms`'s date. */
export function daysAfter(ms: number, baseMs: number): number {
  const a = localDateOf(baseMs);
  const b = localDateOf(ms);
  let n = 0;
  for (let d = a; d < b && n < 7; d = addDays(d, 1)) n++;
  return n;
}

/** "Tomorrow" or "Tue, Oct 13" when `ms` is on a later New York date than `nowMs`; "" otherwise. */
export function laterDayLabel(ms: number, nowMs: number): string {
  const n = daysAfter(ms, nowMs);
  return n === 0 ? "" : n === 1 ? "Tomorrow" : weekdayFmt.format(ms);
}

/** EDT/EST — only on the two nights a year the clocks change, when a bare clock is ambiguous. */
export function zoneIfChanging(ms: number): string {
  const date = localDateOf(ms);
  const at = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)), 12);
  const offset = (t: number) => zoneFmt.formatToParts(t).find((p) => p.type === "timeZoneName")?.value ?? "";
  // The change happens at 2 AM, so the date whose noon offset differs from the previous noon is the night itself.
  const changes = offset(at(addDays(date, -1))) !== offset(at(date));
  return changes ? offset(ms) : "";
}
