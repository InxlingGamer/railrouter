/**
 * PATH's timetable from its own schedule pages (ADR-014).
 *
 * A fallback for dates PATH's official GTFS doesn't cover (it was written when the copy we read
 * ended 2026-11-14 and the Nov 16 schedule was on the website). The website's weekday and weekend
 * pages carry the full timetable, train by train and station by station, as tables inside the page
 * model (`<page>.model.json`). This module turns those tables into a GTFS feed (`path-web`).
 *
 * Nothing is invented: every time is a cell from PATH's tables. Stations, lines, directions and
 * any map shapes come from the official GTFS (the build's curated shapes cover a file with none): each table must stop at exactly the same stations, in
 * the same order, as trips of one line in that file, or the conversion fails. The tables are
 * PATH's regular schedule, which the build labels "regular schedule only".
 *
 * Holidays run special timetables. PATH posts them as separate pages with one list of tables per
 * date ("Friday, January 1, 2027"). A date whose list is complete and readable gets its own
 * one-day service from those tables. A holiday without one is left out (riders see "timetable
 * unavailable" rather than regular times).
 */
import { addDays } from "@railrouter/core";
import type { CsvRow } from "./gtfs-zip.ts";
import { weekdayOf } from "./service-calendar.ts";
import { toCsv } from "./zip-write.ts";

export const PATH_SCHEDULE_PAGES = {
  weekday: "https://www.panynj.gov/content/path/en/schedules-maps/weekday-schedules.model.json",
  weekend: "https://www.panynj.gov/content/path/en/schedules-maps/weekend-schedules.model.json",
} as const;
export const PATH_SCHEDULE_PAGE_URL = "https://www.panynj.gov/path/en/schedules-maps.html";
/** The section's page model embeds every page under it, holiday pages included. */
export const PATH_SCHEDULES_INDEX = "https://www.panynj.gov/content/path/en/schedules-maps.model.json";
const HOLIDAY_PAGES = "/path/en/schedules-maps/holidays/";

export type PathDayType = "weekday" | "saturday" | "sunday";
export const PATH_DAY_TYPES: readonly PathDayType[] = ["weekday", "saturday", "sunday"];

export interface PathTable {
  day: PathDayType;
  label: string;
  /** Station names as the official GTFS spells them (stops.txt stop_name). */
  stations: string[];
  /** One row per train: seconds after the service day's midnight per station, null where it doesn't stop. */
  rows: (number | null)[][];
}

export interface PathPage {
  /** The page's last-modified timestamp (ISO), if given. */
  modified?: string;
  /** "Effective November 16, 2026" on the page, as YYYYMMDD. */
  effective?: string;
}

/** PATH's own timetable for one date, from a holiday page. */
export interface PathSpecialDate {
  date: string;
  /** Page name under `schedules-maps/holidays/`. */
  page: string;
  /** The page's last-modified timestamp (ISO), if given. */
  modified?: string;
  tables: PathTable[];
}

export interface PathSchedule {
  weekday: PathPage;
  weekend: PathPage;
  tables: PathTable[];
  specials?: PathSpecialDate[];
}

/** Website column names → official stop_name. Unknown names fail the conversion. */
const STATIONS: Record<string, string> = {
  newark: "Newark",
  harrison: "Harrison",
  jsq: "Journal Square",
  "journal square": "Journal Square",
  "grove st": "Grove Street",
  "grove street": "Grove Street",
  exchange: "Exchange Place",
  "exchange place": "Exchange Place",
  "exchange pl": "Exchange Place",
  wtc: "World Trade Center",
  "world trade center": "World Trade Center",
  newport: "Newport",
  hoboken: "Hoboken",
  "chris st": "Christopher Street",
  "christopher st": "Christopher Street",
  "christopher street": "Christopher Street",
  "9 st": "9th Street",
  "9th st": "9th Street",
  "9th street": "9th Street",
  "14 st": "14th Street",
  "14th st": "14th Street",
  "14th street": "14th Street",
  "23 st": "23rd Street",
  "23rd st": "23rd Street",
  "23rd street": "23rd Street",
  "33 st": "33rd Street",
  "33rd st": "33rd Street",
  "33rd street": "33rd Street",
};

