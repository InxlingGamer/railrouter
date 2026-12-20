import { test } from 'vitest';
import { checks } from './checks.ts';
// Parser checks are registered under test/fare-parser.test.ts as requested by C17.
for (const [name, check] of checks.slice(0, 13)) test(name, check);
