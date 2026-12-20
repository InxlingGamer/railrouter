import type { PdfRectangle, PdfTextItem } from './pdf-text.ts';
import { textLines } from './pdf-text.ts';
import type { StationMapping } from './mapping.ts';
import { normalizeName } from './mapping.ts';

export interface ChartRow {
  origin: string; station: string; cents: number | null; section: 'main' | 'exception' | 'acrl';
  zone: number | null; y: number; reason: string | null;
}
export interface ParsedChart { titleText: string; dateText: string | null; symmetric: boolean; continuationText: string | null; rows: ChartRow[] }

/** Monetary text is read as integer cents, never rounded or estimated from another price. */
export function parseCents(text: string): number {
  if (!/^\d+\.\d{2}$/.test(text)) throw new Error(`Invalid printed price: ${text}`);
  const [dollars, cents] = text.split('.');
  return Number(dollars) * 100 + Number(cents);
}

/** ACRL is an explicit triangular pair list: Adult One Way is the first numeric column. */
export function parseAcrlText(lines: readonly string[]): ParsedChart {
  let origin: string | undefined;
  let waitingForOrigin = false, adultHeader = false, oneWayHeader = false;
  const rows: ChartRow[] = [];
  for (const [y, raw] of lines.entries()) {
    const fields = raw.split('\t').map(s => s.trim()).filter(Boolean);
    if (/^Fares To\s*\/\s*From$/i.test(fields[0] ?? '')) {
      waitingForOrigin = true; adultHeader = false; oneWayHeader = false; continue;
    }
    if (waitingForOrigin) {
      origin = fields[0]; waitingForOrigin = false;
      adultHeader = fields[1] === 'Adult'; continue;
    }
    if (fields[0] === 'and') { oneWayHeader = fields[1] === 'One Way'; continue; }
    if (fields.length === 7 && /^\d+\.\d{2}$/.test(fields[1] ?? '')) {
      if (!origin || !adultHeader || !oneWayHeader || !fields[0] || !fields[1]) throw new Error('ACRL Adult One Way header not verified');
      // Validate all columns so malformed rows cannot silently shift the adult fare.
      fields.slice(1).forEach(parseCents);
      rows.push({ origin, station: fields[0], cents: parseCents(fields[1]), section: 'acrl', zone: null, y, reason: null });
    } else if (fields.some(s => /^\d+\.\d{2}$/.test(s))) throw new Error(`Malformed ACRL row: ${raw}`);
  }
  if (!rows.length) throw new Error('No ACRL fares');
  return { titleText: 'ATLANTIC CITY RAIL LINE', dateText: null,
    symmetric: lines.some(s => /Fares To\s*\/\s*From/i.test(s)), continuationText: null, rows };
}

const LAYOUT = {
  'Hoboken Station': { origin: 'Hoboken', stationMinX: 505, columnWidth: 75.52 },
  'Newark Penn Station': { origin: 'Newark Penn Station', stationMinX: 625, columnWidth: 105.92 },
  'New York Penn Station': { origin: 'New York Penn Station', stationMinX: 408, columnWidth: 60.48 },
} as const;
type HubTitle = keyof typeof LAYOUT;
const METRO_NORTH = new Set(['PORTJERVIS', 'OTISVILLE', 'MIDDLETOWNNY', 'CAMPBELLHALL', 'SALISBURYMILLS', 'HARRIMAN', 'TUXEDO', 'SLOATSBURG', 'SPRINGVALLEY', 'NANUET', 'PEARLRIVER']);

