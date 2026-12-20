import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { AUTHORIZED_PDFS } from './parser.ts';

export const USER_AGENT = 'RailRouter fare survey (personal, non-commercial)';
export interface PublicRequest { url: string; body?: string }
export interface CachedResponse {
  url: string;
  method: 'GET' | 'POST';
  requestedAt: string;
  status: number;
  contentType: string;
  location: string | null;
  bytes: number;
  sha256: string;
  blocked: boolean;
}

export function isBlocked(status: number, text: string): boolean {
  return [401, 403, 429].includes(status) ||
    /captcha|access denied|verify you are human|checking your browser|cf-chl-|incapsula|request rejected|bot detection/i.test(text);
}

/** Single public client. No cookies, credentials, automatic retries or parallel requests. */
export class PublicClient {
  private lastFinished = 0;
  private busy = false;
  private readonly cacheDir: string;
  private readonly transport: typeof fetch;
  constructor(cacheDir = 'data/njt-fares', transport: typeof fetch = fetch) {
    this.cacheDir = cacheDir; this.transport = transport;
  }

  async request(request: PublicRequest): Promise<{ metadata: CachedResponse; body: Buffer; cached: boolean }> {
    if (this.busy) throw new Error('Requests must be sequential');
    const url = new URL(request.url);
    if (url.protocol !== 'https:' || !(url.hostname === 'njtransit.com' || url.hostname.endsWith('.njtransit.com')) || url.username || url.password) {
      throw new Error('Only public HTTPS NJ TRANSIT URLs are permitted');
    }
    if (/login|signin|checkout|payment|captcha/i.test(url.pathname)) throw new Error('Authentication/payment/challenge endpoints are prohibited');
    this.busy = true;
    try {
      await mkdir(this.cacheDir, { recursive: true });
      const key = createHash('sha256').update(JSON.stringify(request)).digest('hex');
      const prefix = join(this.cacheDir, key);
      try {
        const metadata = JSON.parse(await readFile(prefix + '.json', 'utf8')) as CachedResponse;
        const body = await readFile(prefix + '.bin');
        if (createHash('sha256').update(body).digest('hex') !== metadata.sha256) throw new Error('Cache hash mismatch');
        return { metadata, body, cached: true };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      const authorizedPdf = request.body === undefined && AUTHORIZED_PDFS.some(pdf => pdf.url === request.url);
      try {
        const stop = JSON.parse(await readFile(join(this.cacheDir, 'STOP.json'), 'utf8')) as CachedResponse;
        // C17 amendment: only these four exact GET URLs may pass the original ticketing stop.
        if (!authorizedPdf || stop.url !== 'https://webtickets.njtransit.com/' || stop.status !== 403) {
          throw new Error('A previous request was blocked. Collection is stopped; see data/njt-fares/STOP.json.');
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (!authorizedPdf) throw new Error('Amendment permits only the four exact official PDF URLs');
      try {
        await readFile(join(this.cacheDir, 'PDF-STOP.json'));
        throw new Error('A PDF request was refused. Collection is stopped; see data/njt-fares/PDF-STOP.json.');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      await delay(Math.max(0, this.lastFinished + 1000 - Date.now()));
      const requestedAt = new Date().toISOString();
      const method = request.body === undefined ? 'GET' : 'POST';
      const response = await this.transport(url, {
        method, headers: { 'User-Agent': USER_AGENT, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
        ...(request.body === undefined ? {} : { body: request.body }),
        credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(30000),
      });
      const body = Buffer.from(await response.arrayBuffer());
      this.lastFinished = Date.now();
      const metadata: CachedResponse = {
        url: url.href, method, requestedAt, status: response.status,
        contentType: response.headers.get('content-type') ?? '',
        location: response.headers.get('location'), bytes: body.length,
        sha256: createHash('sha256').update(body).digest('hex'),
        blocked: isBlocked(response.status, body.toString('utf8')) ||
          /login|signin|checkout|payment|captcha/i.test(response.headers.get('location') ?? ''),
      };
      await writeFile(prefix + '.bin', body);
      await writeFile(prefix + '.json', JSON.stringify(metadata, null, 2) + '\n');
      const pdfRefused = response.status !== 200 || metadata.blocked || !body.subarray(0, 5).equals(Buffer.from('%PDF-'));
      if (pdfRefused) await writeFile(join(this.cacheDir, 'PDF-STOP.json'), JSON.stringify(metadata, null, 2) + '\n');
      return { metadata, body, cached: false };
    } finally {
      this.lastFinished = Date.now();
      this.busy = false;
    }
  }
}
