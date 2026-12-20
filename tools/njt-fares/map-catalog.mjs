import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const query = '{ getTrainScheduleStationsRailForSchedules { title stationCode } getTrainSchedulesCurrentRail { line pdf } getTrainSchedulesWeekendRail { line pdf } }';
const key = createHash('sha256').update(JSON.stringify({ url: 'https://www.njtransit.com/api/graphql/graphql', body: JSON.stringify({ query }) })).digest('hex');
const body = await readFile(`data/njt-fares/${key}.bin`);
const metadata = JSON.parse(await readFile(`data/njt-fares/${key}.json`, 'utf8'));
assert.equal(createHash('sha256').update(body).digest('hex'), metadata.sha256);
const catalog = JSON.parse(body).data.getTrainScheduleStationsRailForSchedules;
const inventory = JSON.parse(await readFile('tools/njt-fares/station-mapping.json', 'utf8'));
const normalize = s => s.toUpperCase().replace(/\b(STATION|RAIL|TERMINAL|TRANSIT CENTER|STREET|ST)\b/g, '').replace(/[^A-Z0-9]/g, '');
// Explicit official-name aliases, never positional/fuzzy numeric matching.
const aliases = {
  'Bay Street (Montclair)': 'Bay Street Station', "Newark Int'l Airport": 'EWR Newark Airport Station',
  'Secaucus Lower Level': 'Secaucus Junction Station', 'Secaucus Upper Level': 'Secaucus Junction Station',
  'Philadelphia 30th St': '30th Street Station Philadelphia', 'Route 17 Station': 'Ramsey Route 17 Station',
  'Broadway': 'Broadway Station Fair Lawn', 'Essex Street': 'Essex Street Station (PVL)',
  'Jersey Avenue': 'Jersey Avenue Station (Northeast Corridor)', 'Middletown': 'Middletown New Jersey Station',
  'Middletown, NY': 'Middletown New York Station', 'Mountain Sta': 'Mountain Station',
  'Netherwood (Plainfield)': 'Netherwood Station', 'Pennsauken': 'Pennsauken Transit Center Station',
  'Point Pleasant': 'Point Pleasant Beach Station', 'Ramsey': 'Ramsey Main Street Station',
  'Salisbury Mills': 'Salisbury Mills Cornwall Station', 'Teterboro': 'Teterboro Station',
  'Walnut Street (Montclair)': 'Walnut Street Station', 'Watsessing Avenue (Bloomfield)': 'Watsessing Avenue Station',
  'Route 23': 'Wayne-Route 23 Transit Center Rail Station', 'Aberdeen-Matawan': 'Aberdeen Matawan Station',
  'Newark Broad St': 'Newark Broad Street Station', 'Mountain Ave': 'Mountain Avenue Station',
  'Highland Ave': 'Highland Avenue Station',
};
const mappings = inventory.stations.map(s => {
  let matches = catalog.filter(c => c.stationCode !== null && (aliases[s.name] ? c.title === aliases[s.name] : normalize(c.title) === normalize(s.name)));
  // Equivalent public aliases with the same code are one endpoint, not ambiguity.
  const codes = new Set(matches.map(c => c.stationCode));
  if (codes.size !== 1) return { id: s.id, name: s.name, reason: `Expected one code; found ${matches.length} catalog labels`, candidates: matches };
  const chosen = matches[0];
  return { id: s.id, name: s.name, title: chosen.title, stationCode: chosen.stationCode,
    aliases: catalog.filter(c => c.stationCode === chosen.stationCode).map(c => c.title),
    method: aliases[s.name] ? 'explicit official-name alias' : 'exact normalized official name',
    note: /Secaucus/.test(s.name) ? 'NJT publishes a single station-wide code; level-to-level self quotes are unavailable.' : null };
});
await writeFile('tools/njt-fares/catalog-mapping.json', JSON.stringify({ source: metadata, mappings,
  excluded: catalog.filter(c => !mappings.some(m => m.stationCode === c.stationCode)) }, null, 2) + '\n');
console.log(JSON.stringify({ mapped: mappings.filter(m => m.title).length, unmatched: mappings.filter(m => !m.title) }, null, 2));