/** Preserve the PDF's physical row bands: zone labels are vertically centred in merged cells. */
export function parseHubLayout(title: HubTitle, items: readonly PdfTextItem[], rectangles: readonly PdfRectangle[]): ParsedChart {
  const layout = LAYOUT[title];
  const ordered = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const titleText = ordered.find(i => /FARES TO\s*\/\s*FROM/.test(i.text))?.text.trim();
  const exceptionY = ordered.find(i => i.text.includes('EXCEPTIONS TO ABOVE'))?.y;
  const zoneHeader = ordered.find(i => /^ZONE(?:\t|$)/.test(i.text));
  if (!titleText || exceptionY === undefined || !zoneHeader || !ordered.some(i => /ADULT/.test(i.text))) throw new Error('Missing hub table headers');
  const owHeader = ordered.find(i => i.y === zoneHeader.y && /^(?:ZONE\t)?OW(?:\t|$)/.test(i.text));
  if (!owHeader) throw new Error('Missing Adult OW header');
  const centreX = zoneHeader.x + 5;
  const dividers = rectangles.filter(r => r.x < centreX && r.right > centreX && r.bottom - r.y > 0 && r.bottom - r.y < 2)
    .map(r => (r.y + r.bottom) / 2).sort((a, b) => a - b);
  const zones = ordered.filter(i => i.x < zoneHeader.x + 16 && i.y > zoneHeader.y && i.y < exceptionY && /^\d{1,2}(?:\t|$)/.test(i.text))
    .map(i => {
      const fields = i.text.split('\t');
      const amount = fields[1] ?? ordered.find(p => Math.abs(p.y - i.y) < 0.2 && p.x > i.x && /^\d+\.\d{2}/.test(p.text))?.text.split('\t')[0];
      if (!amount) throw new Error('Missing adult fare');
      const top = dividers.filter(y => y < i.y).at(-1), bottom = dividers.find(y => y > i.y);
      if (top === undefined || bottom === undefined || bottom > exceptionY) throw new Error('Missing zone row boundaries');
      return { zone: Number(fields[0]), cents: parseCents(amount), top, bottom };
    });
  if (!zones.length) throw new Error('No zones parsed');
  const cells = ordered.filter(i => i.x >= layout.stationMinX && i.y > zoneHeader.y && i.y <= exceptionY)
    .flatMap(i => i.text.split('\t').map((text, index) => ({ ...i, x: i.x + index * layout.columnWidth, text: text.trim() })))
    .filter(i => i.text && !/SEE |METRO-NORTH|NEW YORK STATIONS|^\(FAIRLAWN\)$|^\(RIDGEWOOD AVE\.\)$/.test(i.text));
  const used = new Set<number>();
  const rows: ChartRow[] = [];
  for (const [index, cell] of cells.entries()) {
    if (used.has(index)) continue;
    let station = cell.text;
    const follower = (pattern: RegExp) => cells.findIndex((c, j) => j !== index && !used.has(j) && c.y > cell.y && c.y - cell.y < 15 && Math.abs(c.x - cell.x) < 35 && pattern.test(c.text));
    let child = -1;
    if (station === 'PRINCETON') { child = follower(/^JUNCTION$/); if (child >= 0) station = 'Princeton Junction'; }
    else if (station === 'PENN STATION') { child = follower(/^NEWARK$/); if (child >= 0) station = 'Newark Penn Station'; }
    else if (station === 'NEWARK') { child = follower(/^BROAD STREET$/); if (child >= 0) station = 'Newark Broad St'; }
    else if (station === 'GLEN ROCK') {
      child = follower(/^\(BORO HALL\)$|^\(MAIN LINE\)$/);
      if (child >= 0) station += ' ' + (cells[child]?.text ?? '');
      else if (title === 'New York Penn Station') station = 'Glen Rock (Main Line)';
    } else if (/^SECAUCUS(?: JCT)?$/.test(station)) {
      child = follower(/^\(?LOWER LEVEL\)?$|^\(?UPPER LEVEL\)?$/i);
      if (child >= 0) station = 'Secaucus ' + (cells[child]?.text ?? '').replace(/[()]/g, '');
    }
    if (child >= 0) used.add(child);
    if (/^\(BORO HALL\)$|^\(MAIN LINE\)$|^JUNCTION$|^BROAD STREET$|^(?:LOWER|UPPER) LEVEL$/i.test(station)) throw new Error(`Unjoined station label: ${station}`);
    if (normalizeName(station) === normalizeName(layout.origin)) continue;
    const zone = zones.find(z => cell.y > z.top && cell.y < z.bottom);
    const referral = METRO_NORTH.has(normalizeName(station));
    // NY Penn's upper-level label is drawn below the zone-1 grid, connected to the same station.
    const diagramZone = title === 'New York Penn Station' && /^Secaucus Upper Level$/i.test(station) ? zones.find(z => z.zone === 1) : undefined;
    const band = zone ?? diagramZone;
    if (!band && !referral) throw new Error(`Station outside a priced band: ${station}`);
    rows.push({ origin: layout.origin, station, cents: referral ? null : band?.cents ?? null,
      section: 'main', zone: referral ? null : band?.zone ?? null, y: cell.y,
      reason: referral ? 'PDF refers to Metro-North Tables 8-10, outside the four authorized PDFs' : null });
  }
  // Exceptions are explicit station rows. They supersede their main-table zone display.
  const exceptionLines = textLines(ordered.filter(i => i.y > exceptionY && i.x < layout.stationMinX + layout.columnWidth * 3));
  for (const [index, line] of exceptionLines.entries()) {
    const fields = line.split('\t').map(s => s.trim()).filter(Boolean);
    const priceIndex = fields.findIndex(s => /^\d+\.\d{2}$/.test(s));
    if (priceIndex < 0) continue;
    const numeric = fields.slice(priceIndex, priceIndex + 9);
    if (numeric.length !== 9) throw new Error('Incomplete exception fare columns');
    numeric.forEach(parseCents);
    const station = /^\d+$/.test(fields[0] ?? '') || priceIndex === 0 ? fields[priceIndex + 9] : fields[0];
    if (!station) throw new Error('Missing exception station');
    const price = fields[priceIndex];
    if (!price) throw new Error('Missing exception adult fare');
    rows.push({ origin: layout.origin, station, cents: parseCents(price), section: 'exception',
      zone: /^\d+$/.test(fields[0] ?? '') ? Number(fields[0]) : null, y: index, reason: null });
  }
  const continuationText = ordered.find(i => /continuing to/i.test(i.text))?.text.trim() ?? null;
  return { titleText, dateText: null, symmetric: /TO\s*\/\s*FROM/.test(titleText), continuationText, rows };
}

