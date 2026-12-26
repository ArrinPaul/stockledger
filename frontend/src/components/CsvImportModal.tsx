import { useTranslation } from "react-i18next";
import { useMemo, useState, useId } from "react";
import { Upload, Download, AlertTriangle, CheckCircle } from "lucide-react";
import Modal from "./Modal";
import { importInBatches } from "../utils/importBatches";
import { csvNumber, findColumns, parseCsv, type CsvColumn } from "../utils/csv";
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
  columns: CsvColumn[];
  /** `get` reads a cell by column key, `num` as a number (NaN when it is not one). Return a text to leave the row out. */
  parseRow: (get: (key: string) => string, num: (key: string) => number) => T | string;
  onImport: (rows: T[]) => Promise<CsvImportResult>;
}

export default function CsvImportModal<T>({
  open,
  onClose,
  title,
  templateFilename,
  templateCsv,
  columns,
  parseRow,
  onImport,
}: CsvImportModalProps<T>) {
  const { t } = useTranslation();
  const uid = useId();
  const [csvText, setCsvText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const parsed = useMemo(() => {
    const valid: { row: T; line: number }[] = [];
    const errors: { row: number; message: string }[] = [];
    if (!csvText.trim()) return { valid, errors };
    const { delimiter, rows } = parseCsv(csvText);
    if (rows.length < 2) return { valid, errors: [{ row: 1, message: t("csv.needHeaderAndRow") }] };
    const { at, missing } = findColumns(rows[0].cells, columns);
    if (missing.length > 0) {
      return { valid, errors: [{ row: rows[0].line, message: t("csv.missingColumns", { names: missing.map((c) => c.label).join(", ") }) }] };
    }
    for (const { line, cells } of rows.slice(1)) {
      const get = (key: string) => cells[at(key)]?.trim() ?? "";
      const row = parseRow(get, (key) => csvNumber(get(key), delimiter));
      if (typeof row === "string") errors.push({ row: line, message: row });
      else valid.push({ row, line });
    }
    return { valid, errors };
    // the columns and parseRow come from the page and only change with its settings
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [csvText, t]);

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
      const sent = parsed.valid;
      const res = await importInBatches(sent.map((v) => v.row), onImport);
      // the server counts from the first row it was sent; the person looks at lines of the file
      setResult({ ...res, errors: res.errors.map((e) => ({ ...e, row: sent[e.row - 1]?.line ?? e.row })) });
      // what is in must not be sent again by a second click
      setCsvText("");
      if (res.imported > 0 && res.errors.length === 0 && parsed.errors.length === 0) {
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
            {t("csv.columns")} <span className="font-mono">{columns.map((c) => (c.required ? c.label : `${c.label} (${t("csv.optional")})`)).join(", ")}</span>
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
              {t("csv.ready", { count: parsed.valid.length })}
            </div>
            <p className="text-[var(--text-muted)]">{t("csv.checkedOnImport")}</p>
            {parsed.errors.length > 0 && (
              <div className="text-[var(--status-warning-text)] space-y-0.5">
                <div className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle size={13} />
                  {t("csv.leftOut", { count: parsed.errors.length })}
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
          <div role="status" className="rounded-md border border-[var(--border)] p-3 text-xs bg-[var(--surface)]">
            <p>{t("csv.result", { imported: result.imported, skipped: result.skipped })}</p>
            {result.errors.slice(0, 20).map((e, i) => (
              <p key={i} className="mt-1 text-[var(--status-warning-text)] [overflow-wrap:anywhere]">{t("csv.row")} {e.row}: {e.message}</p>
            ))}
            {result.errors.length > 20 && <p className="mt-1 text-[var(--text-muted)]">{t("csv.andMore", { count: result.errors.length - 20 })}</p>}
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
            {t("csv.importRows", { count: parsed.valid.length })}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