const DAY = 86_400;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—" };
function decodeHtml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const plain = (htmlText: string) => decodeHtml(htmlText.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

export function stationName(header: string): string {
  const key = header.replace(/\bdeparture\b/i, "").replace(/^\s*arrival\s+at\b/i, "").replace(/\./g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const name = STATIONS[key];
  if (!name) throw new Error(`PATH schedule: unknown station column "${header}"`);
  return name;
}

/** "12:26 AM" → seconds after midnight; null for "---" (the train doesn't stop there). */
export function parseCell(cell: string): number | null {
  const s = cell.trim();
  if (/^[-–—]+$/.test(s) || s === "") return null;
  const m = /^(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?$/i.exec(s);
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12 || Number(m[2]) > 59) throw new Error(`PATH schedule: unreadable time "${cell}"`);
  return ((Number(m[1]) % 12) + (m[3]!.toLowerCase() === "p" ? 12 : 0)) * 3600 + Number(m[2]) * 60;
}

/**
 * A train's times in order, with 24 h added after it passes midnight (11:58 PM → 12:03 AM). Any
 * other backwards step means the table was misread, so the whole conversion fails.
 */
export function unwrapRow(cells: (number | null)[], where: string): (number | null)[] {
  let offset = 0;
  let prev = -Infinity;
  return cells.map((t) => {
    if (t === null) return null;
    let v = t + offset;
    if (v < prev) {
      if (prev - v <= DAY / 2) throw new Error(`${where}: times go backwards`);
      offset += DAY;
      v += DAY;
    }
    prev = v;
    return v;
  });
}

function effectiveDate(text: string): string | undefined {
  const m = /effective\s+([a-z]+)\s+(\d{1,2}),?\s+(\d{4})/i.exec(text);
  const month = m ? MONTHS.indexOf(m[1]!.toLowerCase()) : -1;
  if (!m || month < 0) return undefined;
  return `${m[3]}${String(month + 1).padStart(2, "0")}${m[2]!.padStart(2, "0")}`;
}

interface ModelNode {
  ":type"?: string;
  ":items"?: Record<string, ModelNode>;
  ":itemsOrder"?: string[];
  title?: string;
  text?: string;
  accordionLabel?: string;
  date?: string;
  ":path"?: string;
  ":children"?: Record<string, ModelNode>;
}

const children = (n: ModelNode | undefined): ModelNode[] => {
  const items = n?.[":items"];
  if (!items) return [];
  return (n[":itemsOrder"] ?? Object.keys(items)).map((k) => items[k]).filter((c): c is ModelNode => !!c);
};
function allText(n: ModelNode): string {
  return [n.text ?? "", ...children(n).map(allText)].join(" ");
}

function parseAccordion(day: PathDayType, acc: ModelNode): PathTable {
  const label = plain(acc.accordionLabel ?? "");
  const where = `PATH ${day} "${label}"`;
  const html = allText(acc);
  if ((html.match(/<table\b/gi) ?? []).length !== 1) throw new Error(`${where}: expected one table`);
  const rows = [...html.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)].map((r) => [...r[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => plain(c[1]!)));
  const body = rows.filter((r) => r.length > 0 && !r.every((c) => c === ""));
  const header = body.shift();
  if (!header || header.length < 2) throw new Error(`${where}: no header row`);
  const stations = header.map(stationName);
  const out: (number | null)[][] = [];
  for (const [i, r] of body.entries()) {
    if (r.length !== stations.length) throw new Error(`${where} row ${i + 1}: ${r.length} cells for ${stations.length} stations`);
    const times = unwrapRow(r.map(parseCell), `${where} row ${i + 1}`);
    if (times.filter((t) => t !== null).length < 2) throw new Error(`${where} row ${i + 1}: fewer than two stops`);
    out.push(times);
  }
  if (!out.length) throw new Error(`${where}: no trains`);
  return { day, label, stations, rows: out };
}

const accordionLists = (page: ModelNode): ModelNode[] => {
  const found: ModelNode[] = [];
  const walk = (n: ModelNode) => {
    if (n[":type"]?.endsWith("/AccordionList")) found.push(n);
    else children(n).forEach(walk);
  };
  walk(page);
  return found;
};

/** Read both schedule pages' tables. Throws on anything unexpected: a wrong PATH timetable is worse than none. */
export function parsePathSchedule(weekdayPage: unknown, weekendPage: unknown): PathSchedule {
  const wd = weekdayPage as ModelNode, we = weekendPage as ModelNode;
  const tables: PathTable[] = [];
  const weekdayLists = accordionLists(wd);
  if (weekdayLists.length !== 1) throw new Error(`PATH weekday page: expected one schedule list, found ${weekdayLists.length}`);
  tables.push(...children(weekdayLists[0]).map((a) => parseAccordion("weekday", a)));
  for (const day of ["saturday", "sunday"] as const) {
    const lists = accordionLists(we).filter((l) => new RegExp(day, "i").test(l.title ?? ""));
    if (lists.length !== 1) throw new Error(`PATH weekend page: expected one ${day} schedule list, found ${lists.length}`);
    tables.push(...children(lists[0]).map((a) => parseAccordion(day, a)));
  }
  const info = (n: ModelNode): PathPage => {
    const effective = effectiveDate(plain(allText(n)));
    return { ...(n.date ? { modified: n.date } : {}), ...(effective ? { effective } : {}) };
  };
  return { weekday: info(wd), weekend: info(we), tables };
}

// ---- holiday pages ---------------------------------------------------------------------------

const ymd = (d: Date) => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
const WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const dayTypeOf = (date: string): PathDayType => { const w = weekdayOf(date); return w === 0 ? "sunday" : w === 6 ? "saturday" : "weekday"; };
const patternKey = (table: PathTable) => table.stations.join(" → ");

/**
 * "Friday, January 1, 2027" (a trailing colon is allowed) → 20270101. The year must be written and
 * the weekday must be that date's: a title is never completed or corrected.
 */
export function parseDatedTitle(title: string): string {
  const m = /^([a-z]+), ([a-z]+) (\d{1,2}), (\d{4}) ?:?$/i.exec(plain(title));
  const month = m ? MONTHS.indexOf(m[2]!.toLowerCase()) : -1;
  if (!m || month < 0) throw new Error(`"${title}" is not "<Weekday>, <Month> <D>, <YYYY>"`);
  const date = `${m[4]}${String(month + 1).padStart(2, "0")}${m[3]!.padStart(2, "0")}`;
  if (ymd(new Date(Date.UTC(Number(m[4]), month, Number(m[3])))) !== date || WEEKDAY_NAMES[weekdayOf(date)] !== m[1]!.toLowerCase()) throw new Error(`"${title}": the weekday and date don't match`);
  return date;
}

/**
 * The dated timetables of every holiday page in the schedules section's page model. A date is used
 * only when its list reads completely and has the same lines and directions as the regular weekday
 * tables, each once, with at least `floor` trains; a list covering only some lines is a partial
 * change and is never merged. Nothing here throws: what can't be used is described in `notes`.
 * `pages` counts the holiday pages found, 0 when the index wasn't one we can read.
 */
export function parsePathHolidayPages(index: unknown, regular: PathSchedule, floor: number = PATH_WEB_FLOORS.saturday): { specials: PathSpecialDate[]; notes: string[]; pages: number } {
  const notes: string[] = [];
  const skip = (what: string, err: unknown) => notes.push(`holiday ${what} not used: ${(err as Error).message}`);
  const pages: [string, ModelNode][] = [];
  const walk = (n: ModelNode | undefined) => {
    for (const [key, child] of Object.entries(n?.[":children"] ?? {})) {
      const path = child?.[":path"] ?? key;
      if (child && path.startsWith(HOLIDAY_PAGES)) pages.push([path.slice(HOLIDAY_PAGES.length), child]);
      walk(child);
    }
  };
  walk(index as ModelNode | undefined);
  if (!pages.length) skip("pages", new Error(`none found under ${HOLIDAY_PAGES}`));

  const byDate = new Map<string, { page: string; modified: string | undefined; list: ModelNode }[]>();
  for (const [page, node] of pages) {
    try {
      const lists = accordionLists(node);
      if (!lists.length) throw new Error("no schedule list");
      for (const list of lists) {
        try {
          const date = parseDatedTitle(list.title ?? "");
          let entries = byDate.get(date);
          if (!entries) byDate.set(date, (entries = []));
          entries.push({ page, modified: node.date, list });
        } catch (err) {
          skip(`${page} list`, err);
        }
      }
    } catch (err) {
      skip(page, err);
    }
  }

  const wanted = new Set(regular.tables.filter((t) => t.day === "weekday").map(patternKey));
  const specials: PathSpecialDate[] = [];
  for (const [date, entries] of [...byDate].sort(([a], [b]) => a.localeCompare(b))) {
    const where = `${date} (${entries.map((e) => e.page).join(", ")})`;
    try {
      const versions = entries.map((e) => children(e.list).map((a) => parseAccordion(dayTypeOf(date), a)));
      if (new Set(versions.map((v) => JSON.stringify(v.map((t) => JSON.stringify([t.stations, t.rows])).sort()))).size > 1) throw new Error("two lists for this date differ");
      const tables = versions[0]!;
      const got = new Set(tables.map(patternKey));
      if (got.size !== tables.length) throw new Error("a line and direction is listed twice");
      if (got.size !== wanted.size || [...got].some((k) => !wanted.has(k))) throw new Error(`its ${tables.length} tables are not the regular ${wanted.size} lines and directions (partial or changed list)`);
      const trains = tables.reduce((n, t) => n + t.rows.length, 0);
      if (trains < floor) throw new Error(`${trains} trains, below the floor of ${floor}`);
      const { page, modified } = entries[0]!;
      specials.push({ date, page, ...(modified ? { modified } : {}), tables });
    } catch (err) {
      skip(where, err);
    }
  }
  return { specials, notes, pages: pages.length };
}

/**
 * True when the current copy must stand in for a new one: no holiday page could be read at all
 * (`pages` is 0), and the copy (its meta) has a dated timetable from yesterday on that a new one
 * would drop. A date that was read and rejected is not covered by this: it is dropped.
 */
export function keepForHolidayTimetables(pages: number, meta: unknown, today: string): boolean {
  const specials = (meta as { specials?: unknown } | null | undefined)?.specials;
  return pages === 0 && Array.isArray(specials) && specials.some((s: { date?: unknown } | null) => typeof s?.date === "string" && s.date >= addDays(today, -1));
}

const datedServiceId = (date: string) => `WEB-${date}`;
/** True for a service built from PATH's timetable for that exact date, not from its regular schedule. */
export const isDatedPathService = (serviceId: string): boolean => /^WEB-\d{8}$/.test(serviceId);

// ---- holidays --------------------------------------------------------------------------------

/** nth (1-based; -1 = last) weekday (0 = Sunday) of a month. */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
    return ymd(new Date(Date.UTC(year, month, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7)));
  }
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  return ymd(new Date(Date.UTC(year, month, lastDay.getUTCDate() - ((lastDay.getUTCDay() - weekday + 7) % 7))));
}
/** A fixed-date holiday plus the weekday it is observed on when it falls on a weekend. */
function withObserved(date: string): string[] {
  const w = weekdayOf(date);
  return w === 6 ? [date, addDays(date, -1)] : w === 0 ? [date, addDays(date, 1)] : [date];
}

