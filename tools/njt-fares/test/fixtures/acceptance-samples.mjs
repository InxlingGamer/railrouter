// Synthetic source-gate contracts, not NJ TRANSIT prices or station identities.
export const syntheticPdfPairs = Array.from({ length: 100 }, (_, i) => ({ from: `test:${i}`, to: 'test:hub', cents: 123 }));
export const syntheticDirect = { cents: 123, index: 1, route: [{ line: 'NEC', from: 'Synthetic A', to: 'Synthetic B' }] };
export const syntheticMulti = { cents: 50, index: 0, route: [
  { line: 'NEC', from: 'Synthetic A', to: 'Synthetic Change' },
  { line: 'NJCL', from: 'Synthetic Change', to: 'Synthetic B' },
] };
