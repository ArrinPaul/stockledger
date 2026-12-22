import i18n from "../i18n";
import { formatDate } from "../utils/formatDate";
import { useTranslation } from "react-i18next";
import { useState, useMemo, useId } from "react";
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

  const counts = useMemo(() => {
    const list = cycleCounts ?? [];
    return {
      total: list.length,
      open: list.filter((c) => c.status === "OPEN").length,
      submitted: list.filter((c) => c.status === "SUBMITTED").length,
      approved: list.filter((c) => c.status === "APPROVED").length,
    };
  }, [cycleCounts]);

  function resolveEntityName(entityType: "item" | "resource", entityId: string) {
    if (entityType === "item") {
      return items.find((c) => c._id === entityId)?.name ?? "Unknown item";
    }
    return resources.find((r) => r._id === entityId)?.name ?? "Unknown resource";
  }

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

  function openSubmitModal(ccId: Id<"cycleCounts">) {
    const cc = cycleCounts?.find((c) => c._id === ccId);
    if (!cc) return;
    const initial: Record<string, { counted: string; reason: string }> = {};
    for (const line of cc.lines) {
      initial[line._id] = {
        counted: String(line.countedQuantity ?? line.expectedQuantity),
        reason: line.reason ?? "",
      };
    }
    setLineDrafts(initial);
    setSubmitTargetId(ccId);
  }

  async function handleSubmitCounts(e: React.FormEvent) {
    e.preventDefault();
    if (!submitTarget) return;
    const payload: Array<{ lineId: Id<"cycleCountLines">; countedQuantity: number; reason?: string }> = [];
    for (const line of submitTarget.lines) {
      const draft = lineDrafts[line._id];
      const val = Number(draft?.counted ?? "");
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

  async function runReviewAction(label: string, fn: () => Promise<unknown>) {
    try {
      await fn();
      addToast(label, "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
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
          placeholder={`Search by ${domain.terms.warehouse.toLowerCase()} or notes...`}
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
              {st === "ALL" ? "All" : CC_STATUS_META[st].label}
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
          {filteredCounts.map((cc) => {
            const meta = CC_STATUS_META[cc.status];
            return (
              <div key={cc._id} className="card overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">{cc.warehouseName}</span>
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded border ${meta.badgeClass}`}>
                      {meta.label}
                    </span>
                    <span className="text-xs text-[var(--text-muted)]">
                      {formatDate(cc.createdAt)}
                    </span>
                    {cc.notes && <span className="text-xs text-[var(--text-secondary)]">· {cc.notes}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    {cc.status === "OPEN" && (
                      <>
                        <Link to={`/cycle-counts/${cc._id}/count`} className="btn btn-primary">{t("cycleCounts.countOnPhone")}</Link>
                        <Button type="button" variant="secondary" onClick={() => openSubmitModal(cc._id)}>
                          {t("cycleCounts.enterCounts")}
                        </Button>
                      </>
                    )}
                    {canManage && cc.status === "SUBMITTED" && (
                      <Button
                        type="button"
                        onClick={() => runReviewAction("Cycle count approved & ledger adjusted", () => approveCycleCount({ id: cc._id }))}
                      >
                        {t("cycleCounts.approveAdjust")}
                      </Button>
                    )}
                    {canManage && (cc.status === "OPEN" || cc.status === "SUBMITTED") && (
                      <button
                        type="button"
                        onClick={() => runReviewAction("Cycle count rejected", () => rejectCycleCount({ id: cc._id }))}
                        className="text-xs text-[var(--status-danger-text)] hover:underline inline-flex items-center gap-1 px-2 py-1"
                      >
                        <XCircle size={13} /> {t("cycleCounts.reject")}
                      </button>
                    )}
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
                      {cc.lines.map((line) => (
                        <tr key={line._id}>
                          <td className="py-2.5 px-5 font-medium text-[var(--text-primary)]">
                            {resolveEntityName(line.entityType, line.entityId)}
                          </td>
                          <td className="py-2.5 px-4 capitalize text-[var(--text-muted)]">
                            {line.entityType === "item" ? domain.terms.item : domain.terms.resource}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-[var(--text-secondary)]">
                            {line.expectedQuantity.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-[var(--text-primary)]">
                            {line.countedQuantity !== undefined ? line.countedQuantity.toLocaleString() : "—"}
                          </td>
                          <td className={`py-2.5 px-4 text-right tabular-nums font-medium ${
 line.variance === undefined || line.variance === 0
                              ? "text-[var(--text-muted)]"
                              : line.variance > 0
                                ? "text-[var(--status-success-text)] "
                                : "text-[var(--status-danger-text)]"
                          }`}>
                            {line.variance !== undefined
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
          })}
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
              {t("team.select")} {domain.terms.items} & {domain.terms.resources} to Count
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
                  <span className="text-[var(--text-muted)]">{domain.terms.resource} ({r.stockQuantity})</span>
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
        title={submitTarget ? `Enter counts — ${submitTarget.warehouseName}` : "Enter counts"}
      >
        {submitTarget && (
          <form onSubmit={handleSubmitCounts} className="space-y-4">
            <div className="space-y-3 max-h-80 overflow-y-auto">
              {submitTarget.lines.map((line) => {
                const draft = lineDrafts[line._id] ?? { counted: String(line.expectedQuantity), reason: "" };
                const countedNum = Number(draft.counted);
                const variance = Number.isFinite(countedNum) ? countedNum - line.expectedQuantity : 0;
                return (
                  <div key={line._id} className="p-3 rounded-lg border border-[var(--border)] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {resolveEntityName(line.entityType, line.entityId)}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {t("cycleCounts.expected2")} <strong className="tabular-nums">{line.expectedQuantity}</strong> · Variance:{" "}
                        <strong className={variance === 0 ? "" : variance > 0 ? "text-[var(--status-success-text)]" : "text-[var(--status-danger-text)]"}>
                          {variance > 0 ? `+${variance}` : variance}
                        </strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        required
                        aria-label={`Counted quantity for ${resolveEntityName(line.entityType, line.entityId)}`}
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
                        aria-label={`Variance reason for ${resolveEntityName(line.entityType, line.entityId)}`}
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
    </div>
  );
}