/**
 * Dates PATH has run special timetables on (its own GTFS named them: "Major Holiday Schedule",
 * New Year's Eve/Day, MLK Jr Day, Presidents Day, July 4th, Labor Day, Day After Thanksgiving),
 * plus Memorial Day (a separate page on panynj.gov) and observed weekdays. Its regular tables
 * don't apply on these days, so this feed has no PATH service then unless a holiday page has a
 * complete timetable for the date.
 */
export function pathHolidays(year: number): string[] {
  const dates = [
    ...withObserved(`${year}0101`),
    nthWeekday(year, 0, 1, 3), // Martin Luther King Jr. Day
    nthWeekday(year, 1, 1, 3), // Presidents Day
    nthWeekday(year, 4, 1, -1), // Memorial Day
    ...withObserved(`${year}0704`),
    nthWeekday(year, 8, 1, 1), // Labor Day
    nthWeekday(year, 10, 4, 4), // Thanksgiving
    addDays(nthWeekday(year, 10, 4, 4), 1), // day after Thanksgiving
    ...withObserved(`${year}1225`),
    `${year}1231`,
  ];
  return [...new Set(dates)].sort();
}

// ---- GTFS ------------------------------------------------------------------------------------

/** The official PATH GTFS's files this conversion borrows ids and geometry from. */
export interface OfficialPathGtfs {
  agency: CsvRow[];
  routes: CsvRow[];
  stops: CsvRow[];
  trips: CsvRow[];
  stopTimes: CsvRow[];
  shapes: CsvRow[];
}

