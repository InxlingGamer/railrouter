import { PublicClient } from './client.ts';
import { AUTHORIZED_PDFS } from './parser.ts';

const client = new PublicClient();
for (const pdf of AUTHORIZED_PDFS) {
  const response = await client.request({ url: pdf.url });
  console.log(JSON.stringify({ title: pdf.title, ...response.metadata, cached: response.cached }));
  if (response.metadata.status !== 200 || response.metadata.blocked ||
      !response.body.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    throw new Error('PDF download refused or invalid; stopped without further requests');
  }
}
