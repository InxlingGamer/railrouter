import { parse } from "csv-parse";
import yauzl from "yauzl";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export type CsvRow = Record<string, string>;

// Measured 2026-10-12: largest entry is subway stop_times.txt (134,310,302
// bytes); largest CSV is NJT bus shapes.txt (3,347,650 rows). These ceilings
// provide roughly 4x or more headroom, including HBLR's 2,322,300 stop-time rows.
export const MAX_GTFS_ENTRY_BYTES = 512 * 1024 * 1024;
export const MAX_GTFS_CSV_RECORDS = 16_000_000;
const REQUIRED_TABLES = ["routes.txt", "trips.txt", "stops.txt", "stop_times.txt"] as const;

export interface GtfsLimits {
  maxEntryBytes: number;
  maxCsvRecords: number;
}

/** Read-only view over a GTFS zip that streams individual files as CSV rows. */
export class GtfsZip {
  private constructor(
    private readonly zip: yauzl.ZipFile,
    private readonly entries: Map<string, yauzl.Entry>,
    private readonly limits: GtfsLimits,
  ) {}

  /** `feed: true` = an agency feed for the timetable build: the passenger tables must be present. */
  static async open(path: string, options: Partial<GtfsLimits> & { feed?: boolean } = {}): Promise<GtfsZip> {
    const { feed = false, ...limits } = options;
    const ceilings = { maxEntryBytes: MAX_GTFS_ENTRY_BYTES, maxCsvRecords: MAX_GTFS_CSV_RECORDS, ...limits };
    for (const value of Object.values(ceilings)) if (!Number.isSafeInteger(value) || value <= 0) throw new Error("Invalid GTFS size limit");
    const zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
      yauzl.open(path, { lazyEntries: true, autoClose: false }, (err, z) => (err || !z ? reject(err) : resolve(z))),
    );
    const entries = new Map<string, yauzl.Entry>();
    try {
      await new Promise<void>((resolve, reject) => {
        zip.on("entry", (entry: yauzl.Entry) => {
          if (entry.uncompressedSize > ceilings.maxEntryBytes) {
            reject(new Error(`${entry.fileName}: uncompressed size exceeds ${ceilings.maxEntryBytes} byte limit`));
            return;
          }
          // Some agencies nest files in a folder; key by basename.
          const name = entry.fileName.split("/").pop() ?? entry.fileName;
          if (name) entries.set(name, entry);
          zip.readEntry();
        });
        zip.on("end", () => resolve());
        zip.on("error", reject);
        zip.readEntry();
      });
      if (feed) {
        for (const file of REQUIRED_TABLES) if (!entries.has(file)) throw new Error(`Missing required GTFS table ${file}`);
        if (!entries.has("calendar.txt") && !entries.has("calendar_dates.txt")) throw new Error("Missing required GTFS calendar.txt or calendar_dates.txt");
      }
      return new GtfsZip(zip, entries, ceilings);
    } catch (error) {
      zip.close();
      throw error;
    }
  }

  files(): string[] {
    return [...this.entries.keys()].sort();
  }

  has(file: string): boolean {
    return this.entries.has(file);
  }

  uncompressedSize(file: string): number {
    return this.entries.get(file)?.uncompressedSize ?? 0;
  }

  private stream(file: string): Promise<Readable> {
    const entry = this.entries.get(file);
    if (!entry) throw new Error(`Missing ${file}`);
    return new Promise((resolve, reject) =>
      this.zip.openReadStream(entry, (err, s) => (err || !s ? reject(err) : resolve(s))),
    );
  }

  /** Required tables are checked at open; absent optional tables yield no rows. */
  async *rows(file: string): AsyncGenerator<CsvRow> {
    if (!this.has(file)) return;
    const input = await this.stream(file);
    let bytes = 0;
    const ceiling = this.limits.maxEntryBytes;
    const counter = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      callback(bytes > ceiling ? new Error(`${file}: uncompressed stream exceeds ${ceiling} byte limit`) : null, chunk);
    } });
    const parser = parse({ columns: (h: string[]) => h.map((c) => c.trim()), bom: true, skip_empty_lines: true, relax_column_count: true, trim: true });
    // pipeline forwards ZIP/decompression errors to the iterator and tears down
    // upstream streams on failure. Attach a handler now to avoid unhandled rejection.
    const completed = pipeline(input, counter, parser);
    void completed.catch(() => undefined);
    try {
      let records = 0;
      for await (const row of parser) {
        if (++records > this.limits.maxCsvRecords) throw new Error(`${file}: CSV records exceed ${this.limits.maxCsvRecords} record limit`);
        yield row as CsvRow;
      }
      await completed;
    } finally {
      input.destroy();
      counter.destroy();
      parser.destroy();
      await completed.catch(() => undefined);
    }
  }

  async readAll(file: string): Promise<CsvRow[]> {
    const out: CsvRow[] = [];
    for await (const r of this.rows(file)) out.push(r);
    return out;
  }

  close(): void {
    this.zip.close();
  }
}
