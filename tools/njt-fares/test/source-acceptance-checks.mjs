import assert from 'node:assert/strict';
import { assessSource, directPlannerOptions } from '../source-acceptance.mjs';
import { syntheticPdfPairs as pdf, syntheticDirect as direct, syntheticMulti as multi } from './fixtures/acceptance-samples.mjs';
export const acceptanceChecks = [
  ['finds direct options after a misleading first multi-leg itinerary', () => {
    assert.deepEqual(directPlannerOptions([multi, direct]).options, [direct]);
  }],
  ['requires every positive direct option to have the same price', () => {
    const result = directPlannerOptions([direct, { ...direct, cents: 124 }]);
    assert.equal(result.consistent, false); assert.deepEqual(result.options, []);
  }],
  ['multi-leg totals and nonpositive direct prices are never direct fares', () => {
    assert.deepEqual(directPlannerOptions([multi, { ...direct, cents: 0 }, { ...direct, cents: -1 }]).options, []);
  }],
  ['keeps repeated direct options and does not choose based on reference prices', () => {
    assert.equal(directPlannerOptions([direct, { ...direct, index: 2 }]).options.length, 2);
    const different = { ...direct, cents: 999 };
    assert.deepEqual(directPlannerOptions([different]).options, [different]);
  }],
  ['accepts exactly 99% only when single-ticket semantics are established', () => {
    const candidates = pdf.map((r, i) => ({ ...r, cents: i === 0 ? 124 : 123 }));
    const result = assessSource(candidates, pdf, true);
    assert.equal(result.accepted, true); assert.equal(result.agreementPercent, 99);
    assert.equal(result.disagreements.length, 1);
  }],
  ['rejects below 99% without cherry-picking matching quotes', () => {
    const candidates = pdf.map((r, i) => ({ ...r, cents: i < 2 ? 124 : 123 }));
    const result = assessSource(candidates, pdf, true);
    assert.equal(result.accepted, false); assert.equal(result.disagreeingPairs, 2);
  }],
  ['duplicate itinerary matches cannot conceal a conflicting route amount', () => {
    const candidates = [...Array.from({ length: 1000 }, () => ({ ...pdf[0] })), { ...pdf[0], cents: 124 }];
    const result = assessSource(candidates, pdf, true);
    assert.equal(result.comparedPairs, 1); assert.equal(result.agreeingPairs, 0);
    assert.equal(result.accepted, false);
  }],
  ['100% price agreement cannot substitute for a one-ticket contract', () => {
    assert.equal(assessSource(pdf, pdf, false).accepted, false);
  }],
  ['a source with no overlapping reference pairs cannot pass', () => {
    assert.equal(assessSource([{ from: 'test:other', to: 'test:hub', cents: 123 }], pdf, true).accepted, false);
  }],
  ['opposite directions are not substituted for missing overlap', () => {
    assert.equal(assessSource([{ from: 'test:hub', to: 'test:0', cents: 123 }], pdf, true).comparedPairs, 0);
  }],
];
if (process.argv[1]?.replaceAll('\\', '/').endsWith('/source-acceptance-checks.mjs')) {
  for (const [name, check] of acceptanceChecks) { check(); console.log('PASS ' + name); }
  console.log(`${acceptanceChecks.length} source-gate Node checks passed (not Vitest)`);
}
