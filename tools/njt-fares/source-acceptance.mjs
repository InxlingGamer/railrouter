export const DIRECT_PLANNER_SOURCE = 'NJT trip planner — direct single-train itineraries';

// Structural subset only: never choose an itinerary because its price matches.
// Inspect every positive direct option before applying endpoint mapping.
export function directPlannerOptions(options) {
  const direct = options.filter(o => o.route?.length === 1 && Number.isSafeInteger(o.cents) && o.cents > 0);
  const prices = [...new Set(direct.map(o => o.cents))];
  return { options: prices.length === 1 ? direct : [], prices,
    consistent: prices.length <= 1, hasDirect: direct.length > 0 };
}

// Independent source-wide gate. Never select only the quotes that match a PDF.
export function assessSource(records, pdfRecords, semanticsEstablished) {
  const reference = new Map();
  for (const r of pdfRecords) {
    const key = r.from + '/' + r.to;
    const values = reference.get(key) ?? new Set();
    values.add(r.cents); reference.set(key, values);
  }
  const pairs = new Map();
  const disagreements = [];
  for (const r of records) {
    const key = r.from + '/' + r.to, expected = reference.get(key);
    if (!expected) continue;
    const equal = expected.has(r.cents);
    pairs.set(key, (pairs.get(key) ?? true) && equal);
    if (!equal) disagreements.push({ from: r.from, to: r.to, expectedCents: [...expected],
      candidateCents: r.cents, source: r.source, alias: r.alias ?? null,
      itineraryIndex: r.itineraryIndex ?? null, evidence: r.evidence });
  }
  const comparedPairs = pairs.size;
  const agreeingPairs = [...pairs.values()].filter(Boolean).length;
  const passesAgreement = comparedPairs > 0 && agreeingPairs * 100 >= comparedPairs * 99;
  return { semanticsEstablished, comparedPairs, agreeingPairs, disagreeingPairs: comparedPairs - agreeingPairs,
    agreementPercent: comparedPairs ? Number((100 * agreeingPairs / comparedPairs).toFixed(4)) : null,
    passesAgreement, accepted: semanticsEstablished && passesAgreement, disagreements };
}
