// Synthetic only. These labels and amounts are not agency data.
import type { PdfTextItem, PdfRectangle } from '../../src/pdf-text.ts';
import type { MappedChart } from '../../src/database.ts';

export const acrlText = [
  'SYNTHETIC ATLANTIC CITY RAIL LINE', 'Fares To/From\tChild', 'Example Origin\tAdult\tSr/Dis\tSchool',
  'and\tOne Way\tOne Way\tWeekly\tFlexPass\tMonthly\tMonthly',
  'Example Near\t1.23\t0.45\t12.30\t24.60\t36.90\t27.50',
  'Example Far\t2.34\t0.67\t23.40\t46.80\t70.20\t52.50',
];
const item = (x: number, y: number, text: string): PdfTextItem => ({ page: 1, x, y, text });
export const hubItems = [
  item(500, 10, 'FARES TO / FROM HOBOKEN TERMINAL'), item(155, 20, 'ADULT'),
  item(119, 30, 'ZONE'), item(160, 30, 'OW'),
  item(125, 60, '2'), item(159, 60, '2.34'), item(525, 50, 'Example Far'),
  item(125, 90, '1'), item(159, 90, '1.23'), item(525, 85, 'Example Near'),
  item(250, 110, 'EXCEPTIONS TO ABOVE'),
  item(125, 120, '2\t2.01\t0.60\t4.02\t1.20\t20.10\t18.00\t34.17\t60.00\t45.00\tExample Far'),
];
export const hubRectangles: PdfRectangle[] = [40, 80, 100].map(y => ({ page: 1, x: 110, y, right: 148, bottom: y + 0.5 }));
export const syntheticChart: MappedChart = {
  title: 'Hoboken Station', url: 'https://synthetic.invalid/chart.pdf', titleText: 'Synthetic Fares To/From', dateText: null,
  symmetric: true, continuationText: '& continuing to PENN STATION NEWARK via WATERFRONT CONNECTION',
  metadata: { url: 'https://synthetic.invalid/chart.pdf', method: 'GET', requestedAt: '2000-01-01T00:00:00.000Z',
    status: 200, contentType: 'application/pdf', location: null, bytes: 0, sha256: 'synthetic', blocked: false },
  rows: [
    { origin: 'Hoboken', station: 'Example Far', originIds: ['njt-rail:63'], stationIds: ['njt-rail:synthetic'], cents: 234,
      section: 'main', zone: 2, y: 50, reason: null, mappingReason: null },
    { origin: 'Hoboken', station: 'Example Far', originIds: ['njt-rail:63'], stationIds: ['njt-rail:synthetic'], cents: 201,
      section: 'exception', zone: 2, y: 120, reason: null, mappingReason: null },
    { origin: 'Hoboken', station: 'Unknown', originIds: ['njt-rail:63'], stationIds: ['njt-rail:unknown'], cents: null,
      section: 'main', zone: null, y: 50, reason: 'Synthetic absent price', mappingReason: null },
  ],
};
export const syntheticConflictingChart: MappedChart = {
  ...syntheticChart, title: 'Newark Penn Station', continuationText: null,
  rows: [{ ...syntheticChart.rows[0]!, origin: 'Newark Penn Station', originIds: ['njt-rail:112'], cents: 303 }],
};

/** Tiny textual PDF with a font CMap and widths, not a real agency PDF. */
export const syntheticPdf = Buffer.from(`%PDF-1.4
1 0 obj << /Type /Page /Contents [ 2 0 R ] /Resources 3 0 R >> endobj
2 0 obj << /Length 80 >>
stream
BT /F1 10 Tf 1 0 0 -1 100 20 Tm [<0001>-2500<0002>] TJ ET
endstream
endobj
3 0 obj << /Font << /F1 4 0 R >> >> endobj
4 0 obj << /ToUnicode 5 0 R /W 6 0 R >> endobj
5 0 obj << /Length 100 >>
stream
begincmap 2 beginbfchar <0001> <0041> <0002> <0042> endbfchar endcmap
endstream
endobj
6 0 obj [ 1 2 500 ] endobj
`.replace('/Length 80', '/Length ' + Buffer.byteLength('BT /F1 10 Tf 1 0 0 -1 100 20 Tm [<0001>-2500<0002>] TJ ET\n'))
  .replace('/Length 100', '/Length ' + Buffer.byteLength('begincmap 2 beginbfchar <0001> <0041> <0002> <0042> endbfchar endcmap\n')));
