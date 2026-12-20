import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { GUIDE_TABLES } from './guide-tables.ts';
import { mapPdfStation } from './fare-parser.ts';
import type { StationMapping } from './mapping.ts';
const { stations } = JSON.parse(await readFile('tools/njt-fares/station-mapping.json', 'utf8')) as { stations: StationMapping[] };
const hubIds: Record<string, string> = { NY: 'njt-rail:109', NP: 'njt-rail:112', HB: 'njt-rail:63', ND: 'njt-rail:111', NA: 'njt-rail:110', AC: 'njt-rail:9', PH: 'njt-rail:126' };
const aliases: Record<string, string> = { 'Highland Avenue': 'Highland Ave', 'Trenton': 'Trenton Station', 'Secaucus': 'Secaucus', 'Convent Station': 'Convent', 'Newark Int\'l Airport': "Newark Int'l Airport" };
const quotes: { from: string; to: string; cents: number; source: string; label: string; row: number; column: string; condition: string | null }[] = [];
const documents = [];
const unmatched: { source: string; label: string; reason: string }[] = [];
for (const table of GUIDE_TABLES) {
  const url = 'https://content.njtransit.com/sites/default/files/marketing/website/pdf/RiderGuides/' + table.file;
  const key = createHash('sha256').update(JSON.stringify({ url })).digest('hex');
  const metadata = JSON.parse(await readFile(`data/njt-fares/${key}.json`, 'utf8')) as { status: number; sha256: string; requestedAt: string };
  const bytes = await readFile(`data/njt-fares/${key}.bin`);
  const text = await readFile(`data/njt-fares/${key}.txt`, 'utf8');
  assert.equal(metadata.status, 200); assert.equal(createHash('sha256').update(bytes).digest('hex'), metadata.sha256);
  assert.match(text, /Fares Effective July 1, 2026\./);
  const source = 'guide:' + table.file.split('-')[0];
  documents.push({ id: source, url, page: 2, effectiveFrom: '2026-07-01', dateText: 'Fares Effective July 1, 2026.',
    retrievedAt: metadata.requestedAt, sha256: metadata.sha256, direction: 'listed station to column terminal only; no reverse inferred',
    terminalNote: table.columns.includes('ND' as never) ? 'Newark column is Newark Broad Street; that endpoint is blank in Morris & Essex row.' : null,
    airportAccessFee: table.columns.includes('NA' as never) ? 8.5 : null });
  for (const [row, line] of table.rows.trim().split('\n').entries()) {
    const [labels, values] = line.split('|'); assert.ok(labels && values);
    const amounts = values.split(','); assert.equal(amounts.length, table.columns.length);
    for (const label of labels.split(';')) {
      let ids: string[];
      try {
        // A guide's line identifies the platform: NEC uses Upper, Main/Bergen
        // uses Lower. The station-wide public code does not erase that distinction.
        const qualified = label === 'Secaucus' ?
          table.file.startsWith('R0070') ? 'Secaucus Upper Level' : 'Secaucus Lower Level' : aliases[label] ?? label;
        ids = mapPdfStation(qualified, stations);
      }
      catch (e) {
        if (!['Kingsland', 'Monmouth Park'].includes(label)) throw e;
        unmatched.push({ source, label, reason: 'Not in compiled station mapping; no ID invented' }); continue;
      }
      for (const [index, column] of table.columns.entries()) {
        const amount = amounts[index]; if (amount === '-') continue;
        assert.match(amount ?? '', /^\d+\.\d{2}$/);
        // Presence check is independent of visual transcription; visual QA verifies column/group association.
        assert.ok(text.includes(amount ?? 'INVALID'), `${table.file}: printed amount absent: ${amount}`);
        const [dollars, cents] = (amount ?? '').split('.');
        const price = Number(dollars) * 100 + Number(cents); assert.ok(price > 0);
        for (const origin of ids) for (const terminal of column.split('/')) {
          const to = hubIds[terminal]; assert.ok(to); if (origin === to) continue;
          const routeCondition = terminal === 'HB' && column.includes('/') ?
            'Travel to Hoboken via Secaucus; present the Hoboken ticket/pass to the faregate attendant (guide: until further notice).' :
            terminal === 'NY' && ['R0010', 'R0020'].some(prefix => table.file.startsWith(prefix)) ?
            'Travel to New York Penn via Secaucus, changing from the lower to the upper level.' : null;
          const feeCondition = terminal === 'NA' || origin === hubIds.NA ?
            'Airport fare includes the printed $8.50 station access fee; do not add that fee again.' : null;
          const condition = [routeCondition, feeCondition].filter(Boolean).join(' ') || null;
          quotes.push({ from: origin, to, cents: price, source, label, row: row + 1, column, condition });
        }
      }
    }
  }
}
await writeFile('tools/njt-fares/guide-fares.json', JSON.stringify({ documents, quotes, unmatched }, null, 2) + '\n');
console.log(JSON.stringify({ documents: documents.length, quotes: quotes.length, unmatched }));
