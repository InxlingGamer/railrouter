import type { Station } from '../../src/mapping.ts';
export const origin: Station = { id: 'njt-rail:200', name: 'Example Station', lat: 40, lon: -74, code: 'EX' };
export const samePlace: Station = { id: '900', name: 'EXAMPLE', lat: 40, lon: -74, code: '95900' };
export const wrongNumericId: Station = { id: '200', name: 'Elsewhere', lat: 41, lon: -73 };
export const chartHtml = '<a href="https://content.njtransit.com/sites/default/files/marketing/website/pdf/Fares/Hoboken%20Station.pdf">Rail</a>' +
  '<a href="https://content.njtransit.com/sites/default/files/marketing/website/pdf/Fares/Hoboken%20Station.pdf">Duplicate</a>' +
  '<a href="https://content.njtransit.com/sites/default/files/marketing/website/pdf/Fares/HBLR.pdf">Light rail</a>' +
  '<a href="https://evil.example/Fares/New%20York%20Penn%20Station.pdf">Untrusted</a>' +
  '<a href="/not-an-absolute-link">Other</a>';
export const challengeHtml = '<html><title>Attention Required</title><p>Verify you are human</p></html>';
