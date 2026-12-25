import { formatDateTime } from "../i18n";
import { SkeletonPage } from "../components/Skeleton";
import i18n from "../i18n";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useOrganization } from "../contexts/OrganizationContext";
import { getDomainConfig } from "../config/domain";
import { formatCurrency } from "../config/i18n";
import {
    FileBarChart2, Download, Calendar, Warehouse,
    GitMerge, FlaskConical, TrendingUp, TrendingDown, AlertCircle, FileText, Printer,
} from "lucide-react";
import { PageHeader, Button, KPI, Tabs } from "../components/ui";
import {
    BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
    CartesianGrid, Cell, LineChart, Line, Legend, PieChart, Pie,
} from "recharts";
import { useToast } from "../components/Toast";
import { escapeCsvCell } from "../utils/exportUtils";

type Tab = "dashboard" | "warehouse" | "allocation" | "resource" | "item" | "valuation";
type GroupBy = "item" | "warehouse" | "date";
type ValuationMethod = "FIFO" | "FEFO" | "WEIGHTED_AVG";

const COLORS = [
    "var(--chart-1)",
    "var(--chart-2)",
    "var(--chart-3)",
    "var(--chart-4)",
    "var(--chart-5)",
];

function makeCSV(headers: string[], rows: string[][]) {
    return [headers, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\n");
}

function downloadCSV(filename: string, csv: string) {
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const round2 = (n: number) => String(Math.round(n * 100) / 100);

export default function ReportsPage() {
  const { t } = useTranslation();
  const [openedAt] = useState(() => Date.now());
    const { selectedOrganization } = useOrganization();
    const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
    const { addToast } = useToast();
    const [tab, setTab] = useState<Tab>("dashboard");
    const [valMethod, setValMethod] = useState<ValuationMethod | "DEFAULT">("DEFAULT");
    const [groupBy, setGroupBy] = useState<GroupBy>("item");

    // Date range — default last 90 days
    const [startDate, setStartDate] = useState(() => {
        const d = new Date();
        d.setDate(d.getDate() - 90);
        return localDay(d);
    });
    const [endDate, setEndDate] = useState(() => localDay(new Date()));

    // From the start of the first day to the end of the last one, on this person's clock.
    const startTs = new Date(`${startDate}T00:00:00`).getTime();
    const endTs = new Date(`${endDate}T23:59:59.999`).getTime();
    const rangeProblem = !startDate || !endDate ? t("reports.dateMissing") : startTs > endTs ? t("reports.datesSwapped") : null;

    // Query Convex reports
    const warehouseReport = useQuery(
        api.reports.getWarehouseReport,
        tab === "warehouse" && selectedOrganization && !rangeProblem
            ? { organizationId: selectedOrganization._id, startDate: startTs, endDate: endTs }
            : "skip"
    );

    const allocationReport = useQuery(
        api.reports.getAllocationReport,
        tab === "allocation" && selectedOrganization && !rangeProblem
            ? { organizationId: selectedOrganization._id, groupBy, startDate: startTs, endDate: endTs }
            : "skip"
    );

    const resourceReport = useQuery(
        api.reports.getResourceUsageReport,
        tab === "resource" && selectedOrganization && !rangeProblem
            ? { organizationId: selectedOrganization._id, startDate: startTs, endDate: endTs }
            : "skip"
    );

    const itemReport = useQuery(
        api.reports.getItemReport,
        tab === "item" && selectedOrganization && !rangeProblem
            ? { organizationId: selectedOrganization._id, startDate: startTs, endDate: endTs }
            : "skip"
    );

    const dashboardSummary = useQuery(
        api.reports.getDashboardSummary,
        tab === "dashboard" && selectedOrganization
            ? { organizationId: selectedOrganization._id }
            : "skip"
    );

    const valuationReport = useQuery(
        api.reports.getValuationReport,
        (tab === "valuation" || tab === "dashboard") && selectedOrganization
            ? {
                organizationId: selectedOrganization._id,
                method: tab === "dashboard" || valMethod === "DEFAULT" ? undefined : valMethod,
            }
            : "skip"
    );

    const totalValuation = valuationReport?.totalInventoryValue ?? 0;

    // Export handlers
    function handleExport() {
        const current = { dashboard: dashboardSummary, warehouse: warehouseReport, allocation: allocationReport, resource: resourceReport, item: itemReport, valuation: valuationReport }[tab];
        const toCSV = (headers: string[], rows: string[][]) =>
            makeCSV(headers, current?.truncated ? [...rows, [t("reports.cutOff")]] : rows);
        if (tab === "warehouse" && warehouseReport) {
            const csv = toCSV(
                ["Name", "Location", "Total capacity", "Used Capacity", "Utilization %", "Status", "Allocations"],
                warehouseReport.warehouses.map((w) => [
                    w.name, w.location, String(w.totalCapacity), String(w.usedCapacity),
                    `${w.utilizationPercent}%`, w.status, String(w.totalAllocations)
                ])
            );
            downloadCSV("warehouse_report.csv", csv);
        } else if (tab === "allocation" && allocationReport) {
            const csv = toCSV(
                ["Group", "Count", "Total quantity", "Avg Quantity"],
                allocationReport.groups.map((a) => [
                    a.groupKey, String(a.count), round2(a.totalQuantity), round2(a.avgQuantity)
                ])
            );
            downloadCSV("allocation_report.csv", csv);
        } else if (tab === "resource" && resourceReport) {
            const csv = toCSV(
                ["Name", "Type", "Stock", "Used", "Avg Daily", "Days Until Depletion"],
                resourceReport.resources.map((r) => [
                    r.name, r.type, String(r.currentStock), String(r.totalUsed),
                    String(r.avgDailyUsage), r.daysUntilDepletion !== null ? String(r.daysUntilDepletion) : "N/A"
                ])
            );
            downloadCSV("resource_usage_report.csv", csv);
        } else if (tab === "item" && itemReport) {
            const csv = toCSV(
                ["Name", "Status", "Quantity", "Allocations", "Allocation Rate %", "Resources"],
                itemReport.items.map((c) => [
                    c.name, c.status, String(c.totalQuantity), String(c.allocationCount),
                    String(c.allocationRate), String(c.resourceCount)
                ])
            );
            downloadCSV("item_report.csv", csv);
        } else if (tab === "dashboard" && dashboardSummary) {
            const csv = toCSV(
                ["Metric", "Value"],
                [
                    ["Total warehouses", String(dashboardSummary.summary.totalWarehouses)],
                    ["Total items", String(dashboardSummary.summary.totalItems)],
                    ["Total allocations", String(dashboardSummary.summary.totalAllocations)],
                    ["Avg Utilization %", String(dashboardSummary.summary.avgUtilization)],
                ]
            );
            downloadCSV("dashboard_summary.csv", csv);
        } else if (tab === "valuation" && valuationReport) {
            const csv = toCSV(
                ["Kind", "Name", "Quantity", "Unit cost", "Total value"],
                [
                    ...valuationReport.items.map((r) => ["Item", r.name, round2(r.quantity), String(r.unitCost), String(r.totalValue)]),
                    ...valuationReport.resources.map((r) => ["Supply", r.name, round2(r.stockQuantity), String(r.unitCost), String(r.totalValue)]),
                    ["Total", valuationReport.method, "", "", String(valuationReport.totalInventoryValue)],
                ]
            );
            downloadCSV("valuation_report.csv", csv);
        }
    }

    async function handleExportPDF() {
        const orgName = selectedOrganization?.name || "Unknown";
        const shown = { dashboard: dashboardSummary, warehouse: warehouseReport, allocation: allocationReport, resource: resourceReport, item: itemReport, valuation: valuationReport }[tab];
        // The PDF font only has Latin letters; the browser's own "Save as PDF" has all of them.
        // eslint-disable-next-line no-control-regex
        if (/[^\u0000-\u024F\u2000-\u206F]/.test(orgName + JSON.stringify(shown ?? ""))) {
            addToast(t("reports.pdfNoHindi"), "info");
            return;
        }
        const range = tab !== "dashboard" ? { start: startDate, end: endDate } : undefined;
        try {
            const pdf = await import("../utils/pdfExport");
            let exported = false;
            if (tab === "warehouse" && warehouseReport) {
                pdf.exportWarehouseReportPDF(warehouseReport, orgName, range);
                exported = true;
            } else if (tab === "allocation" && allocationReport) {
                pdf.exportAllocationReportPDF(allocationReport, orgName, groupBy, range);
                exported = true;
            } else if (tab === "resource" && resourceReport) {
                pdf.exportResourceReportPDF(resourceReport, orgName, range);
                exported = true;
            } else if (tab === "item" && itemReport) {
                pdf.exportItemReportPDF(itemReport, orgName, range);
                exported = true;
            } else if (tab === "dashboard" && dashboardSummary) {
                pdf.exportDashboardSummaryPDF(dashboardSummary, orgName);
                exported = true;
            } else if (tab === "valuation" && valuationReport) {
                pdf.exportValuationReportPDF(valuationReport, orgName);
                exported = true;
            }
            if (!exported) {
                addToast(t("reports.nothingToExportForThis"), "error");
                return;
            }
            addToast(t("reports.pdfReportDownloaded"), "success");
        } catch {
            addToast(t("reports.failedToGeneratePdf"), "error");
        }
    }

    const tabs: { key: Tab; label: string; icon: typeof Warehouse }[] = [
        { key: "dashboard", get label() { return i18n.t("nav.dashboard"); }, icon: FileBarChart2 },
        { key: "warehouse", get label() { return i18n.t("nav.warehouses"); }, icon: Warehouse },
        { key: "allocation", get label() { return i18n.t("nav.allocations"); }, icon: GitMerge },
        { key: "resource", get label() { return i18n.t("nav.resources"); }, icon: FlaskConical },
        { key: "item", get label() { return i18n.t("nav.items"); }, icon: TrendingUp },
        { key: "valuation", get label() { return i18n.t("reports.valuation"); }, icon: FileText },
    ];

    const UTIL_COLOR = (pct: number) => pct > 95 ? "var(--chart-danger)" : pct > 80 ? "var(--chart-3)" : "var(--chart-1)";

    // Loading states
    const isLoading = !(rangeProblem && tab !== "dashboard" && tab !== "valuation") && (
        (tab === "dashboard" && !dashboardSummary) ||
        (tab === "warehouse" && !warehouseReport) ||
        (tab === "allocation" && !allocationReport) ||
        (tab === "resource" && !resourceReport) ||
        (tab === "item" && !itemReport) ||
        (tab === "valuation" && !valuationReport));

    if (!selectedOrganization) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="text-center">
                    <AlertCircle className="mx-auto mb-3" style={{ color: "var(--text-muted)" }} size={32} />
                    <p style={{ color: "var(--text-muted)" }}>{t("reports.pleaseSelectAnOrganization")}</p>
                </div>
            </div>
        );
    }

    if (isLoading) {
        return (
            <SkeletonPage />
        );
    }

    return (
        <div className="space-y-5">
            <PageHeader
                title={t("nav.reports")}
                description={t("pageText.reportsSubtitle")}
                actions={
                    <>
                        <Button variant="secondary" onClick={() => window.print()}>
                            <Printer size={14} aria-hidden="true" />
                            {t("reports.print")}
                        </Button>
                        <Button variant="secondary" onClick={handleExportPDF}>
                            <FileText size={14} aria-hidden="true" />
                            {t("reports.exportPdf")}
                        </Button>
                        <Button variant="primary" onClick={handleExport}>
                            <Download size={14} aria-hidden="true" />
                            {t("auditLog.exportCsv")}
                        </Button>
                    </>
                }
            />

            {/* Tabs */}
            <div className="no-print">
            <Tabs
                ariaLabel={t("ui.reportTypes")}
                value={tab}
                onChange={setTab}
                items={tabs.map(({ key, label, icon: Icon }) => ({ id: key, label, icon: <Icon size={14} aria-hidden="true" /> }))}
            />
            </div>

            {/* Date Range + GroupBy for Allocation */}
            {tab !== "dashboard" && (
                <div className="no-print flex items-center justify-between flex-wrap gap-3">
                    {tab !== "valuation" && <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Calendar size={15} style={{ color: "var(--text-muted)" }} />
                        <input
                            type="date"
                            aria-label={t("reports.startDate")}
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                            className="input text-sm w-auto min-w-0"
                        />
                        <span aria-hidden="true" style={{ color: "var(--text-muted)" }}>–</span>
                        <input
                            type="date"
                            aria-label={t("reports.endDate")}
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className="input text-sm w-auto min-w-0"
                        />
                    </div>}

                    {tab === "allocation" && (
                        <div className="flex items-center gap-2">
                            <span className="text-[13px] font-medium" style={{ color: "var(--text-secondary)" }}>{t("reports.groupBy")}</span>
                            {(["item", "warehouse", "date"] as GroupBy[]).map((g) => (
                                <button
                                    key={g}
                                    type="button"
                                    aria-pressed={groupBy === g}
                                    onClick={() => setGroupBy(g)}
                                    className={`px-3 py-1.5 text-sm font-medium rounded-lg transition-colors capitalize ${groupBy === g
 ? "bg-[var(--ink)] text-[var(--surface)]"
                                        : "bg-[var(--surface)] text-[var(--text-secondary)] border border-[var(--border)] hover:bg-[var(--surface-hover)]"
                                        }`}
                                >
                                    {g}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {rangeProblem && tab !== "dashboard" && tab !== "valuation" && (
                <p role="alert" className="text-sm text-[var(--status-danger-text)]">{rangeProblem}</p>
            )}

            {[dashboardSummary, warehouseReport, allocationReport, resourceReport, itemReport, valuationReport].some((r) => r?.truncated) && (
                <div role="status" className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)]">
                    {t("reports.partial")}
                </div>
            )}

            {/* DASHBOARD TAB */}
            {tab === "dashboard" && dashboardSummary && (
                <>
                    {/* Summary Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*:last-child:nth-child(odd)]:col-span-1">
                        <KPI label={t("reports.totalOf", { name: domain.terms.warehouses.toLowerCase() })} value={dashboardSummary.summary.totalWarehouses} icon={<Warehouse size={17} />} />
                        <KPI label={t("reports.totalOf", { name: domain.terms.items.toLowerCase() })} value={dashboardSummary.summary.totalItems} icon={<TrendingUp size={17} />} />
                        <KPI label={t("reports.totalOf", { name: domain.terms.allocations.toLowerCase() })} value={dashboardSummary.summary.totalAllocations} icon={<GitMerge size={17} />} />
                        <KPI label={t("heatmap.avgUtilization")} value={`${dashboardSummary.summary.avgUtilization.toFixed(1)}%`} icon={<FileBarChart2 size={17} />} />
                        <KPI label={t("reports.inventoryValuation")} value={formatCurrency(totalValuation, selectedOrganization)} icon={<TrendingUp size={17} />} />
                    </div>

                    {/* Warehouse Utilization Chart */}
                    {dashboardSummary.warehouseUtilization && dashboardSummary.warehouseUtilization.length > 0 && (
                        <div className="card p-6 min-w-0 overflow-hidden">
                            <h2 className="font-display font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2">
                                <Warehouse size={18} style={{ color: "var(--accent)" }} /> {t("dashboard.warehouseUtilization")}
                            </h2>
                            <ResponsiveContainer width="100%" height={260}>
                                <BarChart data={dashboardSummary.warehouseUtilization} barSize={56} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                                    <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} />
                                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                                    <Tooltip formatter={(v) => [`${v}%`, "Utilization"]} />
                                    <Bar dataKey="utilization" name="Utilization %" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                                        {dashboardSummary.warehouseUtilization.map((entry, i) => (
                                            <Cell key={i} fill={UTIL_COLOR(entry.utilization)} />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}

                    {/* Resource Status */}
                    {dashboardSummary.resourceStatus && (
                        <div className="card overflow-hidden">
                            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center gap-2">
                                <FlaskConical size={16} style={{ color: "var(--accent)" }} />
                                <h2 className="font-display font-semibold text-sm text-[var(--text-primary)]">{t("reports.resourceStockBreakdown")}</h2>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--border)]">
                                <div className="p-5 flex items-center justify-between">
                                    <div className="flex items-center gap-2.5">
                                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--status-success-text)" }} />
                                        <span className="text-sm font-medium text-[var(--text-secondary)]">{t("reports.inStock")}</span>
                                    </div>
                                    <span className="text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                                        {dashboardSummary.resourceStatus.inStock || 0}
                                    </span>
                                </div>
                                <div className="p-5 flex items-center justify-between">
                                    <div className="flex items-center gap-2.5">
                                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--status-warning-text)" }} />
                                        <span className="text-sm font-medium text-[var(--text-secondary)]">{t("reports.lowStock")}</span>
                                    </div>
                                    <span className="text-2xl font-semibold tabular-nums text-[var(--status-warning-text)]">
                                        {dashboardSummary.resourceStatus.lowStock || 0}
                                    </span>
                                </div>
                                <div className="p-5 flex items-center justify-between">
                                    <div className="flex items-center gap-2.5">
                                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--status-danger-text)" }} />
                                        <span className="text-sm font-medium text-[var(--text-secondary)]">{t("reports.outOfStock")}</span>
                                    </div>
                                    <span className="text-2xl font-semibold tabular-nums text-[var(--status-danger-text)]">
                                        {dashboardSummary.resourceStatus.outOfStock || 0}
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}

            {/* WAREHOUSE TAB */}
            {tab === "warehouse" && warehouseReport && (
                <>
                    {/* Utilization Chart */}
                    {warehouseReport.warehouses && warehouseReport.warehouses.length > 0 && (
                        <div className="card p-6 min-w-0 overflow-hidden">
                            <h2 className="font-display font-semibold text-[var(--text-primary)] mb-4">{t("reports.warehouseUtilization")}</h2>
                            <ResponsiveContainer width="100%" height={250}>
                                <BarChart data={warehouseReport.warehouses} barSize={40}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
                                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                                    <YAxis tick={{ fontSize: 11 }} />
                                    <Tooltip />
                                    <Bar dataKey="utilizationPercent" name="Utilization %" radius={[4, 4, 0, 0]}>
                                        {warehouseReport.warehouses.map((w, i) => (
                                            <Cell key={i} fill={UTIL_COLOR(w.utilizationPercent)} />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}

                    {/* Warehouse Table */}
                    <div className="card overflow-hidden">
                        <table className="w-full text-sm">
                            <thead>
                                <tr style={{ background: "var(--surface-hover)", borderBottom: "1px solid var(--border)" }}>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.name")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.location")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.totalCapacity")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.usedCapacity")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.utilization")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.status")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("nav.allocations")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {!warehouseReport.warehouses || warehouseReport.warehouses.length === 0 ? (
                                    <tr><td colSpan={7} className="text-center py-10" style={{ color: "var(--text-muted)" }}>{t("reports.noWarehousesFound")}</td></tr>
                                ) : warehouseReport.warehouses.map((w) => (
                                    <tr key={w.warehouseId} className="table-row" style={{ borderBottom: "1px solid var(--border-light)" }}>
                                        <td className="px-5 py-3 font-medium text-[var(--text-primary)]">{w.name}</td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-muted)" }}>{w.location}</td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{w.totalCapacity.toLocaleString()}</td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{w.usedCapacity.toLocaleString()}</td>
                                        <td className="px-5 py-3">
                                            <div className="flex items-center gap-2">
                                                <div className="w-16 bg-[var(--surface-subtle)] rounded-full h-2">
                                                    <div
                                                        className="h-2 rounded-full"
                                                        style={{ width: `${Math.min(w.utilizationPercent, 100)}%`, backgroundColor: UTIL_COLOR(w.utilizationPercent) }}
                                                    />
                                                </div>
                                                <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>{w.utilizationPercent}%</span>
                                            </div>
                                        </td>
                                        <td className="px-5 py-3">
                                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${w.status === "critical" ? "bg-[var(--status-danger-bg)]  text-[var(--status-danger-text)] " : w.status === "warning" ? "bg-[var(--status-warning-bg)]  text-[var(--status-warning-text)] " : "bg-[var(--status-success-bg)]  text-[var(--status-success-text)] "
                                                }`}>
                                                {w.status}
                                            </span>
                                        </td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{w.totalAllocations}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}

            {/* ALLOCATION TAB */}
            {tab === "allocation" && allocationReport && (
                <>
                    {/* Trend Chart */}
                    {allocationReport.groups && allocationReport.groups.length > 0 && (
                        <div className="card p-6 min-w-0 overflow-hidden">
                            <h2 className="font-display font-semibold text-[var(--text-primary)] mb-4">
                                {t("reports.allocationTrendsGroupedBy")} {groupBy})
                            </h2>
                            <ResponsiveContainer width="100%" height={250}>
                                <LineChart data={allocationReport.groups}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
                                    <XAxis dataKey="groupKey" tick={{ fontSize: 11 }} />
                                    <YAxis tick={{ fontSize: 11 }} />
                                    <Tooltip />
                                    <Legend />
                                    <Line type="monotone" dataKey="totalQuantity" name="Total quantity" stroke="#7c3aed" strokeWidth={2} />
                                    <Line type="monotone" dataKey="count" name="Count" stroke="#3b82f6" strokeWidth={2} />
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                    )}

                    {/* Allocation Table */}
                    <div className="card overflow-hidden">
                        <table className="w-full text-sm">
                            <thead>
                                <tr style={{ background: "var(--surface-hover)", borderBottom: "1px solid var(--border)" }}>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.group")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.count")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.totalQuantity")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.avgQuantity")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {!allocationReport.groups || allocationReport.groups.length === 0 ? (
                                    <tr><td colSpan={4} className="text-center py-10" style={{ color: "var(--text-muted)" }}>{t("reports.noAllocationsInThisDate")}</td></tr>
                                ) : allocationReport.groups.map((a, idx) => (
                                    <tr key={idx} className="table-row" style={{ borderBottom: "1px solid var(--border-light)" }}>
                                        <td className="px-5 py-3 font-medium text-[var(--text-primary)]">{a.groupKey}</td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{a.count}</td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{a.totalQuantity.toLocaleString()}</td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{a.avgQuantity.toFixed(2)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}

            {/* RESOURCE TAB */}
            {tab === "resource" && resourceReport && (
                <>
                    {/* Stock Chart */}
                    {resourceReport.resources && resourceReport.resources.length > 0 && (
                        <div className="card p-6 min-w-0 overflow-hidden">
                            <h2 className="font-display font-semibold text-[var(--text-primary)] mb-4">{t("dashboard.resourceStockLevels")}</h2>
                            <ResponsiveContainer width="100%" height={250}>
                                <BarChart data={resourceReport.resources} barSize={40}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
                                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                                    <YAxis tick={{ fontSize: 11 }} />
                                    <Tooltip />
                                    <Bar dataKey="currentStock" name="Current stock" radius={[4, 4, 0, 0]}>
                                        {resourceReport.resources.map((r, i) => (
                                            <Cell
                                                key={i}
                                                fill={r.currentStock === 0 ? "#dc2626" : r.currentStock < 50 ? "#d97706" : "#16a34a"}
                                            />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}

                    {/* Resource Table with Depletion Warnings */}
                    <div className="card overflow-hidden">
                        <table className="w-full text-sm">
                            <thead>
                                <tr style={{ background: "var(--surface-hover)", borderBottom: "1px solid var(--border)" }}>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.name")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("customFieldsPage.type")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.currentStock")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("heatmap.totalUsed")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.avgDailyUsage")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.daysUntilDepletion")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {!resourceReport.resources || resourceReport.resources.length === 0 ? (
                                    <tr><td colSpan={6} className="text-center py-10" style={{ color: "var(--text-muted)" }}>{t("reports.noResourcesFound")}</td></tr>
                                ) : resourceReport.resources.map((r) => (
                                    <tr key={r.resourceId} className="table-row" style={{ borderBottom: "1px solid var(--border-light)" }}>
                                        <td className="px-5 py-3 font-medium text-[var(--text-primary)]">{r.name}</td>
                                        <td className="px-5 py-3">
                                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${r.type === "FERTILIZER" ? "bg-[var(--status-success-bg)]  text-[var(--status-success-text)] " : "bg-[var(--status-warning-bg)]  text-[var(--status-warning-text)] "
                                                }`}>
                                                {r.type}
                                            </span>
                                        </td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{r.currentStock.toLocaleString()}</td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{r.totalUsed.toLocaleString()}</td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{r.avgDailyUsage.toFixed(2)}</td>
                                        <td className="px-5 py-3">
                                            {r.daysUntilDepletion !== null ? (
                                                <div className="flex items-center gap-2">
                                                    {r.daysUntilDepletion < 7 && (
                                                        <AlertCircle className="text-[var(--status-danger-text)]" size={14} />
                                                    )}
                                                    <span className={r.daysUntilDepletion < 7 ? "text-[var(--status-danger-text)] font-medium" : ""}>
                                                        {r.daysUntilDepletion} days
                                                    </span>
                                                </div>
                                            ) : (
                                                <span style={{ color: "var(--text-muted)" }}>{t("reports.nA")}</span>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}

            {/* CROP TAB */}
            {tab === "item" && itemReport && (
                <>
                    {/* Distribution Pie Chart */}
                    {itemReport.items && itemReport.items.length > 0 && (
                        <div className="card p-6 min-w-0 overflow-hidden">
                            <h2 className="font-display font-semibold text-[var(--text-primary)] mb-4">{t("reports.itemDistribution")}</h2>
                            <ResponsiveContainer width="100%" height={300}>
                                <PieChart>
                                    <Pie
                                        data={itemReport.items}
                                        dataKey="totalQuantity"
                                        nameKey="name"
                                        cx="50%"
                                        cy="50%"
                                        outerRadius={100}
                                        label={({ name, value }: { name?: string; value?: number }) => `${name ?? ''}: ${value ?? 0}`}
                                    >
                                        {itemReport.items.map((_, index) => (
                                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                        ))}
                                    </Pie>
                                    <Tooltip />
                                    <Legend />
                                </PieChart>
                            </ResponsiveContainer>
                        </div>
                    )}

                    {/* Item Table with Performance Metrics */}
                    <div className="card overflow-hidden">
                        <table className="w-full text-sm">
                            <thead>
                                <tr style={{ background: "var(--surface-hover)", borderBottom: "1px solid var(--border)" }}>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.name")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.status")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.totalQuantity")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("nav.allocations")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.allocationRate")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.resourcesUsed")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {!itemReport.items || itemReport.items.length === 0 ? (
                                    <tr><td colSpan={6} className="text-center py-10" style={{ color: "var(--text-muted)" }}>{t("reports.noItemsFound")}</td></tr>
                                ) : itemReport.items.map((c) => (
                                    <tr key={c.itemId} className="table-row" style={{ borderBottom: "1px solid var(--border-light)" }}>
                                        <td className="px-5 py-3 font-medium text-[var(--text-primary)]">{c.name}</td>
                                        <td className="px-5 py-3">
                                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${c.status === "PLANTED" ? "bg-[var(--status-success-bg)]  text-[var(--status-success-text)] " :
                                                c.status === "GROWING" ? "bg-[var(--status-info-bg)]  text-[var(--status-info-text)] " :
                                                c.status === "HARVESTED" ? "bg-[var(--status-warning-bg)]  text-[var(--status-warning-text)] " :
                                                    "bg-[var(--accent-subtle)] text-[var(--accent-text)]"
                                                }`}>
                                                {c.status}
                                            </span>
                                        </td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{c.totalQuantity.toLocaleString()}</td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{c.allocationCount}</td>
                                        <td className="px-5 py-3">
                                            <div className="flex items-center gap-2">
                                                {c.allocationRate > 75 ? (
                                                    <TrendingUp className="text-[var(--status-success-text)]" size={14} />
                                                ) : c.allocationRate < 25 ? (
                                                    <TrendingDown className="text-[var(--status-danger-text)]" size={14} />
                                                ) : null}
                                                <span>{c.allocationRate.toFixed(1)}%</span>
                                            </div>
                                        </td>
                                        <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{c.resourceCount}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}

            {/* VALUATION TAB */}
            {tab === "valuation" && valuationReport && (
                <div className="space-y-5">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="text-xs text-[var(--text-muted)]">
                            {t("reports.activeMethod")} <strong className="text-[var(--text-primary)]">{valuationReport.method}</strong>
                        </div>
                        <select
                            value={valMethod}
                            onChange={(e) => setValMethod(e.target.value as ValuationMethod | "DEFAULT")}
                            className="input text-xs w-48"
                            aria-label={t("reports.overrideValuationMethod")}
                        >
                            <option value="DEFAULT">{t("reports.organizationDefault")}</option>
                            <option value="FIFO">FIFO</option>
                            <option value="FEFO">FEFO</option>
                            <option value="WEIGHTED_AVG">{t("reports.weightedAverage")}</option>
                        </select>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <KPI label={`${domain.terms.items} Value`} value={formatCurrency(valuationReport.totalItemsValue, selectedOrganization)} />
                        <KPI label={`${domain.terms.resources} Value`} value={formatCurrency(valuationReport.totalResourcesValue, selectedOrganization)} />
                        <KPI label={t("reports.totalInventoryValue")} value={formatCurrency(valuationReport.totalInventoryValue, selectedOrganization)} />
                    </div>
                    <div className="card overflow-hidden">
                        <table className="w-full text-sm">
                            <thead>
                                <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--surface-hover)" }}>
                                    <th scope="col" className="text-left px-5 py-3 text-xs font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.name")}</th>
                                    <th scope="col" className="text-left px-5 py-3 text-xs font-semibold " style={{ color: "var(--text-muted)" }}>{t("customFieldsPage.type")}</th>
                                    <th scope="col" className="text-right px-5 py-3 text-xs font-semibold " style={{ color: "var(--text-muted)" }}>{t("salesOrders.qty")}</th>
                                    <th scope="col" className="text-right px-5 py-3 text-xs font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.unitCost")}</th>
                                    <th scope="col" className="text-right px-5 py-3 text-xs font-semibold " style={{ color: "var(--text-muted)" }}>{t("reports.totalValue")}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {valuationReport.items.map((row) => (
                                    <tr key={row.itemId} className="table-row" style={{ borderBottom: "1px solid var(--border-light)" }}>
                                        <td className="px-5 py-3 font-medium text-[var(--text-primary)]">{row.name}</td>
                                        <td className="px-5 py-3 text-xs text-[var(--text-muted)]">{domain.terms.item}</td>
                                        <td className="px-5 py-3 text-right tabular-nums">{row.quantity.toLocaleString()}</td>
                                        <td className="px-5 py-3 text-right tabular-nums">{formatCurrency(row.unitCost, selectedOrganization)}</td>
                                        <td className="px-5 py-3 text-right font-semibold tabular-nums">{formatCurrency(row.totalValue, selectedOrganization)}</td>
                                    </tr>
                                ))}
                                {valuationReport.resources.map((row) => (
                                    <tr key={row.resourceId} className="table-row" style={{ borderBottom: "1px solid var(--border-light)" }}>
                                        <td className="px-5 py-3 font-medium text-[var(--text-primary)]">{row.name}</td>
                                        <td className="px-5 py-3 text-xs text-[var(--text-muted)]">{domain.terms.resource}</td>
                                        <td className="px-5 py-3 text-right tabular-nums">{row.stockQuantity.toLocaleString()}</td>
                                        <td className="px-5 py-3 text-right tabular-nums">{formatCurrency(row.unitCost, selectedOrganization)}</td>
                                        <td className="px-5 py-3 text-right font-semibold tabular-nums">{formatCurrency(row.totalValue, selectedOrganization)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Summary footer */}
            <div className="card p-4">
                <div className="flex items-center justify-between text-sm flex-wrap gap-2" style={{ color: "var(--text-muted)" }}>
                    <span>
                        {tab === "dashboard" && dashboardSummary && `${dashboardSummary.summary.totalWarehouses} ${domain.terms.warehouses.toLowerCase()}, ${dashboardSummary.summary.totalItems} ${domain.terms.items.toLowerCase()}`}
                        {tab === "warehouse" && warehouseReport && `${warehouseReport.warehouses?.length || 0} ${domain.terms.warehouses.toLowerCase()}`}
                        {tab === "allocation" && allocationReport && t("reports.groupCount", { count: allocationReport.groups?.length || 0 })}
                        {tab === "resource" && resourceReport && `${resourceReport.resources?.length || 0} ${domain.terms.resources.toLowerCase()}`}
                        {tab === "item" && itemReport && `${itemReport.items?.length || 0} ${domain.terms.items.toLowerCase()}`}
                        {tab === "valuation" && valuationReport && `${valuationReport.items.length} ${domain.terms.items.toLowerCase()}, ${valuationReport.resources.length} ${domain.terms.resources.toLowerCase()} (${valuationReport.method})`}
                    </span>
                    <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {t("reports.reportGenerated")} {formatDateTime(openedAt, selectedOrganization?.timezone)}
                    </span>
                </div>
            </div>
        </div>
    );
}
