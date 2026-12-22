import { useTranslation } from "react-i18next";
import { formatDate } from "../../utils/formatDate";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { getFriendlyErrorMessage } from "../../utils/errors";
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
  const { t } = useTranslation();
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
                  <strong>{s.resourceName}</strong> — stock {s.currentStock} /
                  min {s.minStockThreshold} · suggest {s.suggestedQuantity}
                  {s.supplierName ? ` (${s.supplierName})` : ""}
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() =>
                      createPO({
                        organizationId,
                        resourceId: s.resourceId,
                        supplierId: s.supplierId,
                        quantity: s.suggestedQuantity,
                      })
                        .then(() =>
                          addToast(
                            t("resources.draftPoCreated", {
                              name: s.resourceName,
                            }),
                            "success",
                          ),
                        )
                        .catch((e) =>
                          addToast(getFriendlyErrorMessage(e), "error"),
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
            className="input sm:col-span-2"
          >
            <option value="">{t("resources.selectResourceToOrder")}</option>
            {resources.map((r) => (
              <option key={r._id} value={r._id}>
                {r.name} (stock: {r.stockQuantity})
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              required
              type="number"
              min={1}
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
                <div>
                  <p className="font-medium text-[var(--text-primary)]">
                    {po.resourceName} —{" "}
                    <span className="font-mono">
                      {received}/{po.quantity}
                    </span>{" "}
                    {po.resourceUnit ?? "units"}
                  </p>
                  <p className="text-[var(--text-muted)]">
                    {t("resources.status")}{" "}
                    <span className="font-semibold">{po.status}</span>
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
                      onClick={() =>
                        markOrdered({ id: po._id })
                          .then(() =>
                            addToast(t("resources.markedOrdered"), "info"),
                          )
                          .catch((e) =>
                            addToast(getFriendlyErrorMessage(e), "error"),
                          )
                      }
                      className="btn btn-secondary text-xs py-1 px-2"
                    >
                      {t("resources.markOrdered")}
                    </button>
                  )}
                  {canReceive && (
                    <>
                      <input
                        type="number"
                        min={1}
                        max={remaining}
                        value={inputQty}
                        onChange={(e) =>
                          setPartialQty((p) => ({
                            ...p,
                            [po._id]: e.target.value,
                          }))
                        }
                        className="input w-16 py-1 text-xs font-mono"
                        aria-label={`Receive quantity for ${po.resourceName}`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          receivePO({
                            id: po._id,
                            quantity: Number(inputQty) || remaining,
                          })
                            .then(() =>
                              addToast(t("resources.stockReceived"), "success"),
                            )
                            .catch((e) =>
                              addToast(getFriendlyErrorMessage(e), "error"),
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
                      onClick={() =>
                        cancelPO({ id: po._id })
                          .then(() =>
                            addToast(t("resources.poCancelled"), "info"),
                          )
                          .catch((e) =>
                            addToast(getFriendlyErrorMessage(e), "error"),
                          )
                      }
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
                  {h.resourceName} · {h.supplierName}
                </span>
                <span className="font-mono text-[var(--text-secondary)]">
                  ${h.unitCost.toFixed(2)} × {h.quantity} (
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
