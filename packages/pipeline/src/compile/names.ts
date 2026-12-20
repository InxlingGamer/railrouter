const SMALL = new Set(["of", "and", "the", "at", "via", "to"]);
const KEEP_UPPER = new Set(["NJ", "NY", "NYC", "PATH", "WTC", "JFK", "MLK", "HBLR", "II", "LIRR"]);

/** "NEW YORK PENN STATION" → "New York Penn Station"; leaves mixed-case names alone. */
export function titleCase(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name
    .toLowerCase()
    .split(/(\s+|-|\/)/)
    .map((w, i) => {
      if (KEEP_UPPER.has(w.toUpperCase())) return w.toUpperCase();
      if (i > 0 && SMALL.has(w)) return w;
      if (/^\d+(st|nd|rd|th)$/.test(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join("");
}

/** Clean an agency stop name for display. */
export function displayStopName(feed: string, raw: string): string {
  let n = titleCase(raw.trim());
  if (feed === "njt-rail" || feed === "njt-hblr") {
    n = n
      .replace(/\s+Light Rail (Station|Sta)\.?$/i, "")
      .replace(/\s+Light Rail (Departure|Arrival)$/i, "")
      .replace(/\s+HBLR Station$/i, "")
      .replace(/\bPark-Ride\b/i, "Park & Ride")
      .replace(/\bSt\.$/, "St")
      .replace(/\.$/, "");
  }
  return n;
}

/** Clean a headsign: NJT light rail prefixes every headsign with "HBLR". */
export function displayHeadsign(feed: string, raw: string): string {
  let h = titleCase(raw.trim());
  if (feed === "njt-rail" || feed === "njt-hblr") h = h.replace(/^HBLR\s+/i, "").replace(/\s+Light Rail( Station)?$/i, "").replace(/\.$/, "");
  return h;
}
