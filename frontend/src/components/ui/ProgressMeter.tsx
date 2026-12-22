export function ProgressMeter({
  value,
  max,
  label,
  unit = "units",
  showNumbers = true,
}: {
  value: number;
  max: number;
  label?: string;
  unit?: string;
  showNumbers?: boolean;
}) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const barColor =
    pct >= 90
      ? "var(--status-danger-text)"
      : pct >= 75
        ? "var(--status-warning-text)"
        : "var(--status-success-text)";

  return (
    <div className="space-y-1.5">
      {(label || showNumbers) && (
        <div className="flex items-center justify-between gap-3 text-xs whitespace-nowrap">
          <span className="text-[var(--text-secondary)] font-medium">
            {label ?? `${pct}%`}
          </span>
          {showNumbers && (
            <span className="tabular-nums text-[var(--text-primary)] font-medium">
              {value.toLocaleString()} / {max.toLocaleString()} {unit}
            </span>
          )}
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Capacity utilization"}
        className="w-full h-2 rounded-full overflow-hidden"
        style={{ background: "var(--chart-track)" }}
      >
        <div
          className="h-full rounded-full transition-[width] duration-200"
          style={{ width: `${pct}%`, backgroundColor: barColor }}
        />
      </div>
    </div>
  );
}
