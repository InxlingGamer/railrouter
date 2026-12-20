// Reconstruct both pair-response indexes from the committed request manifest and
// raw cache. Missing bytes/hash mismatches fail; there is no network fallback.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { quoteQuery, plannerQuery, plannerQuotes, exactCents } from './collect-quotes.mjs';
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const manifest = await json('tools/njt-fares/request-manifest.json');
const { mappings } = await json('tools/njt-fares/catalog-mapping.json');
const byCode = new Map(mappings.map(m => [m.stationCode, m]));
for (const [mode, requests] of Object.entries(manifest.modes)) {
  const results = [];
  for (const request of requests) {
    const pairs = request.pairs.map(([from, to]) => [byCode.get(from), byCode.get(to)]);
    assert.ok(pairs.every(pair => pair.every(Boolean)));
    const query = (mode === 'planner' ? plannerQuery : quoteQuery)(pairs, manifest.date);
    const key = createHash('sha256').update(JSON.stringify({ url: 'https://www.njtransit.com/api/graphql/graphql', body: JSON.stringify({ query }) })).digest('hex');
    assert.equal(key, request.key);
    const metadata = await json(`data/njt-fares/${key}.json`);
    const bytes = await readFile(`data/njt-fares/${key}.bin`);
    assert.equal(metadata.status, 200); assert.equal(metadata.blocked, false);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), metadata.sha256);
    const response = JSON.parse(bytes);
    for (const [i, [from, to]] of pairs.entries()) {
      const alias = `p${i}`, fare = response.data[alias]?.fare;
      const options = mode === 'planner' ? plannerQuotes(response.data[alias]) : [];
      const cents = mode === 'planner' ? options[0]?.cents ?? null : fare?.showMessage === false ? exactCents(fare.regularFare) : null;
      results.push({ fromCode: from.stationCode, toCode: to.stationCode, fromTitle: from.title, toTitle: to.title,
        cents, regularFare: mode === 'planner' ? options[0]?.regularFare ?? null : fare?.regularFare ?? null,
        showMessage: fare?.showMessage ?? null, mode, options,
        reason: cents === null ? (response.errors ?? []).filter(e => e.path?.[0] === alias).map(e => e.message).join('; ') || 'No usable positive regular fare in response' : null,
        responseKey: key, alias, requestedAt: metadata.requestedAt, sha256: metadata.sha256 });
    }
  }
  await writeFile(`data/njt-fares/collected-${mode}-quotes.json`, JSON.stringify({ date: manifest.date, expected: byCode.size * (byCode.size - 1), results }, null, 2) + '\n');
  console.log(JSON.stringify({ mode, recovered: results.length, requests: 0 }));
}
