import { describeAction, detailSummary, humanKey } from "../utils/activityText";
import { formatDateTime, sortableDateTime } from "../i18n";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { useTranslation } from "react-i18next";
import { useState, useMemo } from "react";
import { ClipboardList, Download } from "lucide-react";
import { useOrganization } from "../contexts/OrganizationContext";
import { useToast } from "../components/Toast";
import SearchBar from "../components/SearchBar";
import Pagination from "../components/Pagination";
import EmptyState from "../components/EmptyState";
import { SkeletonTable } from "../components/Skeleton";
import { PageHeader, Button } from "../components/ui";
import { usePagination } from "../hooks/usePagination";
import { exportToCsv } from "../utils/exportUtils";

const ACTION_COLORS: Record<string, string> = {
  CREATE_WAREHOUSE: "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  ",
  UPDATE_WAREHOUSE: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  ",
  DELETE_WAREHOUSE: "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]  ",
  CREATE_CROP: "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  ",
  UPDATE_CROP: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  ",
  DELETE_CROP: "bg-rose-100 text-rose-700 dark:bg-rose-900 dark:text-rose-300",
  CREATE_RESOURCE: "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  ",
  UPDATE_RESOURCE: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  ",
  DELETE_RESOURCE: "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  ",
  ALLOCATION_CREATED: "bg-[var(--accent-subtle)] text-[var(--accent-text)]",
  ALLOCATION_DELETED: "bg-[var(--surface-subtle)] text-[var(--text-secondary)]  ",
  UPDATE_CROP_STATUS: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  ",
  RESTOCK_RESOURCE: "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  ",
  DEDUCT_RESOURCE: "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  ",
  LINK_RESOURCE: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]",
  UNLINK_RESOURCE: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]",
};

const LIMIT = 1000;
const ENTITY_TYPES = ["warehouse", "storageBin", "item", "resource", "supplier", "allocation", "transfer", "lot", "purchaseOrder", "salesOrder", "workOrder", "cycleCount", "user", "organization", "apiKey", "webhook"];

/** Colour by what the action did: additions green, removals red, everything else quiet. */
function verbTone(action: string): string {
  const a = action.toUpperCase();
  if (/^(CREATE|CREATED|ADD|ADDED|APPROVE|APPROVED|RECEIVE|ALLOCATE)/.test(a)) return "bg-[var(--status-success-bg)] text-[var(--status-success-text)]";
  if (/^(DELETE|DELETED|REMOVE|REMOVED|REJECT|CANCEL|DEALLOCATE)/.test(a)) return "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]";
  return "bg-[var(--surface-subtle)] text-[var(--text-secondary)]";
}

