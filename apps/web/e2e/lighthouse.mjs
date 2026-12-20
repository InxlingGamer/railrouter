import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { startStaticServer } from './static-server.mjs';

async function debuggerPort() {
  const reservation = createServer();
  await new Promise((accept, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', accept); });
  const port = reservation.address().port;
  await new Promise((accept) => reservation.close(accept));
  return port;
}

let server;
let browser;
let summary;
try {
  // Dynamic imports also turn a missing browser/dependency into a non-gating setup report.
  const [{ default: lighthouse }, { chromium }] = await Promise.all([import('lighthouse'), import('@playwright/test')]);
  server = await startStaticServer(0);
  const port = await debuggerPort();
  browser = await chromium.launch({ args: [`--remote-debugging-port=${port}`, '--no-sandbox'] });
  const result = await lighthouse(`http://127.0.0.1:${server.address().port}/`, {
    port, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices'],
    // Lighthouse's default config is mobile with simulated throttling; no desktop preset.
    formFactor: 'mobile',
  });
  if (!result?.lhr || result.lhr.runtimeError) throw new Error(result?.lhr?.runtimeError?.message ?? 'No Lighthouse result');
  const { lhr } = result;
  const score = (name) => lhr.categories[name]?.score == null ? 'unavailable' : Math.round(lhr.categories[name].score * 100);
  const requests = lhr.audits['network-requests']?.details?.items ?? [];
  const jsBytes = requests.filter((item) => item.resourceType === 'Script').reduce((sum, item) => sum + (item.transferSize ?? 0), 0);
  summary = `## Lighthouse (mobile, report only)\n\n| Performance | Accessibility | Best practices | LCP ms | TBT ms | Transferred JS KiB |\n|---:|---:|---:|---:|---:|---:|\n| ${score('performance')} | ${score('accessibility')} | ${score('best-practices')} | ${lhr.audits['largest-contentful-paint']?.numericValue?.toFixed(0) ?? 'unavailable'} | ${lhr.audits['total-blocking-time']?.numericValue?.toFixed(0) ?? 'unavailable'} | ${(jsBytes / 1024).toFixed(2)} |\n\nJS is Lighthouse's transferred script bytes (local server, no compression), not the gzip budget. External connections are blocked.\n`;
  const directory = fileURLToPath(new URL('./test-results/', import.meta.url));
  await mkdir(directory, { recursive: true });
  await writeFile(`${directory}/lighthouse.json`, JSON.stringify(lhr, null, 2));
} catch (error) {
  summary = `## Lighthouse (mobile, report only)\n\nReport unavailable: ${String(error.message).replaceAll('\n', ' ')}\n`;
} finally {
  try { await browser?.close(); } catch { /* Report-only cleanup. */ }
  if (server) await new Promise((accept) => { server.close(accept); server.closeAllConnections(); });
}
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) {
  try { await appendFile(process.env.GITHUB_STEP_SUMMARY, summary); }
  catch (error) { console.error(`Could not append Lighthouse summary: ${error.message}`); }
}
// Deliberately no nonzero exit status; CI also uses continue-on-error and a bounded timeout.
