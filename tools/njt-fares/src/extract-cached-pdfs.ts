import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { AUTHORIZED_PDFS } from './parser.ts';
import { extractPdfLayout, textLines } from './pdf-text.ts';

for (const pdf of AUTHORIZED_PDFS) {
  const key = createHash('sha256').update(JSON.stringify({ url: pdf.url })).digest('hex');
  const bytes = await readFile(`data/njt-fares/${key}.bin`);
  const metadata = JSON.parse(await readFile(`data/njt-fares/${key}.json`, 'utf8')) as { status: number; sha256: string };
  if (metadata.status !== 200 || metadata.sha256 !== createHash('sha256').update(bytes).digest('hex')) throw new Error('Invalid cached PDF');
  const { items, rectangles } = extractPdfLayout(bytes);
  await writeFile(`data/njt-fares/${key}.layout.json`, JSON.stringify({ items, rectangles }, null, 2) + '\n');
  await writeFile(`data/njt-fares/${key}.text.json`, JSON.stringify(items, null, 2) + '\n');
  await writeFile(`data/njt-fares/${key}.txt`, textLines(items).join('\n') + '\n');
  console.log(pdf.title, items.length, 'text items');
}
