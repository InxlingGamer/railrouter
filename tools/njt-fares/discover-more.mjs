import { request, links } from './survey.mjs';
const urls = new Set();
for (const p of ['board-meeting-minutes', 'board', 'board/agenda/final_agenda', 'hearing']) {
  const r = await request(`https://www.njtransit.com/${p}`);
  for (const u of links(r.body, r.metadata.url)) {
    if (/\.pdf$/.test(u) && (/2026.*\.pdf$/.test(u) && !/Annual|FACTS/.test(u) || /FY25_FA|Feedback/.test(u))) urls.add(u);
  }
}
const q = '{ getTrainScheduleStationsRailForSchedules { title stationCode } getTrainSchedulesCurrentRail { line pdf } getTrainSchedulesWeekendRail { line pdf } }';
const r = await request('https://www.njtransit.com/api/graphql/graphql', q);
for (const list of ['getTrainSchedulesCurrentRail', 'getTrainSchedulesWeekendRail']) {
  for (const item of JSON.parse(r.body).data[list]) urls.add(item.pdf);
}
for (const u of urls) {
  const r = await request(u);
  console.log(JSON.stringify({ ...r.metadata, key: r.key, cached: r.cached }));
  if (r.metadata.blocked) break;
}
for (const u of ['https://www.njtransit.com/fares', 'https://www.njtransit.com/tickets',
  'https://www.njtransit.com/our-agency/office-civil-rights',
  'https://www.njtransit.com/about/legal-notices',
  'https://data.nj.gov/api/search/views.json?q=NJ%20TRANSIT',
  'https://data.nj.gov/browse?q=rail%20fare',
  'https://www.njtransit.com/press-releases']) {
  const r = await request(u);
  console.log(JSON.stringify({ ...r.metadata, key: r.key, cached: r.cached }));
  if (r.metadata.blocked) break;
}
