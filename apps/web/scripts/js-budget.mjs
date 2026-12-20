import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

// Ratchet: 124.6 KiB after the Pages Router move + webpack build (C39, 2026-10-20) plus a little headroom.
// Lower it whenever the bundle shrinks.
export const LIMIT_KB = 127;
const TARGET_KB = 120;
const out = resolve(fileURLToPath(new URL('../out/', import.meta.url)));

function attributes(tag) {
  const attrs = new Map();
  for (const match of tag.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    attrs.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attrs;
}

const unescape = (value) => value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi, (entity) => {
  const named = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' };
  return named[entity.toLowerCase()] ?? String.fromCodePoint(entity[2]?.toLowerCase() === 'x'
    ? parseInt(entity.slice(3, -1), 16) : parseInt(entity.slice(2, -1), 10));
});

/** Deduplicate scripts and script preloads; exclude legacy nomodule scripts and inline code. */
export function initialScripts(html) {
  const files = new Set();
  for (const match of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(script|link)\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    let source;
    if (match[1].toLowerCase() === 'script' && !attrs.has('nomodule')) source = attrs.get('src');
    if (match[1].toLowerCase() === 'link') {
      const rel = (attrs.get('rel') ?? '').toLowerCase().split(/\s+/);
      if (rel.includes('modulepreload') || (rel.includes('preload') && attrs.get('as')?.toLowerCase() === 'script')) source = attrs.get('href');
    }
    if (!source) continue;
    const url = new URL(unescape(source), 'http://export.local/');
    if (url.origin !== 'http://export.local') throw new Error(`Cannot measure external initial JS: ${source}`);
    files.add(decodeURIComponent(url.pathname));
  }
  if (files.size === 0) throw new Error('No initial JS found; check the exported index.html');
  return [...files].sort();
}

export async function measureBudget() {
  const files = initialScripts(await readFile(resolve(out, 'index.html'), 'utf8'));
  const rows = [];
  for (const file of files) {
    const path = resolve(out, `.${file}`);
    if (!path.startsWith(out + sep)) throw new Error(`Script escapes static output: ${file}`);
    const bytes = await readFile(path);
    rows.push({ file, bytes: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length });
  }
  console.log('Initial JS (gzip level 9; deduplicated script/preload URLs, KiB = 1024 bytes)');
  console.table(rows.map((r) => ({ file: r.file, 'raw KiB': (r.bytes / 1024).toFixed(2), 'gzip KiB': (r.gzip / 1024).toFixed(2) })));
  const total = rows.reduce((sum, row) => sum + row.gzip, 0) / 1024;
  console.log(`Total: ${total.toFixed(2)} KiB / ${LIMIT_KB} KiB; headroom: ${(LIMIT_KB - total).toFixed(2)} KiB`);
  console.log(`Long-term target: ${TARGET_KB} KiB; distance: ${(total - TARGET_KB).toFixed(2)} KiB (${total > TARGET_KB ? 'above' : 'at or below'} target)`);
  if (total > LIMIT_KB) { console.error('Initial JS budget exceeded'); process.exitCode = 1; }
  return total;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await measureBudget(); }
  catch (error) { console.error(`js-budget: ${error.message}`); process.exitCode = 1; }
}
