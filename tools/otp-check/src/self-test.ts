import { checks } from './checks.ts';
for (const [name, check] of checks) { await check(); console.log(`PASS ${name}`); }
console.log(`${checks.length} harness checks passed (Node assertions; no Vitest worker).`);
