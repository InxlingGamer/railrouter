export const OFFLINE_DAYS_BACK = 2;
export const OFFLINE_DAYS_AHEAD = 3;

export interface OfflineManifest {
  generation: string;
  network: string;
  stations?: string;
  rules?: string;
  /** Saved with the generation, but optional: searching offline works without fares. */
  fares?: string;
  geometry?: Record<string, { file: string }>;
  days: Record<string, Record<string, { file: string; sha256?: string }>>;
}

export interface SavedFile { url: string; sha256?: string }

/** Only successful, verified cache writes count toward promotion of the offline manifest. */
export function generationComplete(files: readonly SavedFile[], savedUrls: ReadonlySet<string>): boolean {
  return files.every((file) => savedUrls.has(file.url));
}

export function nyDate(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(ms);
  return ["year", "month", "day"].map((type) => parts.find((p) => p.type === type)!.value).join("");
}

export function addDays(yyyymmdd: string, n: number): string {
  const day = new Date(Date.UTC(Number(yyyymmdd.slice(0, 4)), Number(yyyymmdd.slice(4, 6)) - 1, Number(yyyymmdd.slice(6, 8))));
  day.setUTCDate(day.getUTCDate() + n);
  return day.toISOString().slice(0, 10).replaceAll("-", "");
}

export function classify(url: URL, origin: string, mode: RequestMode):
  "navigate" | "shell" | "data-manifest" | "data-root" | "data-gen" | "vendor" | "passthrough" {
  if (url.origin !== origin) return "passthrough";
  if (mode === "navigate") return "navigate";
  const path = url.pathname;
  if (path === "/data/manifest.json") return "data-manifest";
  if (path === "/data/rules.json") return "data-root";
  if (/^\/data\/[^/]+\/.+/.test(path)) return "data-gen";
  if (path.startsWith("/vendor/")) return "vendor";
  if (path.startsWith("/_next/static/") || path.startsWith("/icons/") || path === "/icon.svg" || path === "/manifest.webmanifest") return "shell";
  return "passthrough";
}

function sharedFiles(manifest: OfflineManifest): string[] {
  return [manifest.network, manifest.stations, manifest.rules].filter((file): file is string => file !== undefined);
}

export function generationFiles(manifest: OfflineManifest, todayNy: string): SavedFile[] {
  const files: SavedFile[] = [...sharedFiles(manifest), ...(manifest.fares ? [manifest.fares] : []), ...Object.values(manifest.geometry ?? {}).map((g) => g.file)]
    .map((file) => ({ url: `/data/${file}` }));
  const first = addDays(todayNy, -OFFLINE_DAYS_BACK);
  const last = addDays(todayNy, OFFLINE_DAYS_AHEAD);
  for (const date of Object.keys(manifest.days).sort()) {
    if (date >= first && date <= last) {
      for (const file of Object.values(manifest.days[date]!)) {
        files.push({ url: `/data/${file.file}`, ...(file.sha256 === undefined ? {} : { sha256: file.sha256 }) });
      }
    }
  }
  return [...new Map(files.map((file) => [file.url, file])).values()];
}

export function savedSearchDates(manifest: OfflineManifest, cachedUrls: Set<string>): string[] {
  if (!sharedFiles(manifest).every((file) => cachedUrls.has(`/data/${file}`))) return [];
  return Object.keys(manifest.days).sort().filter((date) => {
    for (let offset = -2; offset <= 1; offset++) {
      const day = manifest.days[addDays(date, offset)];
      if (day && !Object.values(day).every((file) => cachedUrls.has(`/data/${file.file}`))) return false;
    }
    return true;
  });
}

export function shellsToKeep(previousOrder: string[], current: string): string[] {
  return [...new Set([current, ...previousOrder])].slice(0, 2);
}

export function generationsToKeep(previousOrder: string[], current: string): string[] {
  return shellsToKeep(previousOrder, current);
}
