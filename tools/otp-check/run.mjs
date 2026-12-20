// Sandbox fallback: TypeScript's in-process compiler, no esbuild subprocess.
import { register } from 'node:module';
register('./src/loader.mjs', import.meta.url);
const entry = process.argv[2];
if (!['setup', 'walks', 'arrivals', 'self-test'].includes(entry)) throw new Error('Usage: node tools/otp-check/run.mjs setup|walks|arrivals|self-test [options]');
process.argv.splice(2, 1);
await import(new URL(entry === 'self-test' ? './src/self-test.ts' : `./${entry}.ts`, import.meta.url));
