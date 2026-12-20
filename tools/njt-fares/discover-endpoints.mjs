import { request, links } from './survey.mjs';
const urls = new Set();
for (const p of ['train-to', 'trip-planner-to']) {
  const r = await request(`https://www.njtransit.com/${p}`);
  for (const url of links(r.body, r.metadata.url).filter(u => /_nuxt.*\.js$/.test(u))) urls.add(url);
}
for (const url of urls) {
  const r = await request(url);
  console.log(JSON.stringify({ ...r.metadata, key: r.key, cached: r.cached }));
  if (r.metadata.blocked) break;
}
