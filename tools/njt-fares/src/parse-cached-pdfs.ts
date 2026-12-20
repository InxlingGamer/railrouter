import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { AUTHORIZED_PDFS } from './parser.ts';
import { extractPdfLayout, textLines } from './pdf-text.ts';
import { mapPdfStation, parseAcrlText, parseHubLayout } from './fare-parser.ts';
import type { StationMapping } from './mapping.ts';
import type { CachedResponse } from './client.ts';

const { stations } = JSON.parse(await readFile('tools/njt-fares/station-mapping.json', 'utf8')) as { stations: StationMapping[] };
const charts = [];
for (const pdf of AUTHORIZED_PDFS) {
  const key = createHash('sha256').update(JSON.stringify({ url: pdf.url })).digest('hex');
  const bytes = await readFile(`data/njt-fares/${key}.bin`);
  const metadata = JSON.parse(await readFile(`data/njt-fares/${key}.json`, 'utf8')) as CachedResponse;
  if (metadata.url !== pdf.url || metadata.status !== 200 || metadata.blocked || metadata.sha256 !== createHash('sha256').update(bytes).digest('hex')) throw new Error('Invalid cached PDF');
  const { items, rectangles } = extractPdfLayout(bytes);
  const chart = pdf.title === 'Atlantic City Rail Line' ? parseAcrlText(textLines(items)) :
    parseHubLayout(pdf.title as 'Hoboken Station' | 'Newark Penn Station' | 'New York Penn Station', items, rectangles);
  const rows = chart.rows.map(row => {
    try { return { ...row, originIds: mapPdfStation(row.origin, stations), stationIds: mapPdfStation(row.station, stations), mappingReason: null }; }
    catch (error) { return { ...row, originIds: [], stationIds: [], mappingReason: (error as Error).message }; }
  });
  console.log(JSON.stringify({ title: pdf.title, titleText: chart.titleText, rows: rows.length,
    unpriced: rows.filter(r => r.cents === null).map(r => r.station), unmatched: rows.filter(r => r.mappingReason) }, null, 2));
  charts.push({ ...pdf, ...chart, metadata, rows });
}
await writeFile('tools/njt-fares/parsed-fares.json', JSON.stringify({ charts }, null, 2) + '\n');
