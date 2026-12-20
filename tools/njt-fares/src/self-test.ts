import { checks } from './checks.ts';
for (const [name, check] of checks) { await check(); console.log('PASS ' + name); }
console.log(`${checks.length} offline checks passed (Node assertions; not a Vitest run).`);
