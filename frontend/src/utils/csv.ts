/** Reading CSV files people bring along: from this app's own export, Excel in any language, or a text editor. */

export interface CsvColumn {
  /** name used by parseRow */
  key: string;
  /** shown to the person, and matched like the aliases */
  label: string;
  /** other headings for the same column, in any language */
  aliases?: string[];
  required?: boolean;
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** Excel writes semicolons in countries where the comma is the decimal sign. The heading line decides. */
function delimiterOf(text: string): string {
  const first = (text.split(/\r?\n/).find((l) => l.trim()) ?? "").replace(/"[^"]*"/g, "");
  return [",", ";", "\t"].reduce((best, d) => (first.split(d).length > first.split(best).length ? d : best));
}

export function parseCsv(input: string): { delimiter: string; rows: { line: number; cells: string[] }[] } {
  const text = input.replace(/^\uFEFF/, "");
  const delimiter = delimiterOf(text);
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let startLine = 1;
  const endCell = () => {
    const v = cell.trim();
    cells.push(/^'[=+\-@]/.test(v) ? v.slice(1) : v); // the apostrophe our own export puts before a formula sign
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (cells.some((c) => c !== "")) rows.push({ line: startLine, cells });
    cells = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") line++;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) endCell();
    else if (ch === "\n") {
      endRow();
      startLine = line;
    } else if (ch !== "\r") cell += ch;
  }
  endRow();
  return { delimiter, rows };
}

/** "12.5", or "12,5" in a file with semicolons. NaN for an empty cell or text. */
export function csvNumber(cell: string, delimiter: string): number {
  const s = cell.trim();
  if (!s) return NaN;
  return Number(delimiter === ";" ? s.replace(",", ".") : s);
}

/** Where each column is, and which required ones are missing. */
export function findColumns(headings: string[], columns: CsvColumn[]): { at: (key: string) => number; missing: CsvColumn[] } {
  const have = headings.map(squash);
  const where = new Map(columns.map((c) => [c.key, have.findIndex((h) => h !== "" && [c.key, c.label, ...(c.aliases ?? [])].some((n) => squash(n) === h))]));
  return { at: (key) => where.get(key) ?? -1, missing: columns.filter((c) => c.required && where.get(c.key) === -1) };
}
