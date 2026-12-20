// Amendment 2 only: anonymous public documents/discovery, never ticketing.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
const dir = 'data/njt-fares';
const stop = `${dir}/SURVEY-STOP.json`;
export const userAgent = 'RailRouter fare survey (personal, non-commercial)';
let lastFinished = 0;
export function challenged(status, text, location) {
  // Socrata carries localized "Publishing Request Rejected" strings in scripts.
  // Those are ordinary UI labels, not an access challenge.
  const visible = text.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
  return [401, 403, 429].includes(status) ||
    /verify you are human|checking your browser|access denied|request rejected|bot detection|<title>[^<]*(?:captcha|challenge)/i.test(visible) ||
    /cf-chl-widget|cf-chl-container/i.test(text) || /login|signin|checkout|payment|captcha/i.test(location ?? '');
}
export function allowed(url) {
  const u = new URL(url);
  return u.protocol === 'https:' && !u.username && !u.password &&
    ['www.njtransit.com', 'content.njtransit.com', 'data.nj.gov', 'www.nj.gov'].includes(u.hostname) &&
    !/login|signin|checkout|payment|captcha|webtickets/i.test(u.pathname);
}
export async function request(url, query) {
  if (!allowed(url)) throw new Error('Source outside Amendment 2 public allow-list');
  if (query !== undefined && (url !== 'https://www.njtransit.com/api/graphql/graphql' ||
    typeof query !== 'string' || !/^\s*(?:query\b|\{)/.test(query) || /\bmutation\b/i.test(query))) {
    throw new Error('Only read-only public GraphQL queries are permitted');
  }
  const spec = query === undefined ? { url } : { url, body: JSON.stringify({ query }) };
  const key = createHash('sha256').update(JSON.stringify(spec)).digest('hex');
  const prefix = `${dir}/${key}`;
  await mkdir(dir, { recursive: true });
  try {
    const metadata = JSON.parse(await readFile(`${prefix}.json`, 'utf8'));
    const body = await readFile(`${prefix}.bin`);
    if (createHash('sha256').update(body).digest('hex') !== metadata.sha256) throw new Error('Cache hash mismatch');
    return { metadata, body, cached: true, key };
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (process.env.NJT_FARES_ALLOW_NETWORK !== '1') {
    throw new Error('Cache-only mode: missing response. Set NJT_FARES_ALLOW_NETWORK=1 only for an authorized public-source collection.');
  }
  try { await readFile(stop); throw new Error('Amendment 2 stopped at block/challenge; see SURVEY-STOP.json'); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  try {
    const pace = JSON.parse(await readFile(`${dir}/SURVEY-PACE.json`, 'utf8'));
    lastFinished = Math.max(lastFinished, pace.lastFinished);
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  await delay(Math.max(0, lastFinished + 1000 - Date.now()));
  const requestedAt = new Date().toISOString();
  let body, metadata;
  try {
    const response = await fetch(url, { method: query === undefined ? 'GET' : 'POST',
      headers: { 'User-Agent': userAgent, ...(query === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(query === undefined ? {} : { body: spec.body }), credentials: 'omit', redirect: 'manual',
      signal: AbortSignal.timeout(30000) });
    body = Buffer.from(await response.arrayBuffer());
    const text = body.subarray(0, 1000000).toString('utf8');
    const location = response.headers.get('location');
    metadata = { url, method: query === undefined ? 'GET' : 'POST', requestedAt, status: response.status,
      contentType: response.headers.get('content-type') ?? '', location,
      bytes: body.length, sha256: createHash('sha256').update(body).digest('hex'),
      blocked: challenged(response.status, text, location) };
  } finally {
    lastFinished = Date.now();
    await writeFile(`${dir}/SURVEY-PACE.json`, JSON.stringify({ lastFinished }));
  }
  await writeFile(`${prefix}.bin`, body);
  await writeFile(`${prefix}.json`, JSON.stringify(metadata, null, 2) + '\n');
  if (metadata.blocked) await writeFile(stop, JSON.stringify(metadata, null, 2) + '\n');
  return { metadata, body, cached: false, key };
}
export function links(body, base) {
  const text = body.toString('utf8');
  const found = new Map();
  for (const match of text.matchAll(/(?:href|src)=["']([^"']+)["']/g)) {
    try {
      const url = new URL(match[1].replaceAll('&amp;', '&'), base).href;
      if (allowed(url)) found.set(url, url);
    } catch { /* fragment/non-URL */ }
  }
  // Nuxt serializes links and file URLs in its page payload, sometimes without anchors.
  for (const match of text.replaceAll('\\/', '/').matchAll(/https:\/\/(?:content|www)\.njtransit\.com\/[^\s"<>\\]+/g)) {
    const url = match[0].replaceAll('&amp;', '&');
    if (allowed(url)) found.set(url, url);
  }
  return [...found.values()];
}
if (import.meta.url.endsWith('/survey.mjs') && process.argv[1]?.replaceAll('\\', '/').endsWith('/survey.mjs')) {
  for (const url of process.argv.slice(2)) {
    const r = await request(url);
    console.log(JSON.stringify({ ...r.metadata, cached: r.cached, key: r.key }));
    if (r.metadata.blocked) { console.log('STOP: no further uncached source requests'); break; }
    if (/html|json|text/.test(r.metadata.contentType)) {
      const text = r.body.toString('utf8');
      console.log('TITLE:', /<title>(.*?)<\/title>/s.exec(text)?.[1]);
      console.log('LINKS:', links(r.body, url).filter(u => /fare|ticket|printable|schedule|board|hearing|tariff|opra|\.pdf|api|_nuxt/i.test(u)).join('\n'));
      const plain = text.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
      console.log('TEXT:', plain.slice(0, 26000));
    }
  }
}