/** Chart abbreviations are explicit aliases, not fuzzy guesses or numeric-ID matching. */
const ALIASES: Record<string, string[]> = {
  BAYHEADJCT: ['Bay Head'], PTPLEASANT: ['Point Pleasant'], MATAWAN: ['Aberdeen-Matawan'],
  MTOLIVE: ['Mount Olive'], MTARLINGTON: ['Mount Arlington'],
  BAYST: ['Bay Street (Montclair)'], BAYSTREET: ['Bay Street (Montclair)'],
  WALNUTST: ['Walnut Street (Montclair)'], WALNUTSTREET: ['Walnut Street (Montclair)'],
  WATCHUNGAVE: ['Watchung Avenue'], WATSESSING: ['Watsessing Avenue (Bloomfield)'],
  MONTCLAIRSTATEU: ['Montclair State University'], MONTCLAIRSTATEUNIV: ['Montclair State University'],
  FAIRLAWNBRDWY: ['Broadway'], NEWBRIDGELANDG: ['New Bridge Landing'],
  ANDERSONST: ['Anderson Street'], ESSEXST: ['Essex Street'],
  SOORANGE: ['South Orange'], MOUNTAIN: ['Mountain Sta'], MOUNTAINSTA: ['Mountain Sta'],
  WAYNERT23: ['Route 23'], JERSEYAVE: ['Jersey Avenue'], NOELIZABETH: ['North Elizabeth'],
  BOROHALL: ['Glen Rock (Boro Hall)'], GLENROCK: ['Glen Rock (Boro Hall)', 'Glen Rock (Main Line)'],
  RAMSEYROUTE17: ['Route 17 Station'], RAMSEYRT17: ['Route 17 Station'],
  RAMSEYRAMSEYRT17: ['Ramsey', 'Route 17 Station'], RAMSEYROUTE17RAMSEY: ['Route 17 Station', 'Ramsey'],
  SUFFERNMAHWAH: ['Suffern', 'Mahwah'], SUFFERNNY: ['Suffern'],
  WALDWICKHOHOKUS: ['Waldwick', 'Ho-Ho-Kus'],
  WOODCLIFFLAKEPARKRIDGEMONTVALE: ['Woodcliff Lake', 'Park Ridge', 'Montvale'],
  MONTVALEPARKRIDGEWOODCLIFFLAKE: ['Montvale', 'Park Ridge', 'Woodcliff Lake'],
  WESTWOODHILLSDALE: ['Westwood', 'Hillsdale'], HILLSDALEWESTWOOD: ['Hillsdale', 'Westwood'],
  RIVEREDGENEWBRIDGELANDING: ['River Edge', 'New Bridge Landing'], ANDERSONSTESSEXST: ['Anderson Street', 'Essex Street'],
  SECAUCUS: ['Secaucus Lower Level', 'Secaucus Upper Level'],
  ATLANTICCITY: ['Atlantic City Terminal'], EGGHARBOR: ['Egg Harbor City'], PHILADELPHIA: ['Philadelphia 30th St'],
  HARRIMAN: ['Harriman Station'], MOUNTAINSTATION: ['Mountain Sta'],
};

export function mapPdfStation(label: string, stations: readonly StationMapping[]): string[] {
  const key = normalizeName(label);
  const names = ALIASES[key] ?? [label];
  return names.map(name => {
    const matches = stations.filter(s => normalizeName(s.name) === normalizeName(name));
    if (matches.length !== 1 || !matches[0]) throw new Error(`Unmatched/ambiguous PDF station: ${label} (${name})`);
    return matches[0].id;
  });
}
