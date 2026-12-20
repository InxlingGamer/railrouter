import { request, links } from './survey.mjs';
const page = await request('https://www.njtransit.com/schedules/printable');
const docs = links(page.body, page.metadata.url).filter(u => /\.pdf$/i.test(u) && !/AnnualReport|FACTS/.test(u));
for (const url of docs) {
  const r = await request(url);
  console.log(JSON.stringify({ ...r.metadata, key: r.key, cached: r.cached }));
  if (r.metadata.blocked) break;
}
