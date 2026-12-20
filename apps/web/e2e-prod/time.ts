export const TIME_ZONE = 'America/New_York';

export function nyDate(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(ms);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(date: string, count: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + count)).toISOString().slice(0, 10);
}

export function nextDate(today: string, weekend: boolean): string {
  // Always future, so all daytime scenarios exercise upcoming service.
  for (let offset = 1; offset <= 7; offset++) {
    const date = addDays(today, offset);
    const day = new Date(`${date}T12:00:00Z`).getUTCDay();
    if ((day === 0 || day === 6) === weekend) return date;
  }
  throw new Error('No matching calendar day');
}

/** Independent Intl conversion, including both occurrences of the fall-back hour. */
export function wallCandidates(date: string, minute: number, zone?: string): number[] {
  const naive = Date.parse(`${date}T00:00:00Z`) + minute * 60_000;
  const candidates: number[] = [];
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
  });
  for (const offset of [4, 5]) {
    const ms = naive + offset * 3600_000;
    const parts = fmt.formatToParts(ms);
    const get = (type: string) => parts.find((p) => p.type === type)!.value;
    if (nyDate(ms) === date && Number(get('hour')) * 60 + Number(get('minute')) === minute &&
        (!zone || get('timeZoneName') === zone)) candidates.push(ms);
  }
  return candidates.sort((a, b) => a - b);
}

export interface Clock { text: string; minute: number; zone?: string }

export function clocks(text: string): Clock[] {
  return [...text.matchAll(/(\d{1,2}):(\d{2})\s*([AP]M)(?:\s*(EDT|EST))?/g)].map((m) => ({
    text: m[0], minute: (Number(m[1]) % 12 + (m[3] === 'PM' ? 12 : 0)) * 60 + Number(m[2]),
    ...(m[4] ? { zone: m[4] } : {}),
  }));
}

export function durationMinutes(text: string): number | null {
  const match = /^(?:(\d+) h(?: (\d+) min)?|(\d+) min)$/.exec(text.trim());
  return match ? Number(match[1] ?? 0) * 60 + Number(match[2] ?? match[3] ?? 0) : null;
}
