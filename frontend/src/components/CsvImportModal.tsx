import { useTranslation } from "react-i18next";
import { useState, useId } from "react";
import { Upload, Download, AlertTriangle, CheckCircle } from "lucide-react";
import Modal from "./Modal";
import { importInBatches } from "../utils/importBatches";
import { Button } from "./ui";

export interface CsvImportResult {
  imported: number;
  skipped: number;
  errors: { row: number; message: string }[];
}

interface CsvImportModalProps<T> {
  open: boolean;
  onClose: () => void;
  title: string;
  templateFilename: string;
  templateCsv: string;
  expectedColumns: string[];
  parseRow: (cells: string[], headers: string[]) => { row?: T; error?: string };
  onImport: (rows: T[]) => Promise<CsvImportResult>;
}

function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

export default function CsvImportModal<T>({
  open,
  onClose,
  title,
  templateFilename,
  templateCsv,
  expectedColumns,
  parseRow,
  onImport,
}: CsvImportModalProps<T>) {
  const { t } = useTranslation();
  const uid = useId();
  const [csvText, setCsvText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const parsed = (() => {
    if (!csvText.trim()) return { valid: [] as T[], errors: [] as { row: number; message: string }[] };
    const matrix = parseCsvText(csvText);
    if (matrix.length < 2) {
      return { valid: [] as T[], errors: [{ row: 1, message: t("csv.needHeaderAndRow") }] };
    }
    const headers = matrix[0].map((h) => h.toLowerCase());
    const valid: T[] = [];
    const errors: { row: number; message: string }[] = [];
    for (let i = 1; i < matrix.length; i++) {
      const res = parseRow(matrix[i], headers);
      if (res.error) errors.push({ row: i + 1, message: res.error });
      else if (res.row) valid.push(res.row);
    }
    return { valid, errors };
  })();

  function handleDownloadTemplate() {
    const blob = new Blob([templateCsv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = templateFilename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result ?? ""));
      setResult(null);
      setSubmitError(null);
    };
    reader.readAsText(file);
  }

  async function handleSubmit() {
    if (parsed.valid.length === 0) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await importInBatches(parsed.valid, onImport);
      setResult(res);
      if (res.imported > 0 && res.errors.length === 0 && parsed.errors.length === 0) {
        setCsvText("");
        onClose();
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t("ui.importFailed"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-xs text-[var(--text-muted)]">
            {t("csv.columns")} <span className="font-mono">{expectedColumns.join(", ")}</span>
          </p>
          <Button type="button" variant="secondary" onClick={handleDownloadTemplate}>
            <Download size={13} aria-hidden="true" />
            {t("csv.template")}
          </Button>
        </div>

        <div>
          <label htmlFor={`${uid}-file`} className="block text-xs font-medium mb-1.5 text-[var(--text-secondary)]">
            {t("csv.upload")}
          </label>
          <input
            id={`${uid}-file`}
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileChange}
            className="block w-full text-xs text-[var(--text-secondary)] file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-[var(--border)] file:text-xs file:font-medium file:bg-[var(--surface-subtle)] file:text-[var(--text-primary)] hover:file:bg-[var(--surface-hover)]"
          />
        </div>

        <div>
          <label htmlFor={`${uid}-paste`} className="block text-xs font-medium mb-1.5 text-[var(--text-secondary)]">
            {t("csv.paste")}
          </label>
          <textarea
            id={`${uid}-paste`}
            rows={5}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setResult(null);
              setSubmitError(null);
            }}
            placeholder={templateCsv}
            className="input font-mono text-xs"
          />
        </div>

        {csvText.trim() && (
          <div className="rounded-md border border-[var(--border)] p-3 bg-[var(--surface-subtle)] space-y-1.5 text-xs">
            <div className="flex items-center gap-2 text-[var(--text-primary)] font-medium">
              <CheckCircle size={14} className="text-[var(--status-success-text)]" />
              {parsed.valid.length} valid row{parsed.valid.length === 1 ? "" : "s"} ready to import
            </div>
            {parsed.errors.length > 0 && (
              <div className="text-[var(--status-warning-text)] space-y-0.5">
                <div className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle size={13} />
                  {parsed.errors.length} row{parsed.errors.length === 1 ? "" : "s"} skipped:
                </div>
                {parsed.errors.slice(0, 5).map((e, i) => (
                  <p key={i} className="pl-5">{t("csv.row")} {e.row}: {e.message}</p>
                ))}
              </div>
            )}
          </div>
        )}

        {submitError && (
          <p role="alert" className="text-xs text-[var(--status-danger-text)]">{submitError}</p>
        )}

        {result && (
          <div className="rounded-md border border-[var(--border)] p-3 text-xs bg-[var(--surface)]">
            {t("csv.imported")} <strong>{result.imported}</strong>, skipped <strong>{result.skipped}</strong>.
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="btn btn-secondary">{t("common.close")}</button>
          <Button
            type="button"
            variant="primary"
            disabled={submitting || parsed.valid.length === 0}
            onClick={handleSubmit}
          >
            <Upload size={14} aria-hidden="true" />
            {submitting ? "Importing…" : `Import ${parsed.valid.length || ""} Rows`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
