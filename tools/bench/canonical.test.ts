import { describe, expect, it } from 'vitest';
import { canonicalJson } from './canonical.ts';

describe('full benchmark result serialization', () => {
  it('ignores object insertion order and retains result/leg/label array order', () => {
    expect(canonicalJson({ status: { kind: 'ok' }, itineraries: [{ labels: ['fastest', 'fewest-transfers'], legs: [1, 2] }] }))
      .toBe(canonicalJson({ itineraries: [{ legs: [1, 2], labels: ['fastest', 'fewest-transfers'] }], status: { kind: 'ok' } }));
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });

  it('distinguishes infinite connection margin from null and other non-finite numbers', () => {
    expect(new Set([Infinity, -Infinity, NaN, null].map(canonicalJson)).size).toBe(4);
  });
});
