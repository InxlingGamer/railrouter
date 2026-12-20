export interface FareDocument { title: string; url: string }
const DOCUMENTS = ['Hoboken Station', 'Newark Penn Station', 'New York Penn Station', 'Atlantic City Rail Line'];
export const AUTHORIZED_PDFS: readonly FareDocument[] = DOCUMENTS.map(title => ({
  title, url: `https://content.njtransit.com/sites/default/files/marketing/website/pdf/Fares/${encodeURIComponent(title)}.pdf`,
}));

/** Extract only the four rail charts from the successful adjusted-fares response. */
export function parseFareDocuments(html: string): FareDocument[] {
  const urls = new Set([...html.matchAll(/href="([^"]+)"/g)].map(match => match[1] ?? ''));
  const result: FareDocument[] = [];
  for (const title of DOCUMENTS) {
    for (const value of urls) {
      let url: URL;
      try { url = new URL(value); } catch { continue; }
      if (url.protocol !== 'https:' || url.hostname !== 'content.njtransit.com') continue;
      if (decodeURIComponent(url.pathname).endsWith('/Fares/' + title + '.pdf')) result.push({ title, url: url.href });
    }
  }
  return result;
}
