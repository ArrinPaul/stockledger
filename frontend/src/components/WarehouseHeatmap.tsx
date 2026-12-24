import i18n from "../i18n";
import { useTranslation } from "react-i18next";
import { useMemo } from "react";
import { useData } from "../contexts/DataContext";

/**
 * Warehouse heatmap visualization component
 * Displays warehouses as a visual grid with color-coded utilization
 */

const UTILIZATION_COLORS = {
  empty: { bg: "bg-[var(--surface-hover)]", border: "border-[var(--border)]", text: "text-[var(--text-muted)]", get label() { return i18n.t("heatmap.empty"); } },
  low: { bg: "bg-[var(--status-success-bg)] ", border: "border-[var(--status-success-border)] ", text: "text-[var(--status-success-text)] ", get label() { return i18n.t("heatmap.low"); } },
  moderate: { bg: "bg-[var(--status-info-bg)] ", border: "border-[var(--status-info-border)] ", text: "text-[var(--status-info-text)] ", get label() { return i18n.t("heatmap.moderate"); } },
  high: { bg: "bg-[var(--status-warning-bg)] ", border: "border-[var(--status-warning-border)] ", text: "text-[var(--status-warning-text)] ", get label() { return i18n.t("heatmap.high"); } },
  critical: { bg: "bg-[var(--status-danger-bg)] ", border: "border-[var(--status-danger-border)] ", text: "text-[var(--status-danger-text)] ", get label() { return i18n.t("heatmap.critical"); } },
  full: { bg: "bg-[var(--status-danger-bg)] ", border: "border-[var(--status-danger-border)] ", text: "text-[var(--status-danger-text)] ", get label() { return i18n.t("heatmap.full"); } },
};

function getUtilizationLevel(pct: number) {
  if (pct === 0) return UTILIZATION_COLORS.empty;
  if (pct < 30) return UTILIZATION_COLORS.low;
  if (pct < 60) return UTILIZATION_COLORS.moderate;
  if (pct < 85) return UTILIZATION_COLORS.high;
  if (pct < 100) return UTILIZATION_COLORS.critical;
  return UTILIZATION_COLORS.full;
}

function getGradientColor(pct: number): string {
  // HSL-based gradient: green -> yellow -> orange -> red
  const hue = ((100 - pct) / 100) * 120; // 120 (green) to 0 (red)
  return `hsl(${hue}, 70%, 50%)`;
}

interface WarehouseHeatmapProps {
  onWarehouseClick?: (warehouseId: string) => void;
  compact?: boolean;
}

