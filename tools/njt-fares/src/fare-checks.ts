import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { acrlText, hubItems, hubRectangles, syntheticChart, syntheticConflictingChart, syntheticPdf } from '../test/fixtures/fare-samples.ts';
import { parseAcrlText, parseHubLayout, parseCents, mapPdfStation } from './fare-parser.ts';
import { buildDatabase, decreasingFares } from './database.ts';
import { extractPdfText } from './pdf-text.ts';
import { AUTHORIZED_PDFS } from './parser.ts';
import { PublicClient } from './client.ts';
import type { StationMapping } from './mapping.ts';

export const fareChecks: [string, () => void | Promise<void>][] = [
  ['extracts the adult column rather than reduced or monthly fares', () => {
    const parsed = parseAcrlText(acrlText);
    assert.deepEqual(parsed.rows.map(r => [r.origin, r.station, r.cents]), [['Example Origin', 'Example Near', 123], ['Example Origin', 'Example Far', 234]]);
    assert.equal(parsed.symmetric, true);
  }],
  ['rejects malformed monetary values and shifted columns', () => {
    for (const value of ['1.2', '$1.23', 'NaN', '-1.23', '1,23']) assert.throws(() => parseCents(value));
    assert.equal(parseCents('21.60'), 2160);
    assert.throws(() => parseAcrlText([...acrlText.slice(0, 4), 'Example\t1.23\t0.45']));
    assert.throws(() => parseAcrlText(acrlText.map(s => s.replace('Adult', 'Reduced'))));
  }],
  ['assigns merged-cell station labels by grid bands, with printed exceptions separate', () => {
    const parsed = parseHubLayout('Hoboken Station', hubItems, hubRectangles);
    assert.deepEqual(parsed.rows.map(r => [r.station, r.cents, r.section]), [['Example Far', 234, 'main'], ['Example Near', 123, 'main'], ['Example Far', 201, 'exception']]);
    assert.throws(() => parseHubLayout('Hoboken Station', hubItems, []), /boundaries/);
  }],
  ['decodes CMap glyphs and TJ column positions and rejects unmapped glyphs', () => {
    assert.deepEqual(extractPdfText(syntheticPdf), [{ page: 1, x: 100, y: 20, text: 'A' }, { page: 1, x: 130, y: 20, text: 'B' }]);
    assert.throws(() => extractPdfText(Buffer.from(syntheticPdf.toString().replace('2500<0002>', '2500<0003>'))), /Unmapped glyph/);
  }],
  ['group aliases preserve compiled IDs and ambiguous names fail', () => {
    const stations = ['Suffern', 'Mahwah', 'New York Penn Station'].map((name, index) => ({ id: 'synthetic:' + index, name } as StationMapping));
    assert.deepEqual(mapPdfStation('SUFFERN / MAHWAH', stations), ['synthetic:0', 'synthetic:1']);
    assert.deepEqual(mapPdfStation('New York Penn Station', stations), ['synthetic:2']);
    assert.throws(() => mapPdfStation('Not Listed', stations));
    assert.throws(() => mapPdfStation('Mahwah', [...stations, { ...stations[1], id: 'duplicate' } as StationMapping]));
  }],
  ['materializes explicit directions, printed exceptions and route conditions without filling gaps', () => {
    const built = buildDatabase([syntheticChart], []);
    assert.equal(built.database.fares['njt-rail:63']?.['njt-rail:synthetic'], 2.01);
    assert.equal(built.database.fares['njt-rail:synthetic']?.['njt-rail:63'], 2.01);
    assert.equal(built.database.fares['njt-rail:112']?.['njt-rail:synthetic'], 2.01);
    assert.equal(built.database.fareConditions['njt-rail:112']?.['njt-rail:synthetic'], 'via Waterfront Connection');
    assert.equal(built.database.fares['njt-rail:unknown'], undefined);
    assert.equal(built.overrides.length, 1);
    assert.throws(() => buildDatabase([{ ...syntheticChart, symmetric: false }], []), /to\/from/);
  }],
  ['flags decreasing fares without altering the source prices', () => {
    const prices = { near: 1.23, far: 1.11 };
    assert.deepEqual(decreasingFares(['near', 'missing', 'far'], prices), [{ closer: 'near', farther: 'far', closerFare: 1.23, fartherFare: 1.11 }]);
    assert.deepEqual(prices, { near: 1.23, far: 1.11 });
  }],
  ['retains both conflicting printed quotes and preserves the named-hub amount', () => {
    const built = buildDatabase([syntheticChart, syntheticConflictingChart], []);
    assert.equal(built.database.fares['njt-rail:112']?.['njt-rail:synthetic'], 3.03);
    assert.equal(built.database.fares['njt-rail:63']?.['njt-rail:synthetic'], 2.01);
    assert.equal(built.mismatches.length, 1);
    assert.equal(built.mismatches[0]?.primary.cents, 303);
    assert.equal(built.mismatches[0]?.conditional.cents, 201);
  }],
  ['only four exact PDF GETs can pass the retained ticketing stop', async () => {
    const root = resolve('tools/njt-fares/test/tmp'); await mkdir(root, { recursive: true });
    const cache = await mkdtemp(join(root, 'allowlist-'));
    try {
      const originalStop = '{"url":"https://webtickets.njtransit.com/","status":403,"blocked":true}\n';
      await writeFile(join(cache, 'STOP.json'), originalStop);
      let requests = 0;
      const client = new PublicClient(cache, async (_url, options) => {
        requests++; assert.equal(options?.method, 'GET'); assert.equal(options?.redirect, 'manual');
        return new Response('%PDF-synthetic', { status: 200, headers: { 'Content-Type': 'application/pdf' } });
      });
      const url = AUTHORIZED_PDFS[0]?.url; assert.ok(url);
      for (const request of [{ url: url + '?x=1' }, { url: url.replace('Hoboken', 'Other') }, { url, body: '{}' },
        { url: 'https://webtickets.njtransit.com/' }, { url: 'https://www.njtransit.com/api/graphql/graphql' }]) await assert.rejects(client.request(request));
      assert.equal(requests, 0);
      assert.equal((await client.request({ url })).metadata.status, 200);
      assert.equal((await client.request({ url })).cached, true);
      assert.equal(requests, 1);
      assert.equal(await readFile(join(cache, 'STOP.json'), 'utf8'), originalStop);
    } finally { assert.ok(resolve(cache).startsWith(root + sep)); await rm(cache, { recursive: true }); }
  }],
];
