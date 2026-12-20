import type { CsvImportResult } from "../components/CsvImportModal";

/** The backend accepts at most this many rows per import call (convex/imports.ts MAX_IMPORT_ROWS). */
export const IMPORT_BATCH_SIZE = 200;

/**
 * Sends rows in batches the backend accepts and adds the results together. Row numbers in a batch's errors
 * count from that batch's first row, so they are shifted to point at the right row of the whole file.
 * Stops at the first batch that throws: batches before it stay imported, and the error says which row it was.
 */
export async function importInBatches<T>(
  rows: T[],
  send: (batch: T[]) => Promise<CsvImportResult>,
  size: number = IMPORT_BATCH_SIZE,
): Promise<CsvImportResult> {
  const total: CsvImportResult = { imported: 0, skipped: 0, errors: [] };
  for (let start = 0; start < rows.length; start += size) {
    try {
      const res = await send(rows.slice(start, start + size));
      total.imported += res.imported;
      total.skipped += res.skipped;
      total.errors.push(...res.errors.map((e) => ({ row: e.row + start, message: e.message })));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`${total.imported} of ${rows.length} rows were imported before an error at row ${start + 1}: ${reason}`);
    }
  }
  return total;
}
