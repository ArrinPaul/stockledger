import { describeAction } from "../utils/activityText";
import { formatDate } from "../utils/formatDate";
import { useTranslation } from "react-i18next";
import { useState, useMemo } from "react";
import { ClipboardList, Download } from "lucide-react";
import { useData } from "../contexts/DataContext";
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
  SEED_DATA: "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  ",
};

// "crop" is the pre-rename name of "item"; older audit entries still carry it.
const ENTITY_FILTERS = ["ALL", "warehouse", "item", "crop", "resource", "allocation", "user"];

/** The name of what changed, when the log recorded one (items, warehouses, announcements and more do). */
function entityName(details: unknown): string {
  if (!details || typeof details !== "object") return "";
  const d = details as Record<string, unknown>;
  for (const k of ["name", "title", "itemName", "warehouseName", "lotNumber"]) if (typeof d[k] === "string") return d[k] as string;
  return "";
}

/** Colour by what the action did: additions green, removals red, everything else quiet. */
function verbTone(action: string): string {
  const a = action.toUpperCase();
  if (/^(CREATE|CREATED|ADD|ADDED|APPROVE|APPROVED|RECEIVE|ALLOCATE)/.test(a)) return "bg-[var(--status-success-bg)] text-[var(--status-success-text)]";
  if (/^(DELETE|DELETED|REMOVE|REMOVED|REJECT|CANCEL|DEALLOCATE)/.test(a)) return "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]";
  return "bg-[var(--surface-subtle)] text-[var(--text-secondary)]";
}

export default function AuditLogPage() {
  const { t } = useTranslation();
  const { auditLogs, isLoading } = useData();
  const { addToast } = useToast();
  const [search, setSearch] = useState("");
  const [entityFilter, setEntityFilter] = useState("ALL");

  const filtered = useMemo(() => {
    return auditLogs.filter((l) => {
      const matchSearch = !search ||
        (l.action ?? "").toLowerCase().includes(search.toLowerCase()) ||
        (l.performedByName ?? "").toLowerCase().includes(search.toLowerCase()) ||
        (l.entityType ?? "").toLowerCase().includes(search.toLowerCase());
      const matchEntity = entityFilter === "ALL" || l.entityType === entityFilter;
      return matchSearch && matchEntity;
    });
  }, [auditLogs, search, entityFilter]);

  const sorted = useMemo(() => [...filtered].sort((a, b) => b.timestamp - a.timestamp), [filtered]);

  const {
    paginatedData,
    currentPage,
    itemsPerPage,
    setPage,
    setItemsPerPage,
  } = usePagination(sorted, { initialPage: 1, itemsPerPage: 15 });

  function handleExport() {
    const headers = ["Timestamp", "Action", "Entity Type", "Performed By"];
    const rows = sorted.map(l => [
      new Date(l.timestamp).toLocaleString(),
      l.action.replace(/_/g, " "),
      l.entityType,
      l.performedByName ?? l.performedBy
    ]);
    exportToCsv(headers, rows, `audit_log_${new Date().toISOString().split("T")[0]}.csv`);
    addToast(t("auditLog.auditLogExportedToCsv"), "success");
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("nav.auditLog")}
        description={`${sorted.length} of ${auditLogs.length} recorded operational events`}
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
          onSearch={(q) => { setSearch(q); setPage(1); }}
          delay={300}
          className="flex-1 min-w-48"
        />
        <div className="flex gap-1 flex-wrap">
          {ENTITY_FILTERS.filter((f) => f !== "crop" || auditLogs.some((l) => l.entityType === "crop")).map((f) => (
            <button key={f} type="button" aria-pressed={entityFilter === f} onClick={() => { setEntityFilter(f); setPage(1); }}
              className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors capitalize ${entityFilter === f
 ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"}`}>
              {f === "ALL" ? t("common.all", { defaultValue: "All" }) : f}
            </button>
          ))}
        </div>
      </div>

      {isLoading && auditLogs.length === 0 ? (
        <SkeletonTable rows={6} cols={4} />
      ) : auditLogs.length === 0 ? (
        <EmptyState icon={<ClipboardList size={28} />} title={t("auditLog.noAuditEntriesYet")} description={t("pageText.auditEmpty")} />
      ) : (
      <div className="card overflow-hidden">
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
                  {formatDate(l.timestamp)} {new Date(l.timestamp).toLocaleTimeString()}
                </td>
                <td className="px-5 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${ACTION_COLORS[l.action] ?? verbTone(l.action ?? "")}`}>
                    {describeAction(l.action ?? "")}
                  </span>
                </td>
                <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>
                  <span className="capitalize">{l.entityType}</span>
                  {entityName(l.details) && <span className="block text-xs text-[var(--text-muted)]">{entityName(l.details)}</span>}
                </td>
                <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>{l.performedByName ?? l.performedBy}</td>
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
