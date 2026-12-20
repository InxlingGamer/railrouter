import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PublicClient, isBlocked } from './client.ts';
import { distanceMetres, mapStation } from './mapping.ts';
import { parseFareDocuments } from './parser.ts';
import { AUTHORIZED_PDFS } from './parser.ts';
import { fareChecks } from './fare-checks.ts';
import { origin, samePlace, wrongNumericId, chartHtml, challengeHtml } from '../test/fixtures/synthetic.ts';

export const checks: [string, () => void | Promise<void>][] = [
  ['maps different-feed IDs by name and coordinates', () => {
    assert.equal(mapStation(origin, [samePlace, wrongNumericId]).publicStopId, '900');
  }],
  ['never trusts the same numeric ID at another location', () => {
    assert.equal(mapStation(origin, [wrongNumericId]).method, 'unmatched');
  }],
  ['rejects ambiguous coordinates', () => {
    assert.equal(mapStation(origin, [{ ...samePlace, name: 'Different' }, { ...samePlace, id: '901', name: 'Another' }]).reason, 'Ambiguous public rail stops');
  }],
  ['allows a unique name variant only at essentially identical coordinates', () => {
    assert.equal(mapStation(origin, [{ ...samePlace, name: 'Different' }]).method, 'unique-coordinates-within-25m');
  }],
  ['rejects far-away namesakes', () => {
    assert.equal(mapStation(origin, [{ ...samePlace, lat: 41 }]).method, 'unmatched');
  }],
  ['keeps nearby level/platform names distinct', () => {
    const other = { ...samePlace, id: '901', name: 'Example Lower Level' };
    assert.equal(mapStation({ ...origin, name: 'Example Lower Level' }, [samePlace, other]).publicStopId, '901');
  }],
  ['coordinate distance is measured in metres', () => {
    assert.equal(distanceMetres(origin, samePlace), 0);
    assert.ok(distanceMetres(origin, { ...samePlace, lat: 40.001 }) > 110);
  }],
  ['extracts unique official rail PDF links only', () => {
    assert.deepEqual(parseFareDocuments(chartHtml), [{ title: 'Hoboken Station', url: 'https://content.njtransit.com/sites/default/files/marketing/website/pdf/Fares/Hoboken%20Station.pdf' }]);
  }],
  ['missing links produce no made-up document', () => { assert.deepEqual(parseFareDocuments('<html></html>'), []); }],
  ['blocks authentication, denied access, rate limiting and challenges', () => {
    for (const status of [401, 403, 429]) assert.ok(isBlocked(status, ''));
    assert.ok(isBlocked(200, challengeHtml));
    assert.equal(isBlocked(200, '<html>Adjusted Fares</html>'), false);
  }],
  ['client refuses credentials, other hosts and purchase/authentication endpoints', async () => {
    const client = new PublicClient();
    for (const url of ['https://evil.example/', 'http://www.njtransit.com/', 'https://user:secret@www.njtransit.com/',
      'https://webtickets.njtransit.com/checkout', 'https://www.njtransit.com/login']) {
      await assert.rejects(client.request({ url }));
    }
  }],
  ['caches PDF denial and blocks subsequent requests across client instances', async () => {
    const root = resolve('tools/njt-fares/test/tmp');
    await mkdir(root, { recursive: true });
    const cacheDir = await mkdtemp(join(root, 'client-'));
    let requests = 0;
    const transport: typeof fetch = async (_url, options) => {
      requests++;
      assert.equal(options?.credentials, 'omit');
      assert.equal(options?.redirect, 'manual');
      assert.equal((options?.headers as Record<string, string>)['User-Agent'], 'RailRouter fare survey (personal, non-commercial)');
      return new Response(challengeHtml, { status: 403, headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'synthetic=never-save' } });
    };
    try {
      const url = AUTHORIZED_PDFS[0]?.url; assert.ok(url);
      const first = await new PublicClient(cacheDir, transport).request({ url });
      assert.equal(first.cached, false); assert.equal(first.metadata.blocked, true);
      assert.equal(first.body.toString(), challengeHtml);
      assert.ok(!JSON.stringify(first.metadata).includes('synthetic=never-save'));
      const client = new PublicClient(cacheDir, transport);
      const second = await client.request({ url });
      assert.equal(second.cached, true);
      const otherUrl = AUTHORIZED_PDFS[1]?.url; assert.ok(otherUrl);
      await assert.rejects(client.request({ url: otherUrl }), /Collection is stopped/);
      assert.equal(requests, 1);
    } finally {
      // Validate the absolute target before recursive removal on Windows.
      assert.ok(resolve(cacheDir).startsWith(root + sep));
      await rm(cacheDir, { recursive: true });
    }
  }],
  ['PDF database preserves compiled identity, cents, declared symmetry and absent diagonal fares', async () => {
    const database = JSON.parse(await readFile('config/fares/njt-rail.json', 'utf8')) as {
      agency: string; currency: string; symmetric: boolean; stations: Record<string, string>; fares: Record<string, Record<string, number>>;
    };
    assert.equal(database.agency, 'njt-rail'); assert.equal(database.currency, 'USD');
    const ids = Object.keys(database.stations);
    assert.equal(database.symmetric, ids.every(from => ids.every(to =>
      from === to || database.fares[from]?.[to] === database.fares[to]?.[from])));
    assert.equal(Object.keys(database.stations).length, 164);
    for (const [origin, rows] of Object.entries(database.fares)) for (const [destination, price] of Object.entries(rows)) {
      assert.notEqual(origin, destination); assert.ok(origin in database.stations && destination in database.stations);
      if (database.symmetric) assert.equal(database.fares[destination]?.[origin], price);
      assert.ok(price > 0);
      assert.ok(Math.abs(price * 100 - Math.round(price * 100)) < 1e-8);
    }
    assert.equal(database.fares['njt-rail:unknown'], undefined);
    assert.equal(database.fares['njt-rail:109']?.['njt-rail:109'], undefined);
  }],
  ...fareChecks,
];
