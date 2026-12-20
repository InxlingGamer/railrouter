/** Local stand-in for the Cloudflare Worker relay (same handler), for development on port 8787. */
import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { handle } from "../../../apps/edge/src/relay.ts";

/** NJT credentials for local development come from the gitignored .env.local (never logged). */
function readEnvLocal(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (const line of readFileSync(new URL("../../../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m) out[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch {
    /* no .env.local: NJT feeds report 503 */
  }
  return out;
}

const store = new Map<string, { res: Response; expires: number }>();
const cache = {
  match: async (req: Request) => {
    const hit = store.get(req.url);
    return hit && hit.expires > Date.now() ? hit.res.clone() : undefined;
  },
  put: async (req: Request, res: Response) => {
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 0);
    store.set(req.url, { res: res.clone(), expires: Date.now() + maxAge * 1000 });
  },
};
const local = readEnvLocal();

/**
 * NJT allows ~10 logins per API per day, shared with the deployed relay and the pipeline CLIs. The dev
 * relay therefore reuses the pipeline's cached tokens (data/raw/.njt-tokens.json, gitignored) and only
 * logs in itself when DEV_RELAY_ALLOW_LOGIN=1 (then the new token is saved back to that file).
 */
const tokenFile = new URL("../../../data/raw/.njt-tokens.json", import.meta.url);
const TOKEN_MAX_AGE_MS = 20 * 3600_000;
const locks = new Map<string, string>();
const readTokens = (): Record<string, { token: string; at: number }> => {
  try {
    return JSON.parse(readFileSync(tokenFile, "utf8"));
  } catch {
    return {};
  }
};
const tokenStore = {
  get: async (key: string) => {
    const api = /^njt-token-([a-z]+)$/.exec(key)?.[1];
    if (!api) return locks.get(key) ?? null;
    const t = readTokens()[api];
    return t && Date.now() - t.at < TOKEN_MAX_AGE_MS ? t.token : null;
  },
  put: async (key: string, value: string) => {
    const api = /^njt-token-([a-z]+)$/.exec(key)?.[1];
    if (!api) return void locks.set(key, value);
    writeFileSync(tokenFile, JSON.stringify({ ...readTokens(), [api]: { token: value, at: Date.now() } }));
  },
  // The relay only deletes its login-failure records (in memory here), never tokens.
  delete: async (key: string) => void locks.delete(key),
};
const allowLogin = process.env.DEV_RELAY_ALLOW_LOGIN === "1";
const env = {
  ALLOWED_ORIGINS: "http://localhost:3000",
  NJT_TOKENS: tokenStore,
  // Without credentials a missing token yields "login unavailable" instead of a real login.
  ...(allowLogin && local.NJT_USERNAME && local.NJT_PASSWORD ? { NJT_USERNAME: local.NJT_USERNAME, NJT_PASSWORD: local.NJT_PASSWORD } : {}),
};
const port = Number(process.env.PORT ?? 8787);

createServer(async (req, res) => {
  const request = new Request(`http://localhost:${port}${req.url}`, { method: req.method ?? "GET", headers: req.headers as Record<string, string> });
  const response = await handle(request, env, { fetch, cache, now: () => Date.now() });
  const headers: Record<string, string> = {};
  response.headers.forEach((v, k) => (headers[k] = v));
  res.writeHead(response.status, headers);
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`dev relay on http://localhost:${port}/rt?feeds=lirr,path`));
