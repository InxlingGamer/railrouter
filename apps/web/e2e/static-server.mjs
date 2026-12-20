import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const output = resolve(fileURLToPath(new URL('../out/', import.meta.url)));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.gz': 'application/octet-stream' };

/** Test-only policy, enforced on top of the production CSP (browsers apply every CSP header). */
export const TEST_CSP = "connect-src 'self'";

/** Production headers from out/_headers (Cloudflare Pages syntax: a path pattern, then indented `Name: value` lines). */
async function pagesHeaders() {
  let text;
  try { text = await readFile(resolve(output, '_headers'), 'utf8'); } catch { return []; }
  const rules = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) rules.push({ pattern: line.trim(), headers: [] });
    else { const at = line.indexOf(':'); rules.at(-1)?.headers.push([line.slice(0, at).trim(), line.slice(at + 1).trim()]); }
  }
  return rules;
}

const matches = (pattern, pathname) => pattern.endsWith('*') ? pathname.startsWith(pattern.slice(0, -1)) : pathname === pattern;

/** Serve only the real static export. No proxy, generated data, or SPA fallback for missing assets. */
export async function startStaticServer(port = 4173) {
  await stat(resolve(output, 'index.html'));
  const rules = await pagesHeaders();
  const server = createServer(async (request, response) => {
    // The deployed security headers (CSP etc.), so browser tests run under the production policy.
    const pathname0 = new URL(request.url ?? '/', 'http://localhost').pathname;
    for (const rule of rules) if (matches(rule.pattern, pathname0)) for (const [name, value] of rule.headers) response.setHeader(name, value);
    // Defense in depth: even service-worker-owned requests cannot reach the production relay/NJT.
    // This also makes the map's offline/WebGL fallback deterministic without external tile servers.
    const csp = response.getHeader('Content-Security-Policy');
    response.setHeader('Content-Security-Policy', csp ? [String(csp), TEST_CSP] : TEST_CSP);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname === '/rt' || url.pathname.startsWith('/rt/')) {
        response.writeHead(503).end('Realtime disabled in browser tests');
        return;
      }
      const pathname = decodeURIComponent(url.pathname);
      const path = resolve(output, `.${pathname === '/' ? '/index.html' : pathname}`);
      if (!path.startsWith(output + sep)) { response.writeHead(403).end(); return; }
      if (!['GET', 'HEAD'].includes(request.method ?? '')) { response.writeHead(405).end(); return; }
      // Like Cloudflare Pages: an extensionless path is served from its .html file ("/about" → about.html).
      const file = extname(path) ? path : await stat(path).then((s) => (s.isFile() ? path : `${path}.html`), () => `${path}.html`);
      const bytes = await readFile(file);
      response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
      response.writeHead(200).end(request.method === 'HEAD' ? undefined : bytes);
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' || error.code === 'EISDIR' ? 404 : 400).end();
    }
  });
  await new Promise((accept, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', accept);
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await startStaticServer(Number(process.env.E2E_PORT ?? 4173));
  console.log(`Static export: http://127.0.0.1:${server.address().port}`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
}
