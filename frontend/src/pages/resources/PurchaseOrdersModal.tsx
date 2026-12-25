import { useTranslation } from "react-i18next";
import { formatDate } from "../../utils/formatDate";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { formatCurrency } from "../../config/i18n";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useToast } from "../../components/Toast";
import { Button } from "../../components/ui";
import { CustomFieldsInput } from "../../components/CustomFieldsInput";
import {
  formatCustomFieldValue,
  useCustomFieldsForEntity,
} from "../../hooks/useCustomFields";
import type { CustomFieldValue } from "../../types";
import type { Resource } from "../../types";

export function PurchaseOrdersModal({
  organizationId,
  resources,
  canManage,
  onClose,
}: {
  organizationId: Id<"organizations">;
  resources: Resource[];
  canManage: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { selectedOrganization } = useOrganization();
  const { addToast } = useToast();
  const pos = useQuery(api.purchaseOrders.listPurchaseOrders, {
    organizationId,
  });
  const suggestions = useQuery(api.purchaseOrders.getReorderSuggestions, {
    organizationId,
  });
  const priceHistory = useQuery(api.purchaseOrders.getSupplierPriceHistory, {
    organizationId,
  });
  const createPO = useMutation(api.purchaseOrders.createPurchaseOrder);
  const draftAll = useMutation(api.purchaseOrders.createReorderDrafts);
  const [drafting, setDrafting] = useState(false);
  const markOrdered = useMutation(api.purchaseOrders.markOrdered);
  const receivePO = useMutation(api.purchaseOrders.receivePurchaseOrder);
  const cancelPO = useMutation(api.purchaseOrders.cancelPurchaseOrder);
  const [resourceId, setResourceId] = useState("");
  const [qty, setQty] = useState("");
  const [poCustomFields, setPoCustomFields] = useState<
    Record<string, CustomFieldValue>
  >({});
  const poFieldDefs = useCustomFieldsForEntity("purchaseOrder");
  const [partialQty, setPartialQty] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);

  /** One step at a time: a second click while the first is on its way would do it twice. */
  async function step(run: () => Promise<unknown>, message: string, kind: "success" | "info") {
    if (busy) return;
    setBusy(true);
    try {
      await run();
      addToast(message, kind);
    } catch (e) {
      addToast(getFriendlyErrorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleDraftAll() {
    setDrafting(true);
    try {
      const r = await draftAll({ organizationId });
      addToast(
        r.created === 0 ? t("resources.draftAllNone") : t("resources.draftAllDone", { count: r.created, suppliers: r.bySupplier.length }),
        r.created === 0 ? "info" : "success",
      );
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setDrafting(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!resourceId || Number(qty) <= 0) return;
    setSaving(true);
    try {
      await createPO({
        organizationId,
        resourceId: resourceId as Id<"resources">,
        quantity: Number(qty),
        customFields:
          Object.keys(poCustomFields).length > 0 ? poCustomFields : undefined,
      });
      addToast(t("resources.purchaseOrderCreated"), "success");
      setResourceId("");
      setQty("");
      setPoCustomFields({});
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {suggestions && suggestions.length > 0 && (
        <div className="p-3 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]  space-y-2">
          <p className="text-xs font-semibold text-[var(--status-warning-text)] ">
            {t("resources.reorderSuggestions")} ({suggestions.length})
          </p>
          {canManage && suggestions.some((s) => !s.hasOpenOrder) && (
            <Button type="button" variant="primary" loading={drafting} onClick={() => void handleDraftAll()}>
              {t("resources.draftAll", { count: suggestions.filter((s) => !s.hasOpenOrder).length })}
            </Button>
          )}
          <div className="space-y-1.5">
            {suggestions.map((s) => (
              <div
                key={s.resourceId}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span className="text-[var(--text-primary)]">
                  <strong>{s.resourceName}</strong>: {t("resources.suggestLine", { stock: s.currentStock.toLocaleString(), min: s.minStockThreshold.toLocaleString(), n: s.suggestedQuantity.toLocaleString() })}
                  {s.supplierName ? ` (${s.supplierName})` : ""}
                </span>
                {canManage && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void step(
                        () => createPO({ organizationId, resourceId: s.resourceId, supplierId: s.supplierId, quantity: s.suggestedQuantity }),
                        t("resources.draftPoCreated", { name: s.resourceName }),
                        "success",
                      )
                    }
                    className="btn btn-secondary text-xs py-0.5 px-2"
                  >
                    {t("resources.createPo")}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {canManage && (
        <form
          onSubmit={handleCreate}
          className="grid grid-cols-1 sm:grid-cols-3 gap-2"
        >
          <select
            required
            value={resourceId}
            onChange={(e) => setResourceId(e.target.value)}
            aria-label={t("resources.selectResourceToOrder")}
            className="input sm:col-span-2"
          >
            <option value="">{t("resources.selectResourceToOrder")}</option>
            {resources.map((r) => (
              <option key={r._id} value={r._id}>
                {r.name} ({r.stockQuantity.toLocaleString()})
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              required
              type="number"
              min={0}
              step="any"
              aria-label={t("itemDetail.quantity")}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="input"
              placeholder={t("salesOrders.qty")}
            />
            <Button
              type="submit"
              variant="primary"
              disabled={saving || !resourceId}
            >
              {t("resources.order")}
            </Button>
          </div>
          <div className="sm:col-span-3">
            <CustomFieldsInput
              defs={poFieldDefs}
              values={poCustomFields}
              onChange={setPoCustomFields}
            />
          </div>
        </form>
      )}
      <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-md max-h-64 overflow-y-auto">
        {!pos ? (
          <p className="p-4 text-xs text-[var(--text-muted)]">
            {t("resources.loadingPurchaseOrders")}
          </p>
        ) : pos.length === 0 ? (
          <p className="p-4 text-xs text-[var(--text-muted)]">
            {t("resources.noPurchaseOrdersYet")}
          </p>
        ) : (
          pos.map((po) => {
            const received =
              po.receivedQuantity ??
              (po.status === "RECEIVED" ? po.quantity : 0);
            const remaining = Math.max(0, po.quantity - received);
            const canReceive =
              po.status === "DRAFT" ||
              po.status === "ORDERED" ||
              po.status === "PARTIALLY_RECEIVED";
            const inputQty = partialQty[po._id] ?? String(remaining);
            return (
              <div
                key={po._id}
                className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="font-medium text-[var(--text-primary)]">
                    {po.resourceName} —{" "}
                    <span className="font-mono">
                      {received}/{po.quantity}
                    </span>{" "}
                    {po.resourceUnit ?? t("dashboard.unitsWord")}
                  </p>
                  <p className="text-[var(--text-muted)]">
                    {t("resources.status")}{" "}
                    <span className="font-semibold">{t(`resources.po_${po.status}`)}</span>
                    {po.supplierName ? ` · ${po.supplierName}` : ""}
                  </p>
                  {poFieldDefs
                    .filter((f) => f.showInList)
                    .map((f) => (
                      <p
                        key={f._id}
                        className="text-[11px] text-[var(--text-muted)]"
                      >
                        {f.name}:{" "}
                        {formatCustomFieldValue(
                          (
                            po as {
                              customFields?: Record<string, CustomFieldValue>;
                            }
                          ).customFields?.[f.key],
                        )}
                      </p>
                    ))}
                </div>
                <div className="flex items-center gap-1.5">
                  {canManage && po.status === "DRAFT" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void step(() => markOrdered({ id: po._id }), t("resources.markedOrdered"), "info")}
                      className="btn btn-secondary text-xs py-1 px-2"
                    >
                      {t("resources.markOrdered")}
                    </button>
                  )}
                  {canReceive && (
                    <>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        max={remaining}
                        value={inputQty}
                        onChange={(e) =>
                          setPartialQty((p) => ({
                            ...p,
                            [po._id]: e.target.value,
                          }))
                        }
                        className="input w-16 py-1 text-xs font-mono"
                        aria-label={t("resources.receiveFor", { name: po.resourceName })}
                      />
                      <button
                        type="button"
                        disabled={busy || !(Number(inputQty) > 0)}
                        onClick={() =>
                          void step(
                            () => receivePO({ id: po._id, quantity: Number(inputQty) }).then(() => setPartialQty((p) => Object.fromEntries(Object.entries(p).filter(([id]) => id !== po._id)))),
                            t("resources.stockReceived"),
                            "success",
                          )
                        }
                        className="btn btn-primary text-xs py-1 px-2"
                      >
                        {t("allocations.receive")}
                      </button>
                    </>
                  )}
                  {canManage && canReceive && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void step(() => cancelPO({ id: po._id }), t("resources.poCancelled"), "info")}
                      className="text-[var(--status-danger-text)] hover:underline px-1"
                    >
                      {t("common.cancel")}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
      {priceHistory && priceHistory.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[var(--text-muted)]">
            {t("resources.recentSupplierPriceHistory")}
          </p>
          <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-md max-h-36 overflow-y-auto">
            {priceHistory.slice(0, 10).map((h) => (
              <div
                key={h._id}
                className="px-3 py-1.5 flex items-center justify-between text-xs"
              >
                <span className="text-[var(--text-primary)]">
                  {h.resourceName}{h.supplierName ? ` · ${h.supplierName}` : ""}
                </span>
                <span className="font-mono text-[var(--text-secondary)]">
                  {formatCurrency(h.unitCost, { currency: selectedOrganization?.currency, locale: i18n.language })} × {h.quantity.toLocaleString()} (
                  {formatDate(h.recordedAt)})
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className="btn btn-secondary">
          {t("common.close")}
        </button>
      </div>
    </div>
  );
}
