import i18n from "../i18n";
import { formatDate } from "../utils/formatDate";
import { useTranslation } from "react-i18next";
import { useState, useMemo, useId, type ReactNode } from "react";
import type { TFunction } from "i18next";
import type { FunctionReturnType } from "convex/server";
import { Link } from "react-router-dom";
import { ClipboardCheck, Plus, CheckCircle2, XCircle, Clock, FileCheck2 } from "lucide-react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { useData } from "../contexts/DataContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { usePermissions } from "../hooks/usePermissions";
import { useToast } from "../components/Toast";
import { getFriendlyErrorMessage } from "../utils/errors";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import Pagination from "../components/Pagination";
import { usePagination } from "../hooks/usePagination";
import { exportToCsv } from "../utils/exportUtils";
import SearchBar from "../components/SearchBar";
import EmptyState from "../components/EmptyState";
import { SkeletonTable } from "../components/Skeleton";
import { PageHeader, Button, KPI } from "../components/ui";
import { getDomainConfig } from "../config/domain";

type CycleCountStatus = "OPEN" | "SUBMITTED" | "APPROVED" | "REJECTED";

const CC_STATUS_META: Record<CycleCountStatus, { label: string; badgeClass: string }> = {
  OPEN: { get label() { return i18n.t("common.open"); }, badgeClass: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  border-[var(--status-info-border)]" },
  SUBMITTED: { get label() { return i18n.t("cycleCounts.pendingApproval"); }, badgeClass: "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  border-[var(--status-warning-border)]" },
  APPROVED: { get label() { return i18n.t("cycleCounts.approved"); }, badgeClass: "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  border-[var(--status-success-border)]" },
  REJECTED: { get label() { return i18n.t("cycleCounts.rejected"); }, badgeClass: "bg-rose-500/15 text-rose-700 border-rose-500/30" },
};

type Count = FunctionReturnType<typeof api.cycleCounts.listCycleCounts>[number];
type Line = FunctionReturnType<typeof api.cycleCounts.listCountLines>[number];

/** "Oil filter · lot OF-77-A · bin A-01": where to look, not only what to count. */
function lineLabel(line: Line, t: TFunction) {
  return [line.name ?? t("cycleCounts.deletedEntity"), line.lot && t("cycleCounts.lotNamed", { lot: line.lot }), line.bin && t("cycleCounts.binNamed", { bin: line.bin })].filter(Boolean).join(" · ");
}

/** One count with its lines. The lines are read per card, so a long history stays quick to open. */
function CountCard({ count, actions }: { count: Count; actions: (lines: Line[]) => ReactNode }) {
  const { t } = useTranslation();
  const lines = useQuery(api.cycleCounts.listCountLines, { id: count._id });
  const { selectedOrganization } = useOrganization();
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const meta = CC_STATUS_META[count.status];
  const open = count.status === "OPEN"; // the expected number stays hidden until the count is handed in
  return (
    <div className="card overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-sm font-semibold text-[var(--text-primary)]">{count.warehouseName}</span>
          <span className={`text-[11px] font-medium px-2 py-0.5 rounded border ${meta.badgeClass}`}>
            {meta.label}
          </span>
          <span className="text-xs text-[var(--text-muted)]">
            {formatDate(count.createdAt)}
          </span>
          {count.notes && <span className="text-xs text-[var(--text-secondary)]">· {count.notes}</span>}
        </div>
        <div className="flex items-center gap-2">
          {actions(lines ?? [])}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] text-[11px] text-[var(--text-muted)]">
              <th className="py-2 px-5">{t("auditLog.entity")}</th>
              <th className="py-2 px-4">{t("customFieldsPage.type")}</th>
              <th className="py-2 px-4 text-right">{t("cycleCounts.expected")}</th>
              <th className="py-2 px-4 text-right">{t("cycleCounts.counted")}</th>
              <th className="py-2 px-4 text-right">{t("cycleCounts.variance")}</th>
              <th className="py-2 px-5">{t("cycleCounts.reason")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {(lines ?? []).map((line) => (
              <tr key={line._id}>
                <td className="py-2.5 px-5 font-medium text-[var(--text-primary)]">
                  {lineLabel(line, t)}
                </td>
                <td className="py-2.5 px-4 capitalize text-[var(--text-muted)]">
                  {line.entityType === "item" ? domain.terms.item : t("cycleCounts.wholeWorkspace", { name: domain.terms.resource })}
                </td>
                <td className="py-2.5 px-4 text-right tabular-nums text-[var(--text-secondary)]">
                  {open ? "—" : line.expectedQuantity.toLocaleString()}
                </td>
                <td className="py-2.5 px-4 text-right tabular-nums text-[var(--text-primary)]">
                  {line.countedQuantity !== undefined ? line.countedQuantity.toLocaleString() : "—"}
                </td>
                <td className={`py-2.5 px-4 text-right tabular-nums font-medium ${
 open || line.variance === undefined || line.variance === 0
                    ? "text-[var(--text-muted)]"
                    : line.variance > 0
                      ? "text-[var(--status-success-text)] "
                      : "text-[var(--status-danger-text)]"
                }`}>
                  {!open && line.variance !== undefined
                    ? `${line.variance > 0 ? "+" : ""}${line.variance.toLocaleString()}`
                    : "—"}
                </td>
                <td className="py-2.5 px-5 text-[var(--text-muted)]">{line.reason ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function CycleCountsPage() {
  const { t } = useTranslation();
  const { items, resources, warehouses, isLoading } = useData();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const { canManage } = usePermissions();
  const { addToast } = useToast();
  const uid = useId();

  const cycleCounts = useQuery(
    api.cycleCounts.listCycleCounts,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );
  const createCycleCount = useMutation(api.cycleCounts.createCycleCount);
  const submitCycleCount = useMutation(api.cycleCounts.submitCycleCount);
  const approveCycleCount = useMutation(api.cycleCounts.approveCycleCount);
  const rejectCycleCount = useMutation(api.cycleCounts.rejectCycleCount);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<CycleCountStatus | "ALL">("ALL");
  const [createOpen, setCreateOpen] = useState(false);

  // Create modal state
  const [warehouseId, setWarehouseId] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedTargets, setSelectedTargets] = useState<Record<string, boolean>>({});
  const [creating, setCreating] = useState(false);

  // Submit count modal state
  const [submitTargetId, setSubmitTargetId] = useState<Id<"cycleCounts"> | null>(null);
  const [lineDrafts, setLineDrafts] = useState<Record<string, { counted: string; reason: string }>>({});
  const [submitting, setSubmitting] = useState(false);

  const submitTarget = useMemo(
    () => cycleCounts?.find((c) => c._id === submitTargetId) ?? null,
    [cycleCounts, submitTargetId]
  );

  const submitLines = useQuery(api.cycleCounts.listCountLines, submitTarget ? { id: submitTarget._id } : "skip");
  const [rejecting, setRejecting] = useState<Count | null>(null);
  const [approving, setApproving] = useState<{ id: Id<"cycleCounts">; warning: string } | null>(null);

  const filteredCounts = useMemo(() => {
    const list = cycleCounts ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((c) => {
      if (statusFilter !== "ALL" && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.warehouseName.toLowerCase().includes(q) ||
        (c.notes ?? "").toLowerCase().includes(q)
      );
    });
  }, [cycleCounts, searchQuery, statusFilter]);

  const { paginatedData, currentPage, itemsPerPage, setPage, setItemsPerPage } = usePagination(filteredCounts, { resetKey: `${statusFilter}|${searchQuery}` });

  const counts = useMemo(() => {
    const list = cycleCounts ?? [];
    return {
      total: list.length,
      open: list.filter((c) => c.status === "OPEN").length,
      submitted: list.filter((c) => c.status === "SUBMITTED").length,
      approved: list.filter((c) => c.status === "APPROVED").length,
    };
  }, [cycleCounts]);

  function toggleTarget(key: string) {
    setSelectedTargets((p) => ({ ...p, [key]: !p[key] }));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!currentOrgId || !warehouseId) return;
    const targets: Array<{ entityType: "item" | "resource"; entityId: string }> = [];
    for (const [key, checked] of Object.entries(selectedTargets)) {
      if (!checked) continue;
      const [entityType, entityId] = key.split(":");
      if ((entityType === "item" || entityType === "resource") && entityId) {
        targets.push({ entityType, entityId });
      }
    }
    if (targets.length === 0) {
      addToast(t("cycleCounts.selectAtLeastOne", { item: domain.terms.item.toLowerCase(), resource: domain.terms.resource.toLowerCase() }), "error");
      return;
    }

    setCreating(true);
    try {
      await createCycleCount({
        organizationId: currentOrgId,
        warehouseId: warehouseId as Id<"warehouses">,
        notes: notes.trim() || undefined,
        targets,
      });
      addToast(t("cycleCounts.cycleCountCreated"), "success");
      setCreateOpen(false);
      setWarehouseId("");
      setNotes("");
      setSelectedTargets({});
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setCreating(false);
    }
  }

  function openSubmitModal(ccId: Id<"cycleCounts">, lines: Line[]) {
    // Nothing is filled in: a line nobody counted must not be sent as correct.
    setLineDrafts(Object.fromEntries(lines.map((l) => [l._id, { counted: l.countedQuantity === undefined ? "" : String(l.countedQuantity), reason: l.reason ?? "" }])));
    setSubmitTargetId(ccId);
  }

  async function handleSubmitCounts(e: React.FormEvent) {
    e.preventDefault();
    if (!submitTarget || !submitLines) return;
    const payload: Array<{ lineId: Id<"cycleCountLines">; countedQuantity: number; reason?: string }> = [];
    for (const line of submitLines) {
      const draft = lineDrafts[line._id];
      const val = draft?.counted.trim() ? Number(draft.counted) : NaN;
      if (!Number.isFinite(val) || val < 0) {
        addToast(t("cycleCounts.countedQuantitiesMustBe0"), "error");
        return;
      }
      payload.push({
        lineId: line._id,
        countedQuantity: val,
        reason: draft?.reason.trim() || undefined,
      });
    }

    setSubmitting(true);
    try {
      await submitCycleCount({ id: submitTarget._id, counts: payload });
      addToast(t("cycleCounts.cycleCountSubmittedForApproval"), "success");
      setSubmitTargetId(null);
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function approve(id: Id<"cycleCounts">, confirmed = false) {
    setApproving(null);
    try {
      await approveCycleCount({ id, confirmed });
      addToast(t("cycleCounts.approvedToast"), "success");
    } catch (err) {
      const data = (err as { data?: unknown }).data;
      if (typeof data === "string" && data.startsWith("CONFIRM: ")) setApproving({ id, warning: data.slice(9) });
      else addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  async function reject(id: Id<"cycleCounts">) {
    setRejecting(null);
    try {
      await rejectCycleCount({ id });
      addToast(t("cycleCounts.rejectedToast"), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  function exportCount(count: Count, lines: Line[]) {
    const open = count.status === "OPEN";
    exportToCsv(
      [t("auditLog.entity"), t("cycleCounts.lot"), t("cycleCounts.bin"), t("cycleCounts.expected"), t("cycleCounts.counted"), t("cycleCounts.variance"), t("cycleCounts.reason")],
      lines.map((l) => [l.name ?? "", l.lot ?? "", l.bin ?? "", open ? "" : l.expectedQuantity, l.countedQuantity ?? "", open ? "" : (l.variance ?? ""), l.reason ?? ""]),
      `count_${count.warehouseName}_${new Date(count.createdAt).toISOString().slice(0, 10)}.csv`,
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("cycleCounts.cycleCountsStockAdjustments")}
        description={t("pageText.cycleCountsSubtitle")}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus size={15} /> {t("cycleCounts.newCycleCount")}
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("cycleCounts.totalCounts")} value={counts.total} icon={<ClipboardCheck size={18} />} />
        <KPI label={t("common.open")} value={counts.open} icon={<Clock size={18} />} />
        <KPI label={t("cycleCounts.pendingApproval")} value={counts.submitted} icon={<FileCheck2 size={18} />} />
        <KPI label={t("cycleCounts.approved")} value={counts.approved} icon={<CheckCircle2 size={18} />} />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchBar
          value={searchQuery}
          onSearch={setSearchQuery}
          placeholder={t("cycleCounts.searchHint", { name: domain.terms.warehouse.toLowerCase() })}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {(["ALL", "OPEN", "SUBMITTED", "APPROVED", "REJECTED"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
 statusFilter === st
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              {st === "ALL" ? t("common.all") : CC_STATUS_META[st].label}
            </button>
          ))}
        </div>
      </div>

      {/* Cycle Counts List */}
      {isLoading || cycleCounts === undefined ? (
        <SkeletonTable rows={4} cols={5} />
      ) : filteredCounts.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck size={36} />}
          title={t("cycleCounts.noCycleCountsFound")}
          description={searchQuery || statusFilter !== "ALL" ? t("listCommon.clearFilters") : t("listCommon.emptyCounts")}
          action={
            !searchQuery && statusFilter === "ALL" ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus size={14} /> {t("cycleCounts.newCycleCount")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {paginatedData.items.map((cc) => {
            return (
              <CountCard
                key={cc._id}
                count={cc}
                actions={(lines) => (
                  <>
                    {cc.status === "OPEN" && (
                      <>
                        <Link to={`/cycle-counts/${cc._id}/count`} className="btn btn-primary">{t("cycleCounts.countOnPhone")}</Link>
                        <Button type="button" variant="secondary" onClick={() => openSubmitModal(cc._id, lines)}>
                          {t("cycleCounts.enterCounts")}
                        </Button>
                      </>
                    )}
                    <Button type="button" variant="ghost" onClick={() => exportCount(cc, lines)} disabled={lines.length === 0}>{t("auditLog.exportCsv")}</Button>
                    {canManage && cc.status === "SUBMITTED" && (
                      <Button
                        type="button"
                        onClick={() => approve(cc._id)}
                      >
                        {t("cycleCounts.approveAdjust")}
                      </Button>
                    )}
                    {canManage && (cc.status === "OPEN" || cc.status === "SUBMITTED") && (
                      <button
                        type="button"
                        onClick={() => setRejecting(cc)}
                        className="text-xs text-[var(--status-danger-text)] hover:underline inline-flex items-center gap-1 px-2 py-1"
                      >
                        <XCircle size={13} aria-hidden="true" /> {cc.status === "OPEN" ? t("cycleCounts.cancelCount") : t("cycleCounts.reject")}
                      </button>
                    )}
                  </>
                )}
              />
            );
          })}
          {paginatedData.totalPages > 1 && (
            <Pagination currentPage={currentPage} totalPages={paginatedData.totalPages} totalItems={paginatedData.totalItems} itemsPerPage={itemsPerPage} hasNext={paginatedData.hasNext} hasPrev={paginatedData.hasPrev} onPageChange={setPage} onItemsPerPageChange={setItemsPerPage} />
          )}
        </div>
      )}

      {/* Create Cycle Count Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t("cycleCounts.newCycleCount")}>
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-wh`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {domain.terms.warehouse} *
              </label>
              <select
                id={`${uid}-wh`}
                required
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="input"
              >
                <option value="">{t("team.select")} {domain.terms.warehouse.toLowerCase()}...</option>
                {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={`${uid}-notes`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("cycleCounts.notes")}
              </label>
              <input
                id={`${uid}-notes`}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="input"
                placeholder={t("cycleCounts.monthlySpotCheck")}
              />
            </div>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto border border-[var(--border)] rounded-lg p-3">
            <p className="text-xs font-semibold text-[var(--text-muted)]">
              {t("cycleCounts.selectWhat", { items: domain.terms.items, resources: domain.terms.resources })}
            </p>
            {items.map((c) => {
              const key = `item:${c._id}`;
              return (
                <label key={key} className="flex items-center justify-between text-xs py-1 cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedTargets[key])}
                      onChange={() => toggleTarget(key)}
                    />
                    <span className="font-medium text-[var(--text-primary)]">{c.name}</span>
                  </span>
                  <span className="text-[var(--text-muted)]">{domain.terms.item}</span>
                </label>
              );
            })}
            {resources.map((r) => {
              const key = `resource:${r._id}`;
              return (
                <label key={key} className="flex items-center justify-between text-xs py-1 cursor-pointer">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedTargets[key])}
                      onChange={() => toggleTarget(key)}
                    />
                    <span className="font-medium text-[var(--text-primary)]">{r.name}</span>
                  </span>
                  <span className="text-[var(--text-muted)]">{t("cycleCounts.wholeWorkspace", { name: domain.terms.resource })}</span>
                </label>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" loading={creating}>
              {t("cycleCounts.createCount")}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Submit Count Modal */}
      <Modal
        open={!!submitTarget}
        onClose={() => setSubmitTargetId(null)}
        title={t("cycleCounts.enterCountsFor", { name: submitTarget?.warehouseName ?? "" })}
      >
        {submitTarget && submitLines && (
          <form onSubmit={handleSubmitCounts} className="space-y-4">
            <div className="space-y-3 max-h-80 overflow-y-auto">
              {submitLines.map((line) => {
                const draft = lineDrafts[line._id] ?? { counted: "", reason: "" };
                return (
                  <div key={line._id} className="p-3 rounded-lg border border-[var(--border)] space-y-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">{lineLabel(line, t)}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        required
                        aria-label={t("cycleCounts.countedFor", { name: lineLabel(line, t) })}
                        value={draft.counted}
                        onChange={(e) =>
                          setLineDrafts((p) => ({
                            ...p,
                            [line._id]: { ...draft, counted: e.target.value },
                          }))
                        }
                        className="input text-xs"
                        placeholder={t("cycleCounts.countedQty")}
                      />
                      <input
                        type="text"
                        aria-label={t("cycleCounts.reasonFor", { name: lineLabel(line, t) })}
                        value={draft.reason}
                        onChange={(e) =>
                          setLineDrafts((p) => ({
                            ...p,
                            [line._id]: { ...draft, reason: e.target.value },
                          }))
                        }
                        className="input text-xs"
                        placeholder={t("cycleCounts.reasonOptional")}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setSubmitTargetId(null)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" loading={submitting}>
                {t("cycleCounts.submitForApproval")}
              </Button>
            </div>
          </form>
        )}
      </Modal>
      <ConfirmDialog
        open={rejecting !== null}
        onClose={() => setRejecting(null)}
        onConfirm={() => rejecting && void reject(rejecting._id)}
        title={rejecting?.status === "OPEN" ? t("cycleCounts.cancelTitle") : t("cycleCounts.rejectTitle")}
        message={t("cycleCounts.rejectMessage", { name: rejecting?.warehouseName ?? "" })}
        confirmLabel={rejecting?.status === "OPEN" ? t("cycleCounts.cancelCount") : t("cycleCounts.reject")}
      />
      <ConfirmDialog
        open={approving !== null}
        onClose={() => setApproving(null)}
        onConfirm={() => approving && void approve(approving.id, true)}
        title={t("cycleCounts.approveTitle")}
        message={approving?.warning ?? ""}
        confirmLabel={t("cycleCounts.approveAnyway")}
      />
    </div>
  );
}
