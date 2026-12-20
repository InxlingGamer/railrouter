import { readFile } from 'node:fs/promises';

const profile = JSON.parse(await readFile(process.argv[2], 'utf8'));
const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
const groups = new Map();
const functions = new Map();
let total = 0;
for (let i = 0; i < profile.samples.length; i++) {
  const node = nodes.get(profile.samples[i]);
  const { url, functionName } = node.callFrame;
  const group = url.includes('/packages/') || url.includes('/tools/')
    ? url.replaceAll('\\', '/').split('/').at(-1)
    : functionName === '(garbage collector)' ? 'GC' : 'runtime/other';
  const ms = profile.timeDeltas[i] / 1000;
  total += ms;
  groups.set(group, (groups.get(group) ?? 0) + ms);
  const key = `${group}: ${functionName || '(anonymous)'}`;
  functions.set(key, (functions.get(key) ?? 0) + ms);
}
for (const [title, data] of [['Self CPU by file', groups], ['Top self CPU functions', functions]]) {
  console.log(`${title} (${total.toFixed(0)} ms sampled)`);
  for (const [name, ms] of [...data].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
    console.log(`${(100 * ms / total).toFixed(1).padStart(5)}% ${ms.toFixed(0).padStart(6)} ms  ${name}`);
  }
}