export interface PathGtfsResult {
  files: Record<string, string>;
  tripsByDay: Record<PathDayType, number>;
  coverage: { first: string; last: string };
  /** Holidays left out: no PATH service in this feed. */
  holidays: string[];
  /** Dates served from a holiday page. */
  specials: { date: string; page: string; modified?: string; trains: number }[];
}

/** Minimum trains per day type, about half of the Nov 16 2026 schedule (954 / 519 / 519). */
export const PATH_WEB_FLOORS: Record<PathDayType, number> = { weekday: 450, saturday: 250, sunday: 250 };

const gtfsTime = (sec: number) => `${String(Math.floor(sec / 3600)).padStart(2, "0")}:${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
const columnsOf = (rows: CsvRow[]) => [...new Set(rows.flatMap((r) => Object.keys(r)))];
const copy = (rows: CsvRow[]) => toCsv(columnsOf(rows), rows);

interface Pattern { routeId: string; directionId: string; shapeId: string; headsign: string; stopIds: string[] }

/**
 * The official file's stop patterns by the station names they visit, most common first. Late-night
 * trains list skipped stations as non-stopping (pickup and drop-off 1); they still count here,
 * because the website marks those as "---" in the same column.
 */
function officialPatterns(official: OfficialPathGtfs): Map<string, Pattern[]> {
  const nameOf = new Map(official.stops.map((s) => [s.stop_id!, s.stop_name!]));
  const byTrip = new Map<string, CsvRow[]>();
  for (const st of official.stopTimes) {
    let list = byTrip.get(st.trip_id!);
    if (!list) byTrip.set(st.trip_id!, (list = []));
    list.push(st);
  }
  const counts = new Map<string, { pattern: Pattern; n: number }>();
  for (const trip of official.trips) {
    const sts = (byTrip.get(trip.trip_id!) ?? []).sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    if (sts.length < 2) continue;
    const pattern: Pattern = { routeId: trip.route_id!, directionId: trip.direction_id ?? "", shapeId: trip.shape_id ?? "", headsign: trip.trip_headsign ?? "", stopIds: sts.map((s) => s.stop_id!) };
    const sig = JSON.stringify(pattern);
    const c = counts.get(sig);
    if (c) c.n++;
    else counts.set(sig, { pattern, n: 1 });
  }
  const out = new Map<string, Pattern[]>();
  for (const { pattern } of [...counts.values()].sort((a, b) => b.n - a.n)) {
    const key = pattern.stopIds.map((id) => nameOf.get(id) ?? "?").join(" → ");
    let list = out.get(key);
    if (!list) out.set(key, (list = []));
    list.push(pattern);
  }
  return out;
}

/**
 * Build the GTFS files. Service runs from each page's effective date (the weekend page has none
 * today, so it takes the weekday page's) through `last`, minus PATH's holidays. Each date in
 * `schedule.specials` within that range runs its own tables instead.
 */
export function buildPathGtfs(schedule: PathSchedule, official: OfficialPathGtfs, last: string, floors: Record<PathDayType, number> = PATH_WEB_FLOORS): PathGtfsResult {
  const weekdayFrom = schedule.weekday.effective;
  if (!weekdayFrom) throw new Error('PATH weekday page: no "Effective <date>" found');
  const from: Record<PathDayType, string> = { weekday: weekdayFrom, saturday: schedule.weekend.effective ?? weekdayFrom, sunday: schedule.weekend.effective ?? weekdayFrom };
  const first = [...Object.values(from)].sort()[0]!;
  if (first > last) throw new Error(`PATH schedule takes effect ${first}, after ${last}`);

  const patterns = officialPatterns(official);
  const serviceId = (day: PathDayType) => `WEB-${day}`;
  const trips: CsvRow[] = [];
  const stopTimes: Record<string, string | number>[] = [];
  const tripsByDay: Record<PathDayType, number> = { weekday: 0, saturday: 0, sunday: 0 };
  const ids = new Set<string>();
  // Dated tables never widen the coverage: only the regular pages decide where it starts and ends.
  const specials = (schedule.specials ?? []).filter((s) => s.date >= first && s.date <= last);
  const services = [
    ...schedule.tables.map((table) => ({ table, service: serviceId(table.day), label: table.day as string })),
    ...specials.flatMap((s) => s.tables.map((table) => ({ table, service: datedServiceId(s.date), label: s.date }))),
  ];
  for (const { table, service, label } of services) {
    const key = patternKey(table);
    const pattern = patterns.get(key)?.[0];
    if (!pattern) throw new Error(`PATH ${table.day} "${table.label}": no line in the official PATH GTFS stops at ${key}`);
    for (const row of table.rows) {
      const start = row.find((t) => t !== null)!;
      const base = `web-${label}-${pattern.routeId}-${pattern.directionId}-${gtfsTime(start).slice(0, 5).replace(":", "")}`;
      let tripId = base;
      for (let n = 2; ids.has(tripId); n++) tripId = `${base}-${n}`;
      ids.add(tripId);
      trips.push({ route_id: pattern.routeId, service_id: service, trip_id: tripId, trip_headsign: pattern.headsign, direction_id: pattern.directionId, shape_id: pattern.shapeId });
      row.forEach((t, i) => {
        if (t === null) return;
        stopTimes.push({ trip_id: tripId, arrival_time: gtfsTime(t), departure_time: gtfsTime(t), stop_id: pattern.stopIds[i]!, stop_sequence: i + 1, pickup_type: 0, drop_off_type: 0 });
      });
      if (service === serviceId(table.day)) tripsByDay[table.day]++;
    }
  }
  for (const day of PATH_DAY_TYPES) {
    if (tripsByDay[day] < floors[day]) throw new Error(`PATH ${day}: ${tripsByDay[day]} trains, below the floor of ${floors[day]} (page partly unreadable?)`);
  }

  const flags: Record<PathDayType, number[]> = { weekday: [1, 1, 1, 1, 1, 0, 0], saturday: [0, 0, 0, 0, 0, 1, 0], sunday: [0, 0, 0, 0, 0, 0, 1] };
  const weekdayNames = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const calendar = PATH_DAY_TYPES.map((day) => ({ service_id: serviceId(day), ...Object.fromEntries(weekdayNames.map((n, i) => [n, flags[day][i]!])), start_date: from[day], end_date: last }));
  const holidays: string[] = [];
  for (let y = Number(first.slice(0, 4)); y <= Number(last.slice(0, 4)); y++) holidays.push(...pathHolidays(y).filter((d) => d >= first && d <= last));
  const dated = new Set(specials.map((s) => s.date));
  // The regular service stops on holidays and on every dated day; dated days then get their own.
  const calendarDates = [
    ...[...new Set([...holidays, ...dated])].sort().filter((d) => d >= from[dayTypeOf(d)]).map((d) => ({ service_id: serviceId(dayTypeOf(d)), date: d, exception_type: 2 })),
    ...specials.map((s) => ({ service_id: datedServiceId(s.date), date: s.date, exception_type: 1 })),
  ];

  const files: Record<string, string> = {
    "agency.txt": copy(official.agency),
    "routes.txt": copy(official.routes),
    "stops.txt": copy(official.stops),
    "trips.txt": toCsv(["route_id", "service_id", "trip_id", "trip_headsign", "direction_id", "shape_id"], trips),
    "stop_times.txt": toCsv(["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence", "pickup_type", "drop_off_type"], stopTimes),
    "calendar.txt": toCsv(["service_id", ...weekdayNames, "start_date", "end_date"], calendar),
    "calendar_dates.txt": toCsv(["service_id", "date", "exception_type"], calendarDates),
    "feed_info.txt": toCsv(["feed_publisher_name", "feed_publisher_url", "feed_lang", "feed_start_date", "feed_end_date", "feed_version"], [{
      feed_publisher_name: "Port Authority of NY & NJ (PATH schedule pages, converted by RailRouter)",
      feed_publisher_url: PATH_SCHEDULE_PAGE_URL,
      feed_lang: "en",
      feed_start_date: first,
      feed_end_date: last,
      feed_version: `web ${schedule.weekday.modified ?? ""} / ${schedule.weekend.modified ?? ""}`.trim(),
    }]),
  };
  if (official.shapes.length) files["shapes.txt"] = copy(official.shapes);
  return {
    files, tripsByDay, coverage: { first, last }, holidays: holidays.filter((d) => !dated.has(d)),
    specials: specials.map(({ date, page, modified, tables }) => ({ date, page, ...(modified ? { modified } : {}), trains: tables.reduce((n, t) => n + t.rows.length, 0) })),
  };
}
