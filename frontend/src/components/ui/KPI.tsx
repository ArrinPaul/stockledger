import type { ReactNode } from "react";

export function KPI({
  label,
  value,
  meta,
  metaTone,
}: {
  label: string;
  value: string | number;
  meta?: string;
  /** colours the meta line when it is the thing to act on */
  metaTone?: "danger" | "warning";
  /** accepted for compatibility; stat cards show numbers only */
  icon?: ReactNode;
}) {
  return (
    <div className="card px-4 py-3 sm:px-5 sm:py-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
        <p className="text-2xl font-semibold tracking-[-0.01em] text-[var(--text-primary)] tabular-nums mt-1">
          {value}
        </p>
        {meta && (
          <p className={`text-xs mt-1 truncate ${metaTone ? "font-medium" : ""}`} style={{ color: metaTone ? `var(--status-${metaTone}-text)` : "var(--text-secondary)" }}>{meta}</p>
        )}
      </div>
    </div>
  );
}
