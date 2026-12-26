import { nameAxis } from "../components/charts/axisName";
import i18n from "../i18n";
import { SkeletonCard } from "../components/Skeleton";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Info, TrendingUp, Lightbulb, X, Warehouse, FlaskConical, BookOpen, BarChart3, Calendar, ArrowRight } from "lucide-react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useData } from "../contexts/DataContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { PageHeader, Button, Tabs } from "../components/ui";
import type { Suggestion } from "../types";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, LineChart, Line, Legend, Cell,
} from "recharts";

const SEV_CONFIG = {
  critical: { bg: "bg-[var(--status-danger-bg)] ", border: "border-[var(--status-danger-border)] ", text: "text-[var(--status-danger-text)] ", badge: "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]  ", icon: AlertTriangle, iconColor: "text-[var(--status-danger-text)] " },
  warning:  { bg: "bg-[var(--status-warning-bg)] ", border: "border-[var(--status-warning-border)] ", text: "text-[var(--status-warning-text)] ", badge: "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  ", icon: AlertTriangle, iconColor: "text-[var(--status-warning-text)] " },
  info:     { bg: "bg-[var(--status-info-bg)] ", border: "border-[var(--status-info-border)] ", text: "text-[var(--status-info-text)] ", badge: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  ", icon: Info, iconColor: "text-[var(--status-info-text)] " },
};

const TYPE_LABELS: Record<string, string> = {
  OPTIMIZATION: "Optimization",
  DEPLETION_WARNING: "Depletion warning",
  RECOMMENDATION: "Recommendation",
  FORECAST: "Forecast",
};

const TYPE_ICONS: Record<string, typeof Info> = {
  OPTIMIZATION: Lightbulb,
  DEPLETION_WARNING: AlertTriangle,
  RECOMMENDATION: TrendingUp,
  FORECAST: TrendingUp,
};

// AI insight query shapes are inferred directly from Convex `api.insights.*` return types.

function SuggestionCard({ s, onDismiss, onAction }: { s: Suggestion & { id: string }; onDismiss: (id: string) => void; onAction: (type: string) => void }) {
  const cfg = SEV_CONFIG[s.severity] ?? SEV_CONFIG.info;
  const TypeIcon = TYPE_ICONS[s.type] ?? Info;
  const actionLabel =
    s.type === "OPTIMIZATION" ? "Review warehouses"
    : s.type === "DEPLETION_WARNING" ? "Restock resource"
    : "View allocations";
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 relative">
      <button type="button" onClick={() => onDismiss(s.id)} aria-label={`Dismiss insight: ${s.title}`} className="absolute top-0 right-0 p-3.5 hover:opacity-80" style={{ color: "var(--text-muted)" }}>
        <X size={15} aria-hidden="true" />
      </button>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 pr-6">
        <div className="flex items-start gap-3 min-w-0">
          <div className={`mt-0.5 flex-shrink-0 ${cfg.iconColor}`}>
            <TypeIcon size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <h2 className="font-semibold text-sm text-[var(--text-primary)]">{s.title}</h2>
              <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: "var(--surface-hover)", color: "var(--text-secondary)" }}>
                {TYPE_LABELS[s.type] ?? s.type}
              </span>
            </div>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>{s.message}</p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => onAction(s.type)} className="flex-shrink-0 self-start ml-9 sm:ml-0">
          {actionLabel}
          <ArrowRight size={13} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export default function InsightsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { suggestions, isLoading } = useData();
  const { selectedOrganization } = useOrganization();
  // Keyed by type + title so a dismissal sticks to the same insight when the list changes
  const dismissKey = `sl_insights_dismissed_${selectedOrganization?._id ?? ""}`;
  const [dismissed, setDismissedState] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(dismissKey) ?? "[]") as string[]); } catch { return new Set(); }
  });
  function setDismissed(next: Set<string>) {
    setDismissedState(next);
    try { localStorage.setItem(dismissKey, JSON.stringify([...next])); } catch { /* storage unavailable */ }
  }
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [sevFilter, setSevFilter] = useState<string>("ALL");
  const [activeTab, setActiveTab] = useState<"insights" | "warehouse" | "resource" | "demand">("insights");

  // Estimates from the organization's own data
  const warehouseOpt = useQuery(
    api.insights.getWarehouseOptimization,
    selectedOrganization ? { organizationId: selectedOrganization._id } : "skip"
  );
  const resourceForecast = useQuery(
    api.insights.getResourceForecast,
    selectedOrganization ? { organizationId: selectedOrganization._id } : "skip"
  );
  const demandForecast = useQuery(
    api.insights.getDemandForecast,
    selectedOrganization ? { organizationId: selectedOrganization._id } : "skip"
  );

  const charted = (demandForecast?.items ?? []).filter((x) => x.projections.length > 0).slice(0, 5);
  const monthName = (m: number) => new Intl.DateTimeFormat(i18n.language === "hi" ? "hi-IN" : "en-GB", { month: "short" }).format(new Date(2024, m, 1));

  const tagged = suggestions.map((s) => ({ ...s, id: `${s.type}:${s.title}` }));
  const active = tagged.filter((s) => !dismissed.has(s.id));

  const filtered = active.filter((s) => {
    const matchType = typeFilter === "ALL" || s.type === typeFilter;
    const matchSev = sevFilter === "ALL" || s.severity === sevFilter;
    return matchType && matchSev;
  });

  const critCount = active.filter((s) => s.severity === "critical").length;
  const warnCount = active.filter((s) => s.severity === "warning").length;
  const infoCount = active.filter((s) => s.severity === "info").length;

  const tabs = [
    { key: "insights" as const, get label() { return i18n.t("nav.aiInsights"); }, icon: Lightbulb },
    { key: "warehouse" as const, get label() { return i18n.t("aiInsights.warehouseOptimization"); }, icon: Warehouse },
    { key: "resource" as const, get label() { return i18n.t("aiInsights.resourceForecast"); }, icon: FlaskConical },
    { key: "demand" as const, get label() { return i18n.t("aiInsights.demandForecast"); }, icon: BookOpen },
  ];

  const UTIL_COLOR = (pct: number) => pct > 95 ? "var(--chart-danger)" : pct > 80 ? "var(--chart-3)" : "var(--chart-1)";

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("aiInsights.aiInsightsForecasting")}
        description={t("pageText.aiInsightsSubtitle")}
        actions={
          dismissed.size > 0 && activeTab === "insights" ? (
            <Button variant="secondary" size="sm" onClick={() => setDismissed(new Set())}>
              {t("aiInsights.restoreDismissed", { count: dismissed.size })}
            </Button>
          ) : undefined
        }
      />
      <p className="text-xs text-[var(--text-muted)] max-w-3xl">
        <strong className="font-medium text-[var(--text-secondary)]">{t("insightsNote.howTitle")}</strong> {t("insightsNote.how")}
      </p>

      {/* Tabs */}
      <Tabs
        ariaLabel={t("ui.insightViews")}
        value={activeTab}
        onChange={setActiveTab}
        items={tabs.map(({ key, label, icon: Icon }) => ({ id: key, label, icon: <Icon size={14} aria-hidden="true" /> }))}
      />

      {/* Insights Tab */}
      {activeTab === "insights" && (
        <>
          {/* Unified Filter & Severity Toolbar */}
          <div className="card p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap text-xs font-medium">
              <span className="inline-flex items-center gap-1.5 text-[var(--status-danger-text)]">
                <span className="w-2 h-2 rounded-full bg-[var(--status-danger-text)]" />
                {critCount} {t("heatmap.critical")}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--status-warning-text)]">
                <span className="w-2 h-2 rounded-full bg-[var(--status-warning-text)]" />
                {warnCount} {t("aiInsights.warning")}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--status-info-text)]">
                <span className="w-2 h-2 rounded-full bg-[var(--status-info-text)]" />
                {infoCount} {t("aiInsights.info")}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                aria-label={t("aiInsights.filterByInsightType")}
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="input w-44 text-xs"
              >
                <option value="ALL">{t("aiInsights.allTypes")}</option>
                <option value="OPTIMIZATION">{t("aiInsights.optimization")}</option>
                <option value="DEPLETION_WARNING">{t("aiInsights.depletionWarning")}</option>
                <option value="RECOMMENDATION">{t("aiInsights.recommendation")}</option>
              </select>
              <select
                aria-label={t("aiInsights.filterBySeverity")}
                value={sevFilter}
                onChange={(e) => setSevFilter(e.target.value)}
                className="input w-36 text-xs"
              >
                <option value="ALL">{t("aiInsights.allSeverity")}</option>
                <option value="critical">{t("heatmap.critical")}</option>
                <option value="warning">{t("aiInsights.warning")}</option>
                <option value="info">{t("aiInsights.info")}</option>
              </select>
            </div>
          </div>

          {isLoading && suggestions.length === 0 ? (
            <LoadingSkeleton label={t("aiInsights.loadingInsights")} />
          ) : filtered.length === 0 ? (
            <div role="status" className="card py-16 text-center">
              <Lightbulb size={40} className="mx-auto mb-3" style={{ color: "var(--text-muted)" }} />
              <p className="font-medium" style={{ color: "var(--text-muted)" }}>{t("aiInsights.noInsightsToShow")}</p>
              <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>{t("aiInsights.noActiveRecommendationsForThese")}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((s) => (
                <SuggestionCard
                  key={s.id}
                  s={s}
                  onDismiss={(id) => setDismissed(new Set([...dismissed, id]))}
                  onAction={(type) => {
                    if (type === "OPTIMIZATION") navigate("/warehouses");
                    else if (type === "DEPLETION_WARNING") navigate("/resources");
                    else navigate("/allocations");
                  }}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* Warehouse optimization Tab */}
      {activeTab === "warehouse" && (
        <div className="space-y-4">
          {!warehouseOpt ? (
            <LoadingSkeleton label={t("aiInsights.analyzingWarehouseData")} />
          ) : (
            <>
              {/* Summary cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <StatCard label={t("heatmap.avgUtilization")} value={`${warehouseOpt.summary.avgUtilization}%`}
                  color={warehouseOpt.summary.avgUtilization > 80 ? "text-[var(--status-warning-text)]" : "text-[var(--status-success-text)]"} />
                <StatCard label={t("aiInsights.overloaded")} value={warehouseOpt.summary.overloadedCount}
                  color={warehouseOpt.summary.overloadedCount > 0 ? "text-[var(--status-danger-text)]" : "text-[var(--status-success-text)]"} />
                <StatCard label={t("aiInsights.underutilized")} value={warehouseOpt.summary.underutilizedCount}
                  color="text-[var(--status-info-text)]" />
                <StatCard label={t("aiInsights.totalRemaining")} value={warehouseOpt.summary.totalRemainingCapacity.toLocaleString()}
                  color="text-[var(--text-secondary)]" />
              </div>

              {/* Utilization Chart */}
              <div className="card p-6">
                <h3 className="font-display font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2">
                  <BarChart3 size={16} style={{ color: "var(--accent)" }} aria-hidden="true" /> {t("dashboard.warehouseUtilization")}
                </h3>
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={warehouseOpt.warehouses}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                    <XAxis dataKey="name" {...nameAxis} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="utilization" name="Utilization %" radius={[4, 4, 0, 0]}>
                      {warehouseOpt.warehouses.map((w, i) => (
                        <Cell key={i} fill={UTIL_COLOR(w.utilization)} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Redistribution Suggestions */}
              {warehouseOpt.redistributionSuggestions.length > 0 && (
                <div className="rounded-md border border-[var(--border)] bg-[var(--accent-subtle)] p-5">
                  <h3 className="font-semibold text-[var(--accent-text)] mb-3 flex items-center gap-2">
                    <Lightbulb size={16} /> {t("aiInsights.redistributionSuggestions")}
                  </h3>
                  <div className="space-y-2">
                    {warehouseOpt.redistributionSuggestions.map((s, i) => (
                      <div key={i} className="rounded-md p-3 border border-[var(--border)] flex items-center justify-between gap-3" style={{ background: "var(--surface)" }}>
                        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                          {t("aiInsights.moveText", { count: s.suggestedMove, item: s.item, from: s.from, fromPct: s.fromUtil, to: s.to, toPct: s.toUtil })}
                        </p>
                        <Button
                          variant="secondary"
                          onClick={() =>
                            navigate(
                              `/allocations?transferFrom=${encodeURIComponent(s.from)}&transferTo=${encodeURIComponent(s.to)}&transferQty=${s.suggestedMove}`
                            )
                          }
                        >
                          {t("aiInsights.transfer")} <ArrowRight size={13} aria-hidden="true" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Capacity Planning */}
              {warehouseOpt.capacityPlanning.length > 0 && (
                <div className="bg-[var(--status-warning-bg)] rounded-md border border-[var(--status-warning-border)] p-5">
                  <h3 className="font-semibold text-[var(--status-warning-text)] mb-3 flex items-center gap-2">
                    <Calendar size={16} /> {t("aiInsights.capacityPlanningAlerts")}
                  </h3>
                  <div className="space-y-2">
                    {warehouseOpt.capacityPlanning.map((p, i) => (
                      <div key={i} className="flex items-center justify-between rounded-lg p-3 border border-[var(--status-warning-border)] " style={{ background: "var(--surface)" }}>
                        <div>
                          <p className="font-medium text-sm text-[var(--text-primary)]">{p.warehouse}</p>
                          <p className="text-xs" style={{ color: "var(--text-muted)" }}>{t("aiInsights.fillRate", { pct: p.utilization, rate: p.growthRate })}</p>
                        </div>
                        <span className="text-sm font-semibold text-[var(--status-warning-text)] ">
                          {t("aiInsights.fullIn", { count: p.estimatedDaysToFull })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Resource Forecast Tab */}
      {activeTab === "resource" && (
        <div className="space-y-4">
          {!resourceForecast ? (
            <LoadingSkeleton label={t("aiInsights.forecastingResourceUsage")} />
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <StatCard label={t("aiInsights.totalResources")} value={resourceForecast.resources.length} color="text-[var(--status-info-text)]" />
                <StatCard label={t("aiInsights.atRisk")} value={resourceForecast.resources.filter((r) => r.daysUntilDepletion !== null && r.daysUntilDepletion < 30).length}
                  color="text-[var(--status-danger-text)]" />
                <StatCard label={t("aiInsights.stable")} value={resourceForecast.resources.filter((r) => r.daysUntilDepletion === null || r.daysUntilDepletion >= 30).length}
                  color="text-[var(--status-success-text)]" />
              </div>

              {/* Resource forecast chart */}
              <div className="card p-6">
                <h3 className="font-display font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2">
                  <TrendingUp size={16} style={{ color: "var(--accent)" }} aria-hidden="true" /> {t("aiInsights.resourceDepletionTimeline")}
                </h3>
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={resourceForecast.resources.filter((r) => r.daysUntilDepletion !== null).slice(0, 10)}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                    <XAxis dataKey="name" {...nameAxis} />
                    <YAxis label={{ value: "Days", angle: -90, position: "insideLeft" }} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="daysUntilDepletion" name="Days Until Depletion" radius={[4, 4, 0, 0]}>
                      {resourceForecast.resources.filter((r) => r.daysUntilDepletion !== null).slice(0, 10).map((r, i) => (
                        <Cell key={i} fill={(r.daysUntilDepletion ?? 999) < 14 ? "var(--chart-danger)" : (r.daysUntilDepletion ?? 999) < 30 ? "var(--chart-3)" : "var(--chart-1)"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Resource Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {resourceForecast.resources.map((r, i) => {
                  const detail = resourceForecast.forecasts?.[i] as
                    | { safetyStock?: number; reorderPoint?: number; recommendedOrderNow?: boolean; leadTimeDays?: number }
                    | undefined;
                  return (
                  <div key={i} className="card p-4">
                    <div className="flex items-center justify-between mb-2 gap-2">
                      <h4 className="font-medium text-sm text-[var(--text-primary)]">{r.name}</h4>
                      <div className="flex items-center gap-1.5">
                        {detail?.recommendedOrderNow && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full font-medium bg-[var(--status-warning-bg)] text-[var(--status-warning-text)] ">
                            {t("aiInsights.reorderNow")}
                          </span>
                        )}
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
 r.trend === "increasing" ? "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]  "
                            : r.trend === "decreasing" ? "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  "
                            : "bg-[var(--surface-subtle)] text-[var(--text-secondary)]  "
                        }`}>
                          {t(`aiInsights.trend_${r.trend}`)}
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div><span className="text-[var(--text-muted)]">{t("aiInsights.stock")}</span> <span className="font-medium text-[var(--text-primary)]">{r.currentStock.toLocaleString()}</span></div>
                      <div><span className="text-[var(--text-muted)]">{t("aiInsights.avgDay")}</span> <span className="font-medium text-[var(--text-primary)]">{r.avgDailyUsage.toFixed(1)}</span></div>
                      <div>
                        <span className="text-[var(--text-muted)]">{t("aiInsights.depletion")}</span>{" "}
                        <span className={`font-medium ${r.daysUntilDepletion !== null && r.daysUntilDepletion < 30 ? "text-[var(--status-danger-text)]" : "text-[var(--text-primary)]"}`}>
                          {r.currentStock <= 0 ? t("aiInsights.noneLeft") : r.daysUntilDepletion !== null ? t("aiInsights.inDays", { count: r.daysUntilDepletion }) : t("aiInsights.noUse")}
                        </span>
                      </div>
                      {detail?.safetyStock !== undefined && (
                        <div><span className="text-[var(--text-muted)]">{t("aiInsights.safety")}</span> <span className="font-medium text-[var(--text-primary)]">{detail.safetyStock.toLocaleString()}</span></div>
                      )}
                      {detail?.reorderPoint !== undefined && (
                        <div><span className="text-[var(--text-muted)]">{t("aiInsights.reorderPt")}</span> <span className="font-medium text-[var(--text-primary)]">{detail.reorderPoint.toLocaleString()}</span></div>
                      )}
                      {detail?.leadTimeDays !== undefined && (
                        <div><span className="text-[var(--text-muted)]">{t("aiInsights.leadTime")}</span> <span className="font-medium text-[var(--text-primary)]">{detail.leadTimeDays}d</span></div>
                      )}
                    </div>
                  </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Demand Forecast Tab */}
      {activeTab === "demand" && (
        <div className="space-y-4">
          {!demandForecast ? (
            <LoadingSkeleton label={t("aiInsights.calculatingDemandProjections")} />
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <StatCard label={t("aiInsights.itemsTracked")} value={demandForecast.items.length} color="text-[var(--status-success-text)]" />
                <StatCard label={t("aiInsights.totalCurrentQty")} value={demandForecast.summary.totalCurrentQuantity.toLocaleString()} color="text-[var(--status-info-text)]" />
                <StatCard label={t("aiInsights.avgGrowthRate")} value={`${demandForecast.summary.avgGrowthRate.toFixed(1)}%`}
                  color={demandForecast.summary.avgGrowthRate > 0 ? "text-[var(--status-success-text)]" : "text-[var(--status-danger-text)]"} />
                <StatCard label={t("aiInsights.highDemand")} value={demandForecast.summary.highDemandItems} color="text-[var(--accent-text)]" />
              </div>

              {/* 6-Month Projection Chart */}
              <div className="card p-6">
                <h3 className="font-display font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2">
                  <TrendingUp size={16} style={{ color: "var(--accent)" }} aria-hidden="true" /> {t("aiInsights.sixMonths")}
                </h3>
                {charted.length === 0 ? <p className="text-sm text-[var(--text-muted)]">{t("aiInsights.needHistory")}</p> : (
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={(() => {
                    // Aggregate monthly projections from all items
                    const months = charted[0]?.projections?.map((p, i: number) => {
                      const monthData: Record<string, string | number> = { month: monthName(p.month) };
                      charted.forEach((item) => {
                        if (item.projections?.[i]) {
                          monthData[item.name] = item.projections[i].projected;
                        }
                      });
                      return monthData;
                    }) || [];
                    return months;
                  })()}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    {charted.map((item, i) => (
                      <Line key={item.name} type="monotone" dataKey={item.name}
                        stroke={["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"][i % 5]}
                        strokeWidth={2} dot={{ r: 3 }} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
                )}
              </div>

              {/* Item Demand Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {demandForecast.items.map((item, i) => (
                  <div key={i} className="card p-4">
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="font-medium text-[var(--text-primary)] flex items-center gap-2">
                        <BookOpen size={14} className="text-[var(--status-success-text)]" /> {item.name}
                      </h4>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
 item.trend === "increasing" ? "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  "
                          : item.trend === "decreasing" ? "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]  "
                          : "bg-[var(--surface-subtle)] text-[var(--text-secondary)]  "
                      }`}>
                        {t(`aiInsights.trend_${item.trend}`)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs mb-2">
                      <div><span className="text-[var(--text-muted)]">{t("aiInsights.current")}</span> <span className="font-medium text-[var(--text-primary)]">{item.currentQuantity.toLocaleString()}</span></div>
                      <div><span className="text-[var(--text-muted)]">{t("aiInsights.growth")}</span> <span className={`font-medium ${item.growthRate > 0 ? "text-[var(--status-success-text)]" : "text-[var(--status-danger-text)]"}`}>{item.growthRate.toFixed(1)}%</span></div>
                      <div><span className="text-[var(--text-muted)]">{t("aiInsights.season")}</span> <span className="font-medium text-[var(--text-primary)]">{item.seasonalFactor.toFixed(2)}x</span></div>
                    </div>
                    {item.projections && item.projections.length > 0 && (
                      <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {t("aiInsights.sixMonthTotal")} <strong className="text-[var(--text-primary)]">{item.projections.reduce((s, p) => s + p.projected, 0).toLocaleString()}</strong>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, color }: { label: string; value: string | number; color: string }) {
  return (
    <div className="card p-4 text-center">
      <p className={`text-xl font-bold ${color}`}>{value}</p>
      <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>{label}</p>
    </div>
  );
}

function LoadingSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <SkeletonCard />
      <SkeletonCard />
      <SkeletonCard />
    </div>
  );
}
