/**
 * One CSV cell, quoted. Text that starts with = + - @ (or a tab or carriage return) is read as a
 * formula by Excel and Sheets, so a name like =HYPERLINK(...) typed into the app could run when
 * someone opens the export. Such text gets a leading apostrophe. Real numbers are left alone.
 */
export function escapeCsvCell(value: unknown): string {
  let s = value === undefined || value === null ? "" : String(value);
  // A number, or text that is only a number (pages pass counts as strings), cannot be a formula.
  const isNumber = typeof value === "number" ? Number.isFinite(value) : /^[+-]?\d+(\.\d+)?$/.test(s);
  if (!isNumber && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

let last = { filename: "", at: 0 };

/** Saves a file. The second half of a double click is ignored, so one click never gives two files. */
export function triggerDownload(blob: Blob, filename: string) {
  if (last.filename === filename && Date.now() - last.at < 1000) return;
  last = { filename, at: Date.now() };
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Export tabular rows to UTF-8 BOM CSV (opens cleanly in Excel & Google Sheets). */
export function exportToCsv(
  headers: string[],
  rows: unknown[][],
  filename: string
) {
  const csv = [headers, ...rows]
    .map((r) => r.map(escapeCsvCell).join(","))
    .join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, filename.endsWith(".csv") ? filename : `${filename}.csv`);
}

/** Export tabular rows to Excel-compatible SpreadsheetML (.xls). */
export function exportToExcel(
  headers: string[],
  rows: unknown[][],
  filename: string
) {
  const escapeXml = (v: unknown) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const rowXml = (cells: unknown[]) =>
    `<Row>${cells
      .map((c) => `<Cell><Data ss:Type="${typeof c === "number" && Number.isFinite(c) ? "Number" : "String"}">${escapeXml(c)}</Data></Cell>`)
      .join("")}</Row>`;

  const xml = `<?xml version="1.0"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="Export">
    <Table>
      ${rowXml(headers)}
      ${rows.map(rowXml).join("\n      ")}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: "application/vnd.ms-excel" });
  triggerDownload(blob, filename.endsWith(".xls") ? filename : `${filename}.xls`);
}

/** A custom field for a file: empty when it has no value, several values separated by semicolons. */
export const csvValue = (v: unknown): string | number => (v === undefined || v === null ? "" : Array.isArray(v) ? v.join("; ") : typeof v === "number" ? v : String(v));

/** "2026-12-26" on this device's calendar, for file names and date boxes. toISOString() gives the day in London. */
export const localDay = (d: Date = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
