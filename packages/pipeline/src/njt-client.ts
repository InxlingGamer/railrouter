/**
 * Minimal NJ TRANSIT developer API client (Node side: probes, tests, tooling).
 * Read-only endpoints only. Credentials come from the environment and are never logged.
 * Tokens are valid ~24 h and minting them is rate-limited, so they are cached on disk
 * (data/raw/.njt-tokens.json, gitignored) and reused until near expiry.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { readFeedBody } from "./fetch.ts";

export type NjtApi = "rail" | "railgtfs" | "busdv" | "busgtfs";

const ENDPOINTS: Record<NjtApi, { base: string; token: string; tokenField: string }> = {
  rail: { base: "https://raildata.njtransit.com/api/TrainData", token: "getToken", tokenField: "UserToken" },
  railgtfs: { base: "https://raildata.njtransit.com/api/GTFSRT", token: "getToken", tokenField: "UserToken" },
  busdv: { base: "https://pcsdata.njtransit.com/api/BUSDV2", token: "authenticateUser", tokenField: "UserToken" },
  busgtfs: { base: "https://pcsdata.njtransit.com/api/GTFSG2", token: "authenticateUser", tokenField: "UserToken" },
};

/** Only these endpoints may ever be called (the bus host also exposes operator write APIs). */
const READ_ONLY = new Set([
  "rail/getStationList", "rail/getStationMSG", "rail/getTrainSchedule", "rail/getTrainSchedule19Rec", "rail/getTrainStopList", "rail/getVehicleData",
  "railgtfs/getTripUpdates", "railgtfs/getAlerts", "railgtfs/getVehiclePositions", "railgtfs/getGTFS",
  "busdv/getLocations", "busdv/getBusDV", "busdv/getStops", "busdv/getTripStops", "busdv/getBusRoutes",
  "busgtfs/getTripUpdates", "busgtfs/getAlerts", "busgtfs/getVehiclePositions", "busgtfs/getGTFS",
]);

const TOKEN_TTL_MS = 20 * 3600_000;

export class NjtClient {
  private tokens: Partial<Record<NjtApi, { token: string; at: number }>> = {};
  private loaded = false;

  constructor(
    private readonly username: string,
    private readonly password: string,
    private readonly cacheFile: string,
  ) {
    if (!username || !password) throw new Error("NJT_USERNAME / NJT_PASSWORD are not set");
  }

  private async loadCache() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      this.tokens = JSON.parse(await readFile(this.cacheFile, "utf8"));
    } catch {
      this.tokens = {};
    }
  }

  private async token(api: NjtApi): Promise<string> {
    await this.loadCache();
    const cached = this.tokens[api];
    if (cached && Date.now() - cached.at < TOKEN_TTL_MS) return cached.token;
    const e = ENDPOINTS[api];
    const form = new FormData();
    form.set("username", this.username);
    form.set("password", this.password);
    const res = await fetch(`${e.base}/${e.token}`, { method: "POST", body: form, signal: AbortSignal.timeout(20_000) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${api} token: HTTP ${res.status} ${text.slice(0, 200).replace(this.password, "***")}`);
    let token: string | undefined;
    try {
      const j = JSON.parse(text) as Record<string, unknown>;
      token = (j[e.tokenField] ?? j.userToken ?? j.token) as string | undefined;
      if (j.Authenticated === "False" || j.Authenticated === false) throw new Error(`${api} token: not authenticated (${String(j.errorMessage ?? "").slice(0, 120)})`);
    } catch (err) {
      if (err instanceof SyntaxError) throw new Error(`${api} token: unexpected response ${text.slice(0, 120)}`);
      throw err;
    }
    if (!token) throw new Error(`${api} token: response had no token field (keys: ${Object.keys(JSON.parse(text)).join(",")})`);
    this.tokens[api] = { token, at: Date.now() };
    await mkdir(dirname(this.cacheFile), { recursive: true });
    await writeFile(this.cacheFile, JSON.stringify(this.tokens));
    return token;
  }

  /** POST a read-only endpoint with multipart form fields; returns raw bytes and content type. */
  async call(api: NjtApi, endpoint: string, fields: Record<string, string> = {}): Promise<{ status: number; type: string; body: Uint8Array }> {
    if (!READ_ONLY.has(`${api}/${endpoint}`)) throw new Error(`Refusing to call non-allow-listed NJT endpoint ${api}/${endpoint}`);
    const form = new FormData();
    form.set("token", await this.token(api));
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    const res = await fetch(`${ENDPOINTS[api].base}/${endpoint}`, { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
    const body = endpoint === "getGTFS" ? await readFeedBody(res) : new Uint8Array(await res.arrayBuffer());
    return { status: res.status, type: res.headers.get("content-type") ?? "", body };
  }

  async json<T = unknown>(api: NjtApi, endpoint: string, fields: Record<string, string> = {}): Promise<T> {
    const r = await this.call(api, endpoint, fields);
    const text = new TextDecoder().decode(r.body);
    if (r.status !== 200) throw new Error(`${api}/${endpoint}: HTTP ${r.status} ${text.slice(0, 200)}`);
    return JSON.parse(text) as T;
  }
}

/** Read KEY=value pairs from a dotenv-style file (no interpolation). */
export async function readEnvFile(path: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    for (const line of (await readFile(path, "utf8")).split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m) out[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch {
    /* missing file */
  }
  return out;
}