export default function WarehouseHeatmap({ onWarehouseClick, compact = false }: WarehouseHeatmapProps) {
  const { t } = useTranslation();
  const { warehouses, allocations } = useData();

  const warehouseData = useMemo(() => {
    if (!warehouses) return [];

    return warehouses.map((wh) => {
      const pct = wh.totalCapacity > 0
        ? Math.round((wh.usedCapacity / wh.totalCapacity) * 100)
        : 0;
      const whAllocations = allocations?.filter(a => a.warehouseId === wh._id) || [];
      const level = getUtilizationLevel(pct);

      return {
        ...wh,
        utilization: pct,
        allocationCount: whAllocations.length,
        remaining: wh.totalCapacity - wh.usedCapacity,
        level,
        color: getGradientColor(pct),
      };
    }).sort((a, b) => b.utilization - a.utilization);
  }, [warehouses, allocations]);

  const stats = useMemo(() => {
    if (warehouseData.length === 0) return null;

    const totalCapacity = warehouseData.reduce((s, w) => s + w.totalCapacity, 0);
    const totalUsed = warehouseData.reduce((s, w) => s + w.usedCapacity, 0);
    const avgUtilization = totalCapacity > 0 ? Math.round((totalUsed / totalCapacity) * 100) : 0;
    const criticalCount = warehouseData.filter(w => w.utilization >= 85).length;
    const emptyCount = warehouseData.filter(w => w.utilization === 0).length;

    return { totalCapacity, totalUsed, avgUtilization, criticalCount, emptyCount };
  }, [warehouseData]);

  if (!warehouses || warehouses.length === 0) {
    return (
      <div className="text-center py-8" style={{ color: "var(--text-muted)" }}>
        <p>{t("heatmap.none")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="font-medium" style={{ color: "var(--text-muted)" }}>{t("heatmap.utilization")}</span>
        {Object.entries(UTILIZATION_COLORS).map(([key, value]) => (
          <div key={key} className="flex items-center gap-1">
            <div className={`w-3 h-3 rounded-sm ${value.bg} border ${value.border}`} />
            <span className={value.text}>{value.label}</span>
          </div>
        ))}
      </div>

      {/* Summary Stats */}
      {stats && !compact && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg p-3 text-center" style={{ background: "var(--surface-hover)" }}>
            <p className="text-lg font-bold" style={{ color: "var(--text-primary)" }}>{stats.avgUtilization}%</p>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>{t("heatmap.avgUtilization")}</p>
          </div>
          <div className="rounded-lg p-3 text-center" style={{ background: "var(--surface-hover)" }}>
            <p className="text-lg font-bold" style={{ color: "var(--text-primary)" }}>{stats.totalUsed.toLocaleString()}</p>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>{t("heatmap.totalUsed")}</p>
          </div>
          <div className="rounded-lg p-3 text-center" style={{ background: "var(--surface-hover)" }}>
            <p className="text-lg font-bold text-[var(--status-danger-text)] ">{stats.criticalCount}</p>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>{t("heatmap.critical")}</p>
          </div>
          <div className="rounded-lg p-3 text-center" style={{ background: "var(--surface-hover)" }}>
            <p className="text-lg font-mono font-semibold text-[var(--text-muted)]">{stats.emptyCount}</p>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>{t("heatmap.empty")}</p>
          </div>
        </div>
      )}

      {/* Heatmap Grid */}
      <div className={`grid gap-3 ${compact ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-1 min-[440px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"}`}>
        {warehouseData.map((wh) => (
          <button
            key={wh._id}
            onClick={() => onWarehouseClick?.(wh._id)}
            className={`relative rounded-md border p-4 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${wh.level.bg} ${wh.level.border}`}
            title={t("heatmap.describe", { name: wh.name, pct: wh.utilization, n: wh.remaining.toLocaleString() })}
            aria-label={t("heatmap.describe", { name: wh.name, pct: wh.utilization, n: wh.remaining.toLocaleString() })}
          >
            {/* Utilization bar background */}
            <div className="absolute inset-0 rounded-md overflow-hidden pointer-events-none">
              <div
                className="absolute bottom-0 left-0 right-0 opacity-20"
                style={{
                  height: `${wh.utilization}%`,
                  backgroundColor: wh.color,
                  transition: "height 0.5s ease-in-out",
                }}
              />
            </div>

            <div className="relative z-10">
              <div className="flex items-center justify-between mb-2">
                <h3 className={`font-semibold text-sm ${wh.level.text} truncate mr-2`}>
                  {wh.name}
                </h3>
                <span
                  className="text-lg font-bold"
                  style={{ color: wh.color }}
                >
                  {wh.utilization}%
                </span>
              </div>

              <p className="text-xs mb-2 truncate" style={{ color: "var(--text-muted)" }}>{wh.location}</p>

              {/* Mini bar */}
              <div className="w-full rounded-full h-2 mb-1" style={{ background: "var(--border)" }}>
                <div
                  className="h-2 rounded-full"
                  style={{
                    width: `${wh.utilization}%`,
                    backgroundColor: wh.color,
                  }}
                />
              </div>

              <div className="flex flex-wrap justify-between gap-x-2 text-xs" style={{ color: "var(--text-muted)" }}>
                <span>{t("heatmap.usedN", { n: wh.usedCapacity.toLocaleString() })}</span>
                <span>{t("heatmap.freeN", { n: wh.remaining.toLocaleString() })}</span>
              </div>

              {!compact && (
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {t("heatmap.allocations", { count: wh.allocationCount })}
                  </span>
                  <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${wh.level.bg} ${wh.level.text}`}>
                    {wh.level.label}
                  </span>
                </div>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
