import i18n from "../i18n";
import { formatDate } from "../utils/formatDate";
import { useTranslation } from "react-i18next";
import { useState, useMemo, useId } from "react";
import { ShoppingCart, Plus, Trash2, ClipboardCheck, PackageCheck, Truck, XCircle, Printer } from "lucide-react";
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
import SearchBar from "../components/SearchBar";
import EmptyState from "../components/EmptyState";
import { SkeletonTable } from "../components/Skeleton";
import { PageHeader, Button, KPI } from "../components/ui";
import { getDomainConfig } from "../config/domain";
import { CustomFieldsInput } from "../components/CustomFieldsInput";
import { formatCustomFieldValue, useCustomFieldsForEntity } from "../hooks/useCustomFields";
import type { CustomFieldValue } from "../types";

type SalesOrderStatus = "DRAFT" | "RESERVED" | "PICKED" | "SHIPPED" | "CANCELLED";

const SO_STATUS_META: Record<SalesOrderStatus, { label: string; badgeClass: string }> = {
  DRAFT: { get label() { return i18n.t("salesOrders.draft"); }, badgeClass: "bg-[var(--surface-hover)] text-[var(--text-secondary)]  border-[var(--border)]" },
  RESERVED: { get label() { return i18n.t("salesOrders.reserved"); }, badgeClass: "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  border-[var(--status-info-border)]" },
  PICKED: { get label() { return i18n.t("salesOrders.picked"); }, badgeClass: "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  border-[var(--status-warning-border)]" },
  SHIPPED: { get label() { return i18n.t("salesOrders.shipped"); }, badgeClass: "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  border-[var(--status-success-border)]" },
  CANCELLED: { get label() { return i18n.t("salesOrders.cancelled"); }, badgeClass: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30" },
};

interface OrderLineDraft {
  itemId: string;
  warehouseId: string;
  binId: string;
  lotId: string;
  quantity: string;
}

export default function SalesOrdersPage() {
  const { t } = useTranslation();
  const { items, warehouses, isLoading } = useData();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const { canManage } = usePermissions();
  const { addToast } = useToast();
  const uid = useId();

  const orders = useQuery(
    api.salesOrders.listSalesOrders,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );
  const bins = useQuery(
    api.storageBins.listBins,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );
  const lots = useQuery(
    api.lots.listLots,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );

  const createSalesOrder = useMutation(api.salesOrders.createSalesOrder);
  const reserveSalesOrder = useMutation(api.salesOrders.reserveSalesOrder);
  const pickSalesOrder = useMutation(api.salesOrders.pickSalesOrder);
  const shipSalesOrder = useMutation(api.salesOrders.shipSalesOrder);
  const cancelSalesOrder = useMutation(api.salesOrders.cancelSalesOrder);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<SalesOrderStatus | "ALL">("ALL");
  const [createOpen, setCreateOpen] = useState(false);
  const [pickListOrderId, setPickListOrderId] = useState<Id<"salesOrders"> | null>(null);

  const pickList = useQuery(
    api.salesOrders.getPickList,
    pickListOrderId ? { id: pickListOrderId } : "skip"
  );
  const pickListOrder = useMemo(
    () => orders?.find((o) => o._id === pickListOrderId) ?? null,
    [orders, pickListOrderId]
  );

  // Create form state
  const [orderNumber, setOrderNumber] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [orderCustomFields, setOrderCustomFields] = useState<Record<string, CustomFieldValue>>({});
  const customFieldDefs = useCustomFieldsForEntity("salesOrder");
  const listCustomFields = useMemo(() => customFieldDefs.filter((f) => f.showInList), [customFieldDefs]);
  const [lines, setLines] = useState<OrderLineDraft[]>([
    { itemId: "", warehouseId: "", binId: "", lotId: "", quantity: "1" },
  ]);
  const [creating, setCreating] = useState(false);

  const filteredOrders = useMemo(() => {
    const list = orders ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((o) => {
      if (statusFilter !== "ALL" && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.lines.some((l) => l.itemName.toLowerCase().includes(q))
      );
    });
  }, [orders, searchQuery, statusFilter]);

  const { paginatedData, currentPage, itemsPerPage, setPage, setItemsPerPage } = usePagination(filteredOrders, { resetKey: `${statusFilter}|${searchQuery}` });
  const [cancelling, setCancelling] = useState<{ _id: Id<"salesOrders">; orderNumber: string } | null>(null);

  const counts = useMemo(() => {
    const list = orders ?? [];
    return {
      total: list.filter((o) => o.status !== "CANCELLED").length,
      draft: list.filter((o) => o.status === "DRAFT").length,
      active: list.filter((o) => o.status === "RESERVED" || o.status === "PICKED").length,
      shipped: list.filter((o) => o.status === "SHIPPED").length,
    };
  }, [orders]);

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!currentOrgId || !orderNumber.trim() || !customerName.trim()) return;

    const parsedLines: Array<{
      itemId: Id<"items">;
      warehouseId: Id<"warehouses">;
      binId?: Id<"storageBins">;
      lotId?: Id<"lots">;
      quantity: number;
    }> = [];

    for (const l of lines) {
      if (!l.itemId || !l.warehouseId) {
        addToast(t("salesOrders.selectLineFields", { item: domain.terms.item.toLowerCase(), warehouse: domain.terms.warehouse.toLowerCase() }), "error");
        return;
      }
      const qty = Number(l.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        addToast(t("salesOrders.lineQuantityMustBeGreater"), "error");
        return;
      }
      parsedLines.push({
        itemId: l.itemId as Id<"items">,
        warehouseId: l.warehouseId as Id<"warehouses">,
        binId: l.binId ? (l.binId as Id<"storageBins">) : undefined,
        lotId: l.lotId ? (l.lotId as Id<"lots">) : undefined,
        quantity: qty,
      });
    }

    setCreating(true);
    try {
      await createSalesOrder({
        organizationId: currentOrgId,
        orderNumber: orderNumber.trim(),
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim() || undefined,
        notes: notes.trim() || undefined,
        customFields: Object.keys(orderCustomFields).length > 0 ? orderCustomFields : undefined,
        lines: parsedLines,
      });
      addToast(t("salesOrders.created", { number: orderNumber.trim() }), "success");
      setCreateOpen(false);
      setOrderNumber("");
      setCustomerName("");
      setCustomerEmail("");
      setNotes("");
      setOrderCustomFields({});
      setLines([{ itemId: "", warehouseId: "", binId: "", lotId: "", quantity: "1" }]);
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setCreating(false);
    }
  }

  async function runOrderAction(
    label: string,
    fn: () => Promise<unknown>
  ) {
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
        title={t("salesOrders.salesOrdersPickLists")}
        description={t("salesOrders.subtitle", { items: domain.terms.items.toLowerCase(), warehouses: domain.terms.warehouses.toLowerCase() })}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus size={15} /> {t("salesOrders.newSalesOrder")}
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("salesOrders.totalOrders")} value={counts.total} icon={<ShoppingCart size={18} />} />
        <KPI label={t("salesOrders.draft")} value={counts.draft} icon={<ClipboardCheck size={18} />} />
        <KPI label={t("salesOrders.reservedPicked")} value={counts.active} icon={<PackageCheck size={18} />} />
        <KPI label={t("salesOrders.shipped")} value={counts.shipped} icon={<Truck size={18} />} />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchBar
          value={searchQuery}
          onSearch={setSearchQuery}
          placeholder={t("salesOrders.searchHint", { item: domain.terms.item.toLowerCase() })}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {(["ALL", "DRAFT", "RESERVED", "PICKED", "SHIPPED", "CANCELLED"] as const).map((st) => (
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
              {st === "ALL" ? t("common.all") : SO_STATUS_META[st].label}
            </button>
          ))}
        </div>
      </div>

      {/* Orders Table */}
      {isLoading || orders === undefined ? (
        <SkeletonTable rows={5} cols={6} />
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          icon={<ShoppingCart size={36} />}
          title={t("salesOrders.noSalesOrdersFound")}
          description={searchQuery || statusFilter !== "ALL" ? t("listCommon.clearFilters") : t("listCommon.emptySales")}
          action={
            !searchQuery && statusFilter === "ALL" ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus size={14} /> {t("salesOrders.newSalesOrder")}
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
                <th className="py-3 px-4">{t("salesOrders.customer")}</th>
                <th className="py-3 px-4">{t("salesOrders.lines")}</th>
                <th className="py-3 px-4">{t("allocationDetail.status")}</th>
                <th className="py-3 px-4">{t("salesOrders.created")}</th>
                {listCustomFields.map((f) => (
                  <th key={f._id} className="py-3 px-4">{f.name}</th>
                ))}
                <th className="py-3 px-4 text-right">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-sm">
              {paginatedData.items.map((order) => {
                const meta = SO_STATUS_META[order.status];
                const totalUnits = order.lines.reduce((s, l) => s + l.quantity, 0);
                return (
                  <tr key={order._id} className="hover:bg-[var(--bg-hover)]/50">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-[var(--text-primary)]">
                      {order.orderNumber}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <p className="font-medium text-[var(--text-primary)]">{order.customerName}</p>
                      {order.customerEmail && (
                        <p className="text-[11px] text-[var(--text-muted)]">{order.customerEmail}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                      <span>{t("salesOrders.lineCount", { count: order.lines.length })} · {t("listCommon.units", { n: totalUnits.toLocaleString() })}</span>
                      <p className="text-[11px] text-[var(--text-muted)] truncate max-w-[240px]">
                        {order.lines.map((l) => `${l.itemName} (${l.quantity})`).join(", ")}
                      </p>
                      {order.hiddenLines > 0 && <p className="text-[11px] text-[var(--text-muted)]">{t("salesOrders.hiddenLines", { count: order.hiddenLines })}</p>}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded border ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--text-muted)]">
                      {formatDate(order.createdAt)}
                    </td>
                    {listCustomFields.map((f) => (
                      <td key={f._id} className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        {formatCustomFieldValue(
                          (order as { customFields?: Record<string, CustomFieldValue> }).customFields?.[f.key]
                        )}
                      </td>
                    ))}
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => setPickListOrderId(order._id)}
                        >
                          {t("salesOrders.pickList")}
                        </Button>
                        {order.status === "DRAFT" && (
                          <Button
                            type="button"
                            onClick={() => runOrderAction(t("salesOrders.reservedNumber", { number: order.orderNumber }), () => reserveSalesOrder({ id: order._id }))}
                          >
                            {t("salesOrders.reserve")}
                          </Button>
                        )}
                        {order.status === "RESERVED" && (
                          <Button
                            type="button"
                            onClick={() => runOrderAction(t("salesOrders.pickedNumber", { number: order.orderNumber }), () => pickSalesOrder({ id: order._id }))}
                          >
                            {t("salesOrders.markPicked")}
                          </Button>
                        )}
                        {(order.status === "RESERVED" || order.status === "PICKED") && (
                          <Button
                            type="button"
                            onClick={() => runOrderAction(t("salesOrders.shippedNumber", { number: order.orderNumber }), () => shipSalesOrder({ id: order._id }))}
                          >
                            {t("salesOrders.ship")}
                          </Button>
                        )}
                        {canManage && order.status !== "SHIPPED" && order.status !== "CANCELLED" && (
                          <button
                            type="button"
                            onClick={() => setCancelling(order)}
                            className="text-xs text-[var(--status-danger-text)] hover:underline inline-flex items-center gap-1 px-2 py-1"
                            aria-label={t("salesOrders.cancelNumber", { number: order.orderNumber })}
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

      {/* Pick List Modal */}
      <Modal
        open={!!pickListOrderId}
        onClose={() => setPickListOrderId(null)}
        title={t("salesOrders.pickList")}
      >
        <div className="space-y-4 print-area">
          {pickListOrder && <p className="font-mono text-sm font-semibold text-[var(--text-primary)]">{pickListOrder.orderNumber}</p>}
          {pickListOrder && (
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>{t("salesOrders.customer2")} <strong className="text-[var(--text-primary)]">{pickListOrder.customerName}</strong></span>
              <span className={`px-2 py-0.5 rounded border text-[11px] font-medium ${SO_STATUS_META[pickListOrder.status].badgeClass}`}>
                {SO_STATUS_META[pickListOrder.status].label}
              </span>
            </div>
          )}

          {pickList === undefined ? (
            <p className="text-xs text-[var(--text-muted)] py-4">{t("salesOrders.loadingPickList")}</p>
          ) : pickList.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">{t("salesOrders.noLinesInThisOrder")}</p>
          ) : (
            <div className="overflow-x-auto border border-[var(--border)] rounded-lg">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--bg-secondary)] text-[11px] text-[var(--text-muted)]">
                    <th className="py-2 px-3">{domain.terms.warehouse} / {t("allocations.bin")}</th>
                    <th className="py-2 px-3">{domain.terms.item}</th>
                    <th className="py-2 px-3">{t("customFieldsPage.lot")}</th>
                    <th className="py-2 px-3 text-right">{t("salesOrders.pickQty")}</th>
                    <th className="py-2 px-3 text-right">{t("salesOrders.picked")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {pickList.map((item) => (
                    <tr key={item.lineId}>
                      <td className="py-2 px-3">
                        <span className="font-medium text-[var(--text-primary)]">{item.warehouseName}</span>
                        <span className="ml-1.5 font-mono text-[11px] text-[var(--text-muted)]">[{item.binCode ?? t("salesOrders.noBin")}]</span>
                      </td>
                      <td className="py-2 px-3">
                        <span className="text-[var(--text-primary)]">{item.itemName}</span>
                        {item.sku && <span className="ml-1.5 font-mono text-[11px] text-[var(--text-muted)]">({item.sku})</span>}
                      </td>
                      <td className="py-2 px-3 font-mono text-[var(--text-muted)]">
                        {item.lotNumber ?? "—"}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums font-medium">{item.quantity}</td>
                      <td className="py-2 px-3 text-right tabular-nums text-[var(--text-secondary)]">{item.pickedQuantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-between items-center pt-2 no-print">
            <Button type="button" variant="secondary" onClick={() => window.print()}>
              <Printer size={14} /> {t("salesOrders.printPickList")}
            </Button>
            <div className="flex gap-2">
              {pickListOrder?.status === "RESERVED" && (
                <Button
                  type="button"
                  onClick={() => runOrderAction(t("salesOrders.pickedNumber", { number: pickListOrder.orderNumber }), () => pickSalesOrder({ id: pickListOrder._id }))}
                >
                  {t("salesOrders.markPicked")}
                </Button>
              )}
              <Button type="button" variant="secondary" onClick={() => setPickListOrderId(null)}>
                {t("common.close")}
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Create Sales Order Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t("salesOrders.newSalesOrder")}>
        <form onSubmit={handleCreateOrder} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-so-num`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("salesOrders.orderNumber")}
              </label>
              <input
                id={`${uid}-so-num`}
                required
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
                className="input font-mono"
                placeholder={t("salesOrders.so2026001")}
              />
            </div>
            <div>
              <label htmlFor={`${uid}-cust`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("salesOrders.customerName")}
              </label>
              <input
                id={`${uid}-cust`}
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="input"
                placeholder={t("salesOrders.acmeFoodsCo")}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-email`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("salesOrders.customerEmail")}
              </label>
              <input
                id={`${uid}-email`}
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                className="input"
                placeholder={t("salesOrders.ordersAcmeCom")}
              />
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
                placeholder={t("salesOrders.deliveryInstructions")}
              />
            </div>
          </div>

          <CustomFieldsInput
            defs={customFieldDefs}
            values={orderCustomFields}
            onChange={setOrderCustomFields}
          />

          <div className="space-y-2.5 pt-2 border-t border-[var(--border)]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-muted)]">
                {t("salesOrders.orderLines")} ({lines.length})
              </span>
              <button
                type="button"
                onClick={() => setLines((p) => [...p, { itemId: "", warehouseId: "", binId: "", lotId: "", quantity: "1" }])}
                className="text-xs font-medium hover:underline"
                style={{ color: "var(--accent)" }}
              >
                + {t("salesOrders.addLine")}
              </button>
            </div>

            {lines.map((line, idx) => {
              const whBins = (bins ?? []).filter((b) => b.warehouseId === line.warehouseId);
              const itemLots = (lots ?? []).filter((l) => l.itemId === line.itemId && l.status === "ACTIVE");
              return (
                <div key={idx} className="p-3 rounded-lg border border-[var(--border)] space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label={t("salesOrders.lineField", { n: idx + 1, field: domain.terms.item })}
                      required
                      value={line.itemId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLines((p) => p.map((row, i) => (i === idx ? { ...row, itemId: val, lotId: "" } : row)));
                      }}
                      className="input text-xs"
                    >
                      <option value="">{t("team.select")} {domain.terms.item.toLowerCase()}...</option>
                      {items.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
                    </select>
                    <select
                      aria-label={t("salesOrders.lineField", { n: idx + 1, field: domain.terms.warehouse })}
                      required
                      value={line.warehouseId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLines((p) => p.map((row, i) => (i === idx ? { ...row, warehouseId: val, binId: "" } : row)));
                      }}
                      className="input text-xs"
                    >
                      <option value="">{t("team.select")} {domain.terms.warehouse.toLowerCase()}...</option>
                      {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2 items-center">
                    <select
                      aria-label={t("salesOrders.lineField", { n: idx + 1, field: t("allocations.bin") })}
                      value={line.binId}
                      disabled={whBins.length === 0}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLines((p) => p.map((row, i) => (i === idx ? { ...row, binId: val } : row)));
                      }}
                      className="input text-xs"
                    >
                      <option value="">{t("salesOrders.anyBin")}</option>
                      {whBins.map((b) => <option key={b._id} value={b._id}>{b.code}</option>)}
                    </select>
                    <select
                      aria-label={t("salesOrders.lineField", { n: idx + 1, field: t("customFieldsPage.lot") })}
                      value={line.lotId}
                      disabled={itemLots.length === 0}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLines((p) => p.map((row, i) => (i === idx ? { ...row, lotId: val } : row)));
                      }}
                      className="input text-xs"
                    >
                      <option value="">{t("salesOrders.anyLot")}</option>
                      {itemLots.map((l) => <option key={l._id} value={l._id}>{l.lotNumber}</option>)}
                    </select>
                    <div className="flex items-center gap-1.5">
                      <input
                        aria-label={t("salesOrders.lineField", { n: idx + 1, field: t("itemDetail.quantity") })}
                        type="number"
                        min={0}
                        step="any"
                        required
                        value={line.quantity}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLines((p) => p.map((row, i) => (i === idx ? { ...row, quantity: val } : row)));
                        }}
                        className="input text-xs"
                        placeholder={t("salesOrders.qty")}
                      />
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}
                          className="text-[var(--status-danger-text)] p-1 hover:bg-rose-500/10 rounded"
                          aria-label={t("salesOrders.removeLine", { n: idx + 1 })}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" loading={creating}>
              {t("salesOrders.createOrder")}
            </Button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog
        open={cancelling !== null}
        onClose={() => setCancelling(null)}
        onConfirm={() => {
          if (cancelling) void runOrderAction(t("salesOrders.cancelledNumber", { number: cancelling.orderNumber }), () => cancelSalesOrder({ id: cancelling._id }));
          setCancelling(null);
        }}
        title={t("salesOrders.cancelTitle", { number: cancelling?.orderNumber ?? "" })}
        message={t("salesOrders.cancelMessage")}
        confirmLabel={t("workOrders.cancelConfirm")}
      />
    </div>
  );
}
