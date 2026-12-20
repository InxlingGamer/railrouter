import { test } from 'vitest';
import { acceptanceChecks } from './source-acceptance-checks.mjs';
for (const [name, check] of acceptanceChecks) test(name, check);
