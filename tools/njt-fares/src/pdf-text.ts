import { inflateSync } from 'node:zlib';

export interface PdfTextItem { page: number; x: number; y: number; text: string }
export interface PdfRectangle { page: number; x: number; y: number; right: number; bottom: number }

/** Narrow, fail-closed reader for the four observed NJT charts, not a general PDF library. */
export function extractPdfLayout(bytes: Buffer): { items: PdfTextItem[]; rectangles: PdfRectangle[] } {
  const input = bytes.toString('latin1');
  if (!input.startsWith('%PDF-') || /\/Encrypt\b|\/ObjStm\b/.test(input)) throw new Error('Unsupported PDF structure');
  const objects = new Map([...input.matchAll(/(\d+) 0 obj\b([\s\S]*?)endobj/g)].map(m => [Number(m[1]), m[2] ?? '']));
  const object = (id: number) => {
    const value = objects.get(id);
    if (value === undefined) throw new Error(`Missing PDF object ${id}`);
    return value;
  };
  const stream = (id: number) => {
    const value = object(id);
    const start = /stream\r?\n/.exec(value);
    const length = /\/Length\s+(\d+)\s*(?:(\d+)\s+R)?/.exec(value);
    if (!start || !length) throw new Error(`Missing stream/length ${id}`);
    const size = length[2] === undefined ? Number(length[1]) : Number(object(Number(length[1])).trim());
    const raw = Buffer.from(value.slice(start.index + start[0].length, start.index + start[0].length + size), 'latin1');
    if (raw.length !== size) throw new Error(`Truncated stream ${id}`);
    const filter = /\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(value)?.[1];
    if (filter && filter !== '/FlateDecode') throw new Error(`Unsupported filter ${filter}`);
    return (filter ? inflateSync(raw) : raw).toString('latin1');
  };
  const fontMaps = new Map<number, Map<string, string>>();
  const fontWidths = new Map<number, Map<number, number>>();
  for (const [id, value] of objects) {
    const unicode = /\/ToUnicode\s+(\d+) 0 R/.exec(value);
    if (!unicode) continue;
    const cmap = stream(Number(unicode[1]));
    if (!/begincmap/.test(cmap) || /beginbfrange/.test(cmap)) throw new Error('Unsupported CMap');
    const map = new Map<string, string>();
    for (const section of cmap.matchAll(/(\d+) beginbfchar([\s\S]*?)endbfchar/g)) {
      const chars = [...(section[2] ?? '').matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)];
      if (chars.length !== Number(section[1])) throw new Error('Incomplete CMap');
      for (const c of chars) {
        if (c[1]?.length !== 4 || !c[2] || c[2].length % 4) throw new Error('Unsupported CMap character');
        map.set(c[1].toUpperCase(), (c[2].match(/.{4}/g) ?? []).map(hex => String.fromCharCode(parseInt(hex, 16))).join(''));
      }
    }
    if (!map.size) throw new Error('Empty CMap');
    fontMaps.set(id, map);
    const widthsId = /\/W\s+(\d+) 0 R/.exec(value)?.[1];
    if (!widthsId) throw new Error('Missing font widths');
    const widthTokens = object(Number(widthsId)).replace(/^\s*\[|\]\s*$/g, '').trim().split(/\s+/).map(Number);
    if (widthTokens.length % 3 || widthTokens.some(n => !Number.isFinite(n))) throw new Error('Unsupported font widths');
    const widths = new Map<number, number>();
    for (let i = 0; i < widthTokens.length; i += 3) {
      const first = widthTokens[i], last = widthTokens[i + 1], width = widthTokens[i + 2];
      if (first === undefined || last === undefined || width === undefined || last < first) throw new Error('Invalid width range');
      for (let glyph = first; glyph <= last; glyph++) widths.set(glyph, width);
    }
    fontWidths.set(id, widths);
  }
  const items: PdfTextItem[] = [];
  const rectangles: PdfRectangle[] = [];
  let page = 0;
  for (const value of objects.values()) {
    if (!/\/Type\s*\/Page\b/.test(value)) continue;
    page++;
    const resourcesId = /\/Resources\s+(\d+) 0 R/.exec(value)?.[1];
    if (!resourcesId) throw new Error('Missing page resources');
    const resources = object(Number(resourcesId));
    const fonts = new Map([...resources.matchAll(/\/(F\d+)\s+(\d+) 0 R/g)].map(m => [m[1] ?? '', Number(m[2])]));
    const contents = /\/Contents\s*\[([^\]]+)\]/.exec(value)?.[1];
    if (!contents) throw new Error('Unsupported page contents');
    const content = [...contents.matchAll(/(\d+) 0 R/g)].map(m => stream(Number(m[1]))).join('\n');
    for (const m of content.matchAll(/([-\d.]+) ([-\d.]+) m\s+([-\d.]+) ([-\d.]+) l\s+([-\d.]+) ([-\d.]+) l\s+([-\d.]+) ([-\d.]+) l\s+h/g)) {
      const [x, y, right, y2, right2, bottom, x2, bottom2] = m.slice(1).map(Number);
      if (x === undefined || y === undefined || right === undefined || bottom === undefined) throw new Error('Incomplete rectangle');
      if (y === y2 && right === right2 && x === x2 && bottom === bottom2) rectangles.push({ page, x, y, right, bottom });
    }
    for (const block of content.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
      const text = block[1] ?? '';
      const fontMatch = /\/(F\d+)\s+([\d.]+)\s+Tf/.exec(text);
      const font = fontMatch?.[1];
      const matrix = /([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+Tm/.exec(text);
      const shows = [...text.matchAll(/\[([^\]]+)\]\s*TJ/g)];
      if (!font || !matrix || shows.length !== 1 || /\bTj\b|\bTd\b|\bTD\b/.test(text)) throw new Error('Unsupported text operators');
      const fontId = fonts.get(font);
      const map = fontId === undefined ? undefined : fontMaps.get(fontId);
      const widths = fontId === undefined ? undefined : fontWidths.get(fontId);
      if (!map || !widths) throw new Error(`Missing CMap/widths for ${font}`);
      const fontSize = Number(fontMatch?.[2]);
      if (Number(matrix[1]) !== 1 || Number(matrix[2]) !== 0 || Number(matrix[3]) !== 0 || Number(matrix[4]) !== -1) throw new Error('Unsupported text matrix');
      let x = Number(matrix[5]), startX = x;
      let decoded = '';
      const flush = () => { if (decoded) items.push({ page, x: startX, y: Number(matrix[6]), text: decoded }); decoded = ''; };
      for (const token of (shows[0]?.[1] ?? '').matchAll(/<([0-9A-Fa-f]+)>|(-?[\d.]+)/g)) {
        if (token[1]) {
          if (token[1].length % 4) throw new Error('Malformed glyph sequence');
          for (const hex of token[1].match(/.{4}/g) ?? []) {
            const character = map.get(hex.toUpperCase());
            if (character === undefined) throw new Error(`Unmapped glyph ${hex}`);
            const width = widths.get(parseInt(hex, 16));
            if (width === undefined) throw new Error(`Missing width for glyph ${hex}`);
            decoded += character;
            x += fontSize * width / 1000;
          }
        } else {
          const adjustment = Number(token[2]);
          if (adjustment < -1000) flush();
          x -= fontSize * adjustment / 1000;
          if (adjustment < -1000) startX = x;
        }
      }
      flush();
    }
  }
  if (!items.length) throw new Error('No PDF text extracted');
  return { items, rectangles };
}

export function extractPdfText(bytes: Buffer): PdfTextItem[] { return extractPdfLayout(bytes).items; }

export function textLines(items: readonly PdfTextItem[]): string[] {
  const lines: { page: number; y: number; items: PdfTextItem[] }[] = [];
  for (const item of [...items].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x)) {
    let row = lines.find(line => line.page === item.page && Math.abs(line.y - item.y) < 0.2);
    if (!row) { row = { page: item.page, y: item.y, items: [] }; lines.push(row); }
    row.items.push(item);
  }
  return lines.map(line => line.items.sort((a, b) => a.x - b.x).map(item => item.text).join('\t'));
}
