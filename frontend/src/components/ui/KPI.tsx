import type { ReactNode } from "react";

export function KPI({
  label,
  value,
  meta,
}: {
  label: string;
  value: string | number;
  meta?: string;
  /** accepted for compatibility; stat cards show numbers only */
  icon?: ReactNode;
}) {
  return (
    <div className="card px-4 py-3 sm:px-5 sm:py-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
        <p className="font-display text-2xl font-semibold text-[var(--text-primary)] tabular-nums mt-1">
          {value}
        </p>
        {meta && (
          <p className="text-xs text-[var(--text-secondary)] mt-1 truncate">{meta}</p>
        )}
      </div>
    </div>
  );
}
