import { Link } from "react-router-dom";
import { Check, X } from "lucide-react";
import { useTranslation } from "react-i18next";

export interface ChecklistStep {
  id: string;
  label: string;
  hint: string;
  to: string;
  done: boolean;
}

/** A short "get started" list. The first unfinished step is the one to do next. */
export function FirstRunChecklist({
  steps,
  onDismiss,
}: {
  steps: ChecklistStep[];
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const doneCount = steps.filter((s) => s.done).length;
  const nextId = steps.find((s) => !s.done)?.id;

  return (
    <section aria-labelledby="first-run-title" className="card p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="first-run-title" className="font-display text-lg font-semibold text-[var(--text-primary)]">
            {t("checklist.title")}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("checklist.progress", { done: doneCount, total: steps.length })}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("checklist.dismiss")}
          className="rounded-md p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <ol className="mt-4 divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {steps.map((s, i) => (
          <li key={s.id} className="flex items-center gap-3 py-3">
            <span
              aria-hidden="true"
              className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                s.done
                  ? "border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]"
                  : "border-[var(--border-strong)] text-[var(--text-muted)]"
              }`}
            >
              {s.done ? <Check size={13} /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-medium ${s.done ? "text-[var(--text-muted)] line-through" : "text-[var(--text-primary)]"}`}>
                {s.label}
              </p>
              {!s.done && <p className="text-xs text-[var(--text-secondary)]">{s.hint}</p>}
            </div>
            {!s.done && (
              <Link
                to={s.to}
                className={`btn ${s.id === nextId ? "btn-primary" : "btn-secondary"} px-3 py-1.5 text-sm`}
              >
                {t("checklist.start")}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
