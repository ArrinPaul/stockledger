import i18n from "../i18n";
import { useTranslation } from "react-i18next";
import { useState, useMemo, useId } from "react";
import { Factory, Plus, Play, CheckCircle2, XCircle, Clock, Boxes } from "lucide-react";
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
import { CustomFieldsInput } from "../components/CustomFieldsInput";
import { formatCustomFieldValue, useCustomFieldsForEntity } from "../hooks/useCustomFields";
import type { CustomFieldValue } from "../types";

type WorkOrderStatus = "PLANNED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

const WO_STATUS_META: Record<WorkOrderStatus, { label: string; badgeClass: string }> = {
  PLANNED: { get label() { return i18n.t("workOrders.planned"); }, badgeClass: "bg-[var(--surface-hover)] text-[var(--text-secondary)]  border-[var(--border)]" },
  IN_PROGRESS: { get label() { return i18n.t("workOrders.inProgress"); }, badgeClass: "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  border-[var(--status-warning-border)]" },
  COMPLETED: { get label() { return i18n.t("workOrders.completed"); }, badgeClass: "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  border-[var(--status-success-border)]" },
  CANCELLED: { get label() { return i18n.t("salesOrders.cancelled"); }, badgeClass: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30" },
};

export default function WorkOrdersPage() {
  const { t } = useTranslation();
  const { items, warehouses, isLoading } = useData();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const { canManage } = usePermissions();
  const { addToast } = useToast();
  const uid = useId();

  const workOrders = useQuery(
    api.workOrders.listWorkOrders,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );
  const createWorkOrder = useMutation(api.workOrders.createWorkOrder);
  const startWorkOrder = useMutation(api.workOrders.startWorkOrder);
  const completeWorkOrder = useMutation(api.workOrders.completeWorkOrder);
  const cancelWorkOrder = useMutation(api.workOrders.cancelWorkOrder);

  const [bomItemId, setBomItemId] = useState("");
  const bom = useQuery(
    api.workOrders.getBomForItem,
    bomItemId ? { itemId: bomItemId as Id<"items"> } : "skip"
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<WorkOrderStatus | "ALL">("ALL");
  const [createOpen, setCreateOpen] = useState(false);

  // Create modal state
  const [orderNumber, setOrderNumber] = useState("");
  const [outputItemId, setOutputItemId] = useState("");
  const [targetQuantity, setTargetQuantity] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [notes, setNotes] = useState("");
  const [orderCustomFields, setOrderCustomFields] = useState<Record<string, CustomFieldValue>>({});
  const customFieldDefs = useCustomFieldsForEntity("workOrder");
  const listCustomFields = useMemo(() => customFieldDefs.filter((f) => f.showInList), [customFieldDefs]);
  const [creating, setCreating] = useState(false);

  // Complete modal state
  const [completeTargetId, setCompleteTargetId] = useState<Id<"workOrders"> | null>(null);
  const [producedQty, setProducedQty] = useState("");
  const [completing, setCompleting] = useState(false);
  const [madeLot, setMadeLot] = useState("");
  const [madeExpiry, setMadeExpiry] = useState("");
  const [madeBin, setMadeBin] = useState("");
  const [cancelling, setCancelling] = useState<{ _id: Id<"workOrders">; orderNumber: string } | null>(null);
  const bins = useQuery(api.storageBins.listBins, currentOrgId && completeTargetId ? { organizationId: currentOrgId } : "skip");

  const completeTarget = useMemo(
    () => workOrders?.find((w) => w._id === completeTargetId) ?? null,
    [workOrders, completeTargetId]
  );

  const filteredOrders = useMemo(() => {
    const list = workOrders ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((w) => {
      if (statusFilter !== "ALL" && w.status !== statusFilter) return false;
      if (!q) return true;
      return (
        w.orderNumber.toLowerCase().includes(q) ||
        w.outputItemName.toLowerCase().includes(q) ||
        (w.warehouseName ?? "").toLowerCase().includes(q)
      );
    });
  }, [workOrders, searchQuery, statusFilter]);

  const { paginatedData, currentPage, itemsPerPage, setPage, setItemsPerPage } = usePagination(filteredOrders, { resetKey: `${statusFilter}|${searchQuery}` });

  const counts = useMemo(() => {
    const list = workOrders ?? [];
    return {
      total: list.filter((w) => w.status !== "CANCELLED").length,
      planned: list.filter((w) => w.status === "PLANNED").length,
      inProgress: list.filter((w) => w.status === "IN_PROGRESS").length,
      completed: list.filter((w) => w.status === "COMPLETED").length,
    };
  }, [workOrders]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!currentOrgId || !orderNumber.trim() || !outputItemId) return;
    const qty = Number(targetQuantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      addToast(t("workOrders.targetQuantityMustBeGreater"), "error");
      return;
    }

    setCreating(true);
    try {
      await createWorkOrder({
        organizationId: currentOrgId,
        orderNumber: orderNumber.trim(),
        outputItemId: outputItemId as Id<"items">,
        targetQuantity: qty,
        warehouseId: warehouseId ? (warehouseId as Id<"warehouses">) : undefined,
        notes: notes.trim() || undefined,
        customFields: Object.keys(orderCustomFields).length > 0 ? orderCustomFields : undefined,
      });
      addToast(t("workOrders.created", { number: orderNumber.trim() }), "success");
      setCreateOpen(false);
      setOrderNumber("");
      setOutputItemId("");
      setTargetQuantity("");
      setWarehouseId("");
      setNotes("");
      setOrderCustomFields({});
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setCreating(false);
    }
  }

  async function handleComplete(e: React.FormEvent) {
    e.preventDefault();
    if (!completeTarget) return;
    const qty = Number(producedQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      addToast(t("workOrders.producedQuantityMustBeGreater"), "error");
      return;
    }

    setCompleting(true);
    try {
      await completeWorkOrder({
        id: completeTarget._id,
        producedQuantity: qty,
        lotNumber: madeLot.trim() || undefined,
        expiresAt: madeExpiry ? new Date(`${madeExpiry}T00:00:00Z`).getTime() : undefined,
        binId: madeBin ? (madeBin as Id<"storageBins">) : undefined,
      });
      addToast(t("workOrders.completedNumber", { number: completeTarget.orderNumber }), "success");
      setCompleteTargetId(null);
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setCompleting(false);
    }
  }

  async function runAction(label: string, fn: () => Promise<unknown>) {
    try {
      await fn();
      addToast(label, "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  function exportOrders() {
    exportToCsv(
      [t("salesOrders.order"), domain.terms.item, t("workOrders.target"), t("workOrders.produced"), domain.terms.warehouse, t("allocationDetail.status")],
      filteredOrders.map((w) => [w.orderNumber, w.outputItemName, w.targetQuantity, w.producedQuantity ?? "", w.warehouseName ?? "", WO_STATUS_META[w.status].label]),
      `work_orders_${new Date().toISOString().slice(0, 10)}.csv`,
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("workOrders.workOrdersBillOfMaterials")}
        description={t("workOrders.subtitle", { name: domain.terms.items.toLowerCase() })}
        actions={
          <>
            <Button variant="secondary" onClick={exportOrders} disabled={filteredOrders.length === 0}>{t("auditLog.exportCsv")}</Button>
            {canManage && (
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus size={15} aria-hidden="true" /> {t("workOrders.newWorkOrder")}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("workOrders.totalWorkOrders")} value={counts.total} icon={<Factory size={18} />} />
        <KPI label={t("workOrders.planned")} value={counts.planned} icon={<Clock size={18} />} />
        <KPI label={t("workOrders.inProgress")} value={counts.inProgress} icon={<Play size={18} />} />
        <KPI label={t("workOrders.completed")} value={counts.completed} icon={<CheckCircle2 size={18} />} />
      </div>

      {/* Bill of Materials Inspector */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Boxes size={16} style={{ color: "var(--accent)" }} aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t("workOrders.billOfMaterialsBomProducibility")}
            </h2>
          </div>
          <select
            aria-label={t("workOrders.inspectBomForItem")}
            value={bomItemId}
            onChange={(e) => setBomItemId(e.target.value)}
            className="input text-xs w-64"
          >
            <option value="">{t("team.select")} {domain.terms.item.toLowerCase()} to inspect BOM...</option>
            {items.map((c) => (
              <option key={c._id} value={c._id}>{c.name}</option>
            ))}
          </select>
        </div>

        {bomItemId && bom !== undefined && (
          bom.components.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              {t("workOrders.no")} {domain.terms.resources.toLowerCase()} linked in the BOM for this {domain.terms.item.toLowerCase()}. Link components from the {domain.terms.items} page.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  {bom.components.length} component{bom.components.length === 1 ? "" : "s"} required per unit
                </span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {t("workOrders.maxProducibleUnits")}{" "}
                  <span className="tabular-nums" style={{ color: "var(--accent)" }}>
                    {bom.maxProducibleUnits !== null ? bom.maxProducibleUnits.toLocaleString() : "—"}
                  </span>
                </span>
              </div>
              <div className="overflow-x-auto border border-[var(--border)] rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--bg-secondary)] text-[11px] text-[var(--text-muted)]">
                      <th className="py-2 px-3">{domain.terms.resource}</th>
                      <th className="py-2 px-3 text-right">{t("itemDetail.requiredUnit")}</th>
                      <th className="py-2 px-3 text-right">{t("itemDetail.availableStock")}</th>
                      <th className="py-2 px-3 text-right">{t("workOrders.maxUnits")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {bom.components.map((comp) => (
                      <tr key={comp.linkId}>
                        <td className="py-2 px-3 font-medium text-[var(--text-primary)]">{comp.resourceName}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                          {comp.requiredPerUnit} {comp.unit ?? ""}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-[var(--text-secondary)]">
                          {comp.availableStock.toLocaleString()} {comp.unit ?? ""}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums font-medium text-[var(--text-primary)]">
                          {comp.maxUnits.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchBar
          value={searchQuery}
          onSearch={setSearchQuery}
          placeholder={t("workOrders.search", { item: domain.terms.item.toLowerCase(), warehouse: domain.terms.warehouse.toLowerCase() })}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {(["ALL", "PLANNED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const).map((st) => (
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
              {st === "ALL" ? t("common.all") : WO_STATUS_META[st].label}
            </button>
          ))}
        </div>
      </div>

      {/* Work Orders Table */}
      {isLoading || workOrders === undefined ? (
        <SkeletonTable rows={5} cols={6} />
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          icon={<Factory size={36} />}
          title={t("workOrders.noWorkOrdersFound")}
          description={searchQuery || statusFilter !== "ALL" ? t("listCommon.clearFilters") : t("listCommon.emptyWork")}
          action={
            canManage && !searchQuery && statusFilter === "ALL" ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus size={14} /> {t("workOrders.newWorkOrder")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] text-[11px] text-[var(--text-muted)]">
                <th className="py-3 px-4">{t("salesOrders.order")}</th>
                <th className="py-3 px-4">{t("workOrders.output2")} {domain.terms.item}</th>
                <th className="py-3 px-4 text-right">{t("workOrders.target")}</th>
                <th className="py-3 px-4 text-right">{t("workOrders.produced")}</th>
                <th className="py-3 px-4">{domain.terms.warehouse}</th>
                <th className="py-3 px-4">{t("allocationDetail.status")}</th>
                {listCustomFields.map((f) => (
                  <th key={f._id} className="py-3 px-4">{f.name}</th>
                ))}
                <th className="py-3 px-4 text-right">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-sm">
              {paginatedData.items.map((wo) => {
                const meta = WO_STATUS_META[wo.status];
                return (
                  <tr key={wo._id} className="hover:bg-[var(--bg-hover)]/50">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-[var(--text-primary)]">
                      {wo.orderNumber}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-[var(--text-primary)]">
                      {wo.outputItemName}
                    </td>
                    <td className="py-3 px-4 text-right text-xs tabular-nums text-[var(--text-secondary)]">
                      {wo.targetQuantity.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-xs tabular-nums text-[var(--text-primary)]">
                      {wo.producedQuantity !== undefined ? wo.producedQuantity.toLocaleString() : "—"}
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                      {wo.warehouseName ?? "—"}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded border ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                    </td>
                    {listCustomFields.map((f) => (
                      <td key={f._id} className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        {formatCustomFieldValue(
                          (wo as { customFields?: Record<string, CustomFieldValue> }).customFields?.[f.key]
                        )}
                      </td>
                    ))}
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {wo.status === "PLANNED" && (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => runAction(t("workOrders.startedNumber", { number: wo.orderNumber }), () => startWorkOrder({ id: wo._id }))}
                          >
                            {t("workOrders.start")}
                          </Button>
                        )}
                        {(wo.status === "PLANNED" || wo.status === "IN_PROGRESS") && (
                          <Button
                            type="button"
                            onClick={() => {
                              setCompleteTargetId(wo._id);
                              setProducedQty(String(wo.targetQuantity));
                              setMadeLot("");
                              setMadeExpiry("");
                              setMadeBin("");
                            }}
                          >
                            {t("workOrders.complete")}
                          </Button>
                        )}
                        {canManage && wo.status !== "COMPLETED" && wo.status !== "CANCELLED" && (
                          <button
                            type="button"
                            onClick={() => setCancelling(wo)}
                            className="text-xs text-[var(--status-danger-text)] hover:underline inline-flex items-center gap-1 px-2 py-1"
                          >
                            <XCircle size={13} /> {t("common.cancel")}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {paginatedData.totalPages > 1 && (
        <Pagination currentPage={currentPage} totalPages={paginatedData.totalPages} totalItems={paginatedData.totalItems} itemsPerPage={itemsPerPage} hasNext={paginatedData.hasNext} hasPrev={paginatedData.hasPrev} onPageChange={setPage} onItemsPerPageChange={setItemsPerPage} />
      )}

      {/* Create Work Order Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t("workOrders.newWorkOrder")}>
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-wo-num`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("workOrders.workOrder")}
              </label>
              <input
                id={`${uid}-wo-num`}
                required
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
                className="input font-mono"
                placeholder={t("workOrders.wo2026001")}
              />
            </div>
            <div>
              <label htmlFor={`${uid}-wo-qty`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("workOrders.targetQuantity")}
              </label>
              <input
                id={`${uid}-wo-qty`}
                type="number"
                min={0}
                step="any"
                required
                value={targetQuantity}
                onChange={(e) => setTargetQuantity(e.target.value)}
                className="input"
                placeholder="50"
              />
            </div>
          </div>

          <div>
            <label htmlFor={`${uid}-wo-item`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
              {t("workOrders.output2")} {domain.terms.item} *
            </label>
            <select
              id={`${uid}-wo-item`}
              required
              value={outputItemId}
              onChange={(e) => setOutputItemId(e.target.value)}
              className="input"
            >
              <option value="">{t("team.select")} {domain.terms.item.toLowerCase()}...</option>
              {items.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-wo-wh`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("workOrders.destination")} {domain.terms.warehouse}
              </label>
              <select
                id={`${uid}-wo-wh`}
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="input"
              >
                <option value="">{t("workOrders.unassigned")}</option>
                {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={`${uid}-wo-notes`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("cycleCounts.notes")}
              </label>
              <input
                id={`${uid}-wo-notes`}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="input"
                placeholder={t("workOrders.productionBatchNotes")}
              />
            </div>
          </div>

          <CustomFieldsInput
            defs={customFieldDefs}
            values={orderCustomFields}
            onChange={setOrderCustomFields}
          />

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" loading={creating}>
              {t("workOrders.createWorkOrder")}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Complete Work Order Modal */}
      <Modal
        open={!!completeTarget}
        onClose={() => setCompleteTargetId(null)}
        title={t("workOrders.completeNamed", { number: completeTarget?.orderNumber ?? "" })}
      >
        {completeTarget && (
          <form onSubmit={handleComplete} className="space-y-4">
            <p className="text-xs text-[var(--text-secondary)]">
              {t("workOrders.output")} <strong className="text-[var(--text-primary)]">{completeTarget.outputItemName}</strong> ({t("workOrders.target")}: {completeTarget.targetQuantity})
            </p>
            <div>
              <label htmlFor={`${uid}-prod-qty`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("workOrders.producedQuantity")}
              </label>
              <input
                id={`${uid}-prod-qty`}
                type="number"
                min={0}
                step="any"
                required
                value={producedQty}
                onChange={(e) => setProducedQty(e.target.value)}
                className="input"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-[13px] font-medium text-[var(--text-secondary)]">
                {t("workOrders.lotOptional")}
                <input value={madeLot} maxLength={80} onChange={(e) => setMadeLot(e.target.value)} className="input mt-1.5" />
              </label>
              <label className="text-[13px] font-medium text-[var(--text-secondary)]">
                {t("workOrders.expiryOptional")}
                <input type="date" value={madeExpiry} onChange={(e) => setMadeExpiry(e.target.value)} className="input mt-1.5" />
              </label>
              {completeTarget.warehouseId && (bins ?? []).some((b) => b.warehouseId === completeTarget.warehouseId) && (
                <label className="text-[13px] font-medium text-[var(--text-secondary)]">
                  {t("workOrders.binOptional")}
                  <select value={madeBin} onChange={(e) => setMadeBin(e.target.value)} className="input mt-1.5">
                    <option value="">—</option>
                    {(bins ?? []).filter((b) => b.warehouseId === completeTarget.warehouseId).map((b) => <option key={b._id} value={b._id}>{b.code}</option>)}
                  </select>
                </label>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setCompleteTargetId(null)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" loading={completing}>
                {t("workOrders.completeProduction")}
              </Button>
            </div>
          </form>
        )}
      </Modal>
      <ConfirmDialog
        open={cancelling !== null}
        onClose={() => setCancelling(null)}
        onConfirm={() => {
          if (cancelling) void runAction(t("workOrders.cancelledNumber", { number: cancelling.orderNumber }), () => cancelWorkOrder({ id: cancelling._id }));
          setCancelling(null);
        }}
        title={t("workOrders.cancelTitle", { number: cancelling?.orderNumber ?? "" })}
        message={t("workOrders.cancelMessage")}
        confirmLabel={t("workOrders.cancelConfirm")}
      />
    </div>
  );
}
