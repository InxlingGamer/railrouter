import { test } from 'vitest';
import { fareChecks } from '../src/fare-checks.ts';
for (const [name, check] of fareChecks) test(name, check);
