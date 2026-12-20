import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { work, sha256, option, WALK_SPEED, WINDOW_SEC } from './common.ts';

export interface OtpLeg {
  mode: string; transitLeg: boolean; startTime: number; endTime: number; duration: number; distance: number;
  from: { name: string; stop: { gtfsId: string } | null };
  to: { name: string; stop: { gtfsId: string } | null };
  trip: { gtfsId: string } | null; route: { gtfsId: string; shortName: string; longName: string } | null;
}
export interface OtpItinerary { startTime: number; endTime: number; walkTime: number; walkDistance: number; numberOfTransfers: number; legs: OtpLeg[] }
interface Connection { edges: { node: OtpItinerary }[]; routingErrors: { code: string; description: string }[] }
const fields = `startTime endTime walkTime walkDistance numberOfTransfers legs {
  mode transitLeg startTime endTime duration distance
  from { name stop { gtfsId } } to { name stop { gtfsId } }
  trip { gtfsId } route { gtfsId shortName longName }
}`;
export class Otp {
  private constructor(private readonly endpoint: string, private readonly fingerprint: string) {}
  static async connect() {
    const endpoint = option('endpoint') ?? 'http://127.0.0.1:8080/otp/gtfs/v1';
    const url = new URL(endpoint);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.protocol !== 'http:') throw new Error('OTP endpoint must be local HTTP. This harness never sends raw feed queries to an external service.');
    const fingerprint = sha256(Buffer.concat(await Promise.all(['built.json', 'graph/router-config.json'].map((f) => readFile(join(work, f))))));
    const otp = new Otp(endpoint, fingerprint);
    const feeds = (await otp.query('{ feeds { feedId } }', false)).feeds as { feedId: string }[];
    if (feeds.map((f) => f.feedId).sort().join(',') !== 'lirr,njt-hblr,njt-rail,path,subway') throw new Error('Running OTP server does not contain exactly the five prepared rail feeds.');
    return otp;
  }
  async query(query: string, cache = true): Promise<Record<string, unknown>> {
    const key = sha256(Buffer.from(this.endpoint + this.fingerprint + query));
    const path = join(work, 'responses', `${key}.json`);
    if (cache && !process.argv.includes('--refresh')) {
      const stored = await readFile(path, 'utf8').catch(() => undefined);
      if (stored) return (JSON.parse(stored) as { data: Record<string, unknown> }).data;
    }
    const response = await fetch(this.endpoint, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query }), signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`OTP HTTP ${response.status}`);
    const payload = await response.json() as { data?: Record<string, unknown>; errors?: { message: string }[] };
    if (payload.errors?.length || !payload.data) throw new Error(`OTP GraphQL: ${payload.errors?.map((e) => e.message).join('; ') ?? 'missing data'}`);
    if (cache) {
      await mkdir(join(work, 'responses'), { recursive: true });
      await writeFile(path, JSON.stringify({ fetchedAt: new Date().toISOString(), query, ...payload }));
    }
    return payload.data;
  }
  async plan(origin: object, destination: object, atMs: number, walkOnly = false): Promise<OtpItinerary[]> {
    const modes = walkOnly ? '{ direct: [WALK], directOnly: true }' :
      '{ transitOnly: true, transit: { access: [WALK], egress: [WALK], transfer: [WALK], transit: [{mode: RAIL}, {mode: SUBWAY}, {mode: TRAM}] } }';
    const q = `{ planConnection(origin: ${gql(origin)}, destination: ${gql(destination)},
      dateTime: { earliestDeparture: ${JSON.stringify(new Date(atMs).toISOString())} },
      first: 1000, searchWindow: "PT${WINDOW_SEC}S", modes: ${modes},
      itineraryFilter: { itineraryFilterDebugProfile: LIMIT_TO_SEARCH_WINDOW },
      preferences: { street: { walk: { speed: ${WALK_SPEED} } }, transit: {
        timetable: { excludeRealTimeUpdates: true }, transfer: { slack: "PT300S", maximumTransfers: 4 }
      } }) { routingErrors { code description } edges { node { ${fields} } } } }`;
    const connection = (await this.query(q)).planConnection as Connection | null;
    if (!connection) throw new Error('OTP missing planConnection');
    const fatal = connection.routingErrors.filter((e) => !['NO_TRANSIT_CONNECTION', 'NO_TRANSIT_CONNECTION_IN_SEARCH_WINDOW', 'NO_DIRECT_MODE_CONNECTION'].includes(e.code));
    if (fatal.length) throw new Error(fatal.map((e) => `${e.code}: ${e.description}`).join('; '));
    return (connection.edges ?? []).map((e) => e.node).filter((it) => it.startTime >= atMs && it.startTime < atMs + WINDOW_SEC * 1000).sort((a, b) => a.endTime - b.endTime);
  }
}
// Serialize GraphQL input object keys without quoting them, while safely escaping all string values.
function gql(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(gql).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).map(([k, v]) => `${k}:${gql(v)}`).join(',')}}`;
  return JSON.stringify(value);
}
export const stopLocation = (id: string) => ({ location: { stopLocation: { stopLocationId: id } } });
export const coordinate = (lat: number, lon: number) => ({ location: { coordinate: { latitude: lat, longitude: lon } } });