export default function AuditLogPage() {
  const { t } = useTranslation();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const { addToast } = useToast();
  const [search, setSearch] = useState("");
  const [entityType, setEntityType] = useState("");
  const [performedBy, setPerformedBy] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const members = useQuery(api.users.listUsers, currentOrgId ? { organizationId: currentOrgId } : "skip");
  const swapped = Boolean(from && to && from > to);
  const loaded = useQuery(
    api.auditLogs.listAuditLogs,
    currentOrgId && !swapped
      ? {
          organizationId: currentOrgId,
          limit: LIMIT,
          entityType: entityType || undefined,
          performedBy: performedBy ? (performedBy as Id<"users">) : undefined,
          startDate: from ? new Date(`${from}T00:00:00`).getTime() : undefined,
          endDate: to ? new Date(`${to}T23:59:59.999`).getTime() : undefined,
        }
      : "skip"
  );
  const isLoading = loaded === undefined && !swapped;
  const auditLogs = useMemo(() => loaded ?? [], [loaded]);
  const isFiltered = Boolean(search || entityType || performedBy || from || to);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter((l) =>
      [l.action, describeAction(l.action), l.performedByName, l.performedByEmail, humanKey(l.entityType), detailSummary(l.details, 20)].some((x) => x.toLowerCase().includes(q))
    );
  }, [auditLogs, search]);

  const {
    paginatedData,
    currentPage,
    itemsPerPage,
    setPage,
    setItemsPerPage,
  } = usePagination(filtered, { initialPage: 1, itemsPerPage: 15, resetKey: [search, entityType, performedBy, from, to].join("|") });

  function handleExport() {
    const headers = [t("auditLog.timestamp"), t("auditLog.action"), t("auditLog.entity"), t("auditLog.details"), t("auditLog.performedBy"), t("auditLog.email")];
    const rows = filtered.map((l) => [
      sortableDateTime(l.timestamp, selectedOrganization?.timezone),
      describeAction(l.action),
      humanKey(l.entityType),
      detailSummary(l.details, 20),
      l.performedByName,
      l.performedByEmail,
    ]);
    if (auditLogs.length >= LIMIT) rows.push([t("auditLog.capped", { count: LIMIT })]);
    exportToCsv(headers, rows, `audit_log_${new Date().toISOString().split("T")[0]}.csv`);
    addToast(t("auditLog.auditLogExportedToCsv"), "success");
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("nav.auditLog")}
        description={auditLogs.length >= LIMIT ? t("auditLog.capped", { count: LIMIT }) : t("auditLog.shown", { count: filtered.length })}
        actions={
          <Button variant="secondary" onClick={handleExport}>
            <Download size={14} aria-hidden="true" />
            {t("auditLog.exportCsv")}
          </Button>
        }
      />

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <SearchBar
          placeholder={t("auditLog.searchLogs")}
          onSearch={setSearch}
          delay={300}
          className="flex-1 min-w-48"
        />
        <select className="input w-auto max-w-full text-sm" aria-label={t("auditLog.entity")} value={entityType} onChange={(e) => setEntityType(e.target.value)}>
          <option value="">{t("auditLog.everything")}</option>
          {ENTITY_TYPES.map((x) => <option key={x} value={x}>{humanKey(x)}</option>)}
        </select>
        <select className="input w-auto max-w-full text-sm sm:max-w-64" aria-label={t("auditLog.performedBy")} value={performedBy} onChange={(e) => setPerformedBy(e.target.value)}>
          <option value="">{t("auditLog.everyone")}</option>
          {(members ?? []).map((m) => <option key={m._id} value={m._id}>{m.name || m.email}</option>)}
        </select>
        <input type="date" className="input w-auto text-sm" aria-label={t("reports.startDate")} value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" className="input w-auto text-sm" aria-label={t("reports.endDate")} value={to} onChange={(e) => setTo(e.target.value)} />
      </div>

      {swapped && <p role="alert" className="text-sm text-[var(--status-danger-text)]">{t("reports.datesSwapped")}</p>}
      {isLoading ? (
        <SkeletonTable rows={6} cols={4} />
      ) : auditLogs.length === 0 && !isFiltered ? (
        <EmptyState icon={<ClipboardList size={28} />} title={t("auditLog.noAuditEntriesYet")} description={t("pageText.auditEmpty")} />
      ) : (
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--surface-hover)" }}>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("auditLog.timestamp")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("auditLog.action")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("auditLog.entity")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("auditLog.performedBy")}</th>
            </tr>
          </thead>
          <tbody>
            {paginatedData.items.length === 0 && (
              <tr><td colSpan={4} className="text-center py-10" style={{ color: "var(--text-muted)" }}>{t("auditLog.noLogsMatchYourFilters")}</td></tr>
            )}
            {paginatedData.items.map((l) => (
              <tr key={l._id} className="table-row" style={{ borderBottom: "1px solid var(--border-light)" }}>
                <td className="px-5 py-3 whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                  {formatDateTime(l.timestamp, selectedOrganization?.timezone)}
                </td>
                <td className="px-5 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${ACTION_COLORS[l.action] ?? verbTone(l.action ?? "")}`}>
                    {describeAction(l.action ?? "")}
                  </span>
                </td>
                <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>
                  {humanKey(l.entityType)}
                  <span className="block max-w-md break-words text-xs text-[var(--text-muted)]">{detailSummary(l.details, 6)}</span>
                </td>
                <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{l.performedByName}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Pagination */}
        {paginatedData.totalPages > 1 && (
          <Pagination
            currentPage={currentPage}
            totalPages={paginatedData.totalPages}
            totalItems={paginatedData.totalItems}
            itemsPerPage={itemsPerPage}
            hasNext={paginatedData.hasNext}
            hasPrev={paginatedData.hasPrev}
            onPageChange={setPage}
            onItemsPerPageChange={setItemsPerPage}
            showItemsPerPage={true}
          />
        )}
      </div>
      )}
    </div>
  );
}
