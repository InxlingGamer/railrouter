import assert from 'node:assert/strict';
import { exactCents, plannerQuotes, plannerQuery } from '../collect-quotes.mjs';
import { challenged, allowed } from '../survey.mjs';
import { pureRail } from './fixtures/quote-samples.mjs';
import { endpointResolver, matchesRequestedEndpoints } from '../station-endpoints.mjs';
let checks = 0;
const check = fn => { fn(); checks++; };
check(() => assert.equal(exactCents('$4.25'), 425));
for (const invalid of ['$0.00', '$4.2', '4.25', '-$4.25', '$NaN', null]) check(() => assert.equal(exactCents(invalid), null));
check(() => assert.equal(plannerQuotes([pureRail])[0].cents, 425));
for (const field of ['legs', 'fareDetails']) for (const bad of [{ routeType: 'B', route: '62' }, { routeType: 'C', route: 'SEPT' }, { routeType: 'C', route: 'NEC', sign: '(Bus)' }]) {
  const sample = structuredClone(pureRail);
  (field === 'legs' ? sample : sample.fare)[field] = [bad];
  check(() => assert.deepEqual(plannerQuotes([sample]), []));
}
check(() => assert.deepEqual(plannerQuotes(null), []));
check(() => assert.equal(challenged(403, '', null), true));
check(() => assert.equal(challenged(200, '<title>CAPTCHA challenge</title>', null), true));
check(() => assert.equal(challenged(200, '<script>{"label":"Publishing Request Rejected"}</script><main>Catalog</main>', null), false));
check(() => assert.equal(allowed('https://webtickets.njtransit.com/'), false));
check(() => assert.equal(allowed('https://www.njtransit.com/login'), false));
check(() => assert.ok(plannerQuery([[{ title: 'TEST " A' }, { title: 'TEST B' }]], '10/12/2026').includes('TEST \\" A')));
const resolve = endpointResolver([{ id: 'test:a', name: 'TEST A', publicName: 'TEST A STATION' }, { id: 'test:b', name: 'TEST B' }],
  [{ id: 'test:a', stationCode: '1', title: 'TEST A Station' }, { id: 'test:b', stationCode: '2', title: 'TEST B Station' }]);
const quote = { route: [{ from: 'TEST A STATION', to: 'TEST B' }] };
check(() => assert.equal(matchesRequestedEndpoints(quote, '1', '2', resolve), true));
check(() => assert.equal(matchesRequestedEndpoints(quote, '2', '1', resolve), false));
check(() => assert.equal(matchesRequestedEndpoints({ route: [] }, '1', '2', resolve), false));
check(() => assert.equal(resolve('NEARBY UNMAPPED STATION'), null));
console.log(`${checks} supplemental Node assertions passed (not Vitest)`);
