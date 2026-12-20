import { test } from 'vitest';
import { checks } from './checks.ts';
for (const [name, check] of checks) test(name, check);
