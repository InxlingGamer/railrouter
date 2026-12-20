import type { AgencyId } from "@railrouter/core";

export interface StationRoute {
  id: string;
  name: string;
  color: string;
  text: string;
  agency: AgencyId;
}

export interface Station {
  id: string;
  name: string;
  locality: string;
  aliases: string[];
  /** Ids from before stations were merged (old favorites, pins, links). */
  formerIds?: string[];
  agencies: AgencyId[];
  lat: number;
  lon: number;
  stops: string[];
  routes: StationRoute[];
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\bstreet\b/g, "st")
    .replace(/\bavenue\b/g, "av")
    .replace(/\bave\b/g, "av")
    .replace(/\bsquare\b/g, "sq")
    .replace(/\bstation\b/g, "")
    .replace(/[–—\-/.,()&']/g, " ")
    .replace(/\s+/g, " ")
    .trim();

interface Indexed {
  station: Station;
  keys: string[];
  words: string[];
}

/** In-memory station search: exact > prefix > word-prefix > substring > subsequence, with boosts. */
export class StationIndex {
  private readonly items: Indexed[];
  readonly byId: Map<string, Station>;

  constructor(stations: Station[]) {
    this.byId = new Map(stations.map((s) => [s.id, s]));
    for (const s of stations) for (const old of s.formerIds ?? []) if (!this.byId.has(old)) this.byId.set(old, s);
    this.items = stations.map((station) => {
      const keys = [station.name, ...station.aliases].map(norm).filter(Boolean);
      return { station, keys, words: [...new Set(keys.flatMap((k) => k.split(" ")))] };
    });
  }

  search(query: string, boost: (id: string) => number = () => 0, limit = 8): Station[] {
    const q = norm(query);
    if (!q) return [];
    const qWords = q.split(" ");
    const scored: { s: Station; score: number }[] = [];
    for (const it of this.items) {
      let score = 0;
      for (const k of it.keys) {
        if (k === q) score = Math.max(score, 100);
        else if (k.startsWith(q)) score = Math.max(score, 80);
        else if (k.includes(q)) score = Math.max(score, 45);
      }
      if (score < 60 && qWords.every((w) => it.words.some((x) => x.startsWith(w)))) score = Math.max(score, 60);
      if (score === 0 && q.length >= 4 && it.keys.some((k) => k[0] === q[0] && isSubsequence(q.replace(/ /g, ""), k.replace(/ /g, "")))) score = 15;
      if (score === 0) continue;
      // Multi-agency hubs and curated stations are more likely what people mean.
      score += Math.min(it.station.agencies.length, 3) * 2 + (it.station.aliases.length ? 3 : 0) + boost(it.station.id);
      scored.push({ s: it.station, score });
    }
    scored.sort((a, b) => b.score - a.score || a.s.name.length - b.s.name.length || a.s.name.localeCompare(b.s.name));
    return scored.slice(0, limit).map((x) => x.s);
  }
}

function isSubsequence(needle: string, hay: string): boolean {
  let i = 0;
  for (const ch of hay) if (ch === needle[i]) i++;
  return i === needle.length;
}

export const AGENCY_LABEL: Record<AgencyId, string> = {
  "njt-rail": "NJ Transit",
  "njt-hblr": "Light Rail",
  path: "PATH",
  lirr: "LIRR",
  subway: "Subway",
};
