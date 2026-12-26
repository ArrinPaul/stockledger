import { useTranslation } from "react-i18next";
import { useState, useId } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { AlertTriangle, CheckCircle, Warehouse } from "lucide-react";
import { useData } from "../../contexts/DataContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useToast } from "../../components/Toast";

export function NewAllocationForm({ onClose, initialItemId = "" }: { onClose: () => void; initialItemId?: string }) {
  const { t } = useTranslation();
  const {
    items,
    warehouses,
    itemResources,
    resources,
    allocations,
    allocate,
    recommendWarehouse,
  } = useData();
  const { addToast } = useToast();
  const uid = useId();
  const [itemId, setItemId] = useState(initialItemId);
  const [warehouseId, setWarehouseId] = useState("");
  const [binId, setBinId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [batchNumber, setBatchNumber] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const warehouseBins = useQuery(
    api.storageBins.listBinsByWarehouse,
    warehouseId ? { warehouseId: warehouseId as Id<"warehouses"> } : "skip",
  );

  const { currentOrgId } = useOrganization();
  const transfers = useQuery(api.transfers.listTransfers, currentOrgId ? { organizationId: currentOrgId } : "skip");

  const selectedItem = items.find((c) => c._id === itemId);
  const selectedWarehouse = warehouses.find((w) => w._id === warehouseId);
  const qty = Number(quantity);

  const remainingCapacity = selectedWarehouse
    ? selectedWarehouse.totalCapacity - selectedWarehouse.usedCapacity
    : null;

  const resourceChecks = selectedItem
    ? itemResources
        .filter((cr) => cr.itemId === selectedItem._id)
        .map((cr) => {
          const res = resources.find((r) => r._id === cr.resourceId);
          const needed = cr.requiredQuantity * qty;
          return {
            name: res?.name ?? cr.resourceId,
            needed,
            available: res?.stockQuantity ?? 0,
            ok: (res?.stockQuantity ?? 0) >= needed,
          };
        })
    : [];

  // In a warehouse already, or on its way to one.
  const spokenFor = (id: string) =>
    allocations.filter((a) => a.itemId === id).reduce((s, a) => s + a.allocatedQuantity, 0) +
    (transfers ?? []).filter((x) => x.itemId === id && x.status === "IN_TRANSIT").reduce((s, x) => s + x.quantity, 0);
  const unallocated = selectedItem
    ? selectedItem.quantity - spokenFor(selectedItem._id)
    : null;
  const itemQtyOk = unallocated === null || qty <= unallocated;

  const capacityOk =
    remainingCapacity !== null && qty > 0 && qty <= remainingCapacity;
  const resourcesOk = resourceChecks.every((r) => r.ok);
  const canSubmit =
    itemId && warehouseId && qty > 0 && capacityOk && resourcesOk && itemQtyOk;

  // Smart warehouse recommendations (least utilized warehouses that fit the quantity)
  const recommendations =
    itemId && qty > 0 ? recommendWarehouse(itemId, qty) : [];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const newErrors: Record<string, string> = {};
    if (!itemId) newErrors.item = t("allocations.chooseAItem");
    if (!warehouseId) newErrors.warehouse = t("allocations.chooseAWarehouse");
    if (!(qty > 0)) newErrors.quantity = t("allocations.moreThanZero");
    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      const expiresAt = expiryDate ? new Date(expiryDate).getTime() : undefined;
      const err = await allocate(itemId, warehouseId, qty, {
        batchNumber: batchNumber.trim() || undefined,
        expiresAt:
          expiresAt && Number.isFinite(expiresAt) ? expiresAt : undefined,
        binId: binId || undefined,
      });
      if (err) {
        addToast(err, "error");
        return;
      }
      addToast(t("allocations.allocationCreatedSuccessfully"), "success");
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label
          htmlFor={`${uid}-item`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("allocations.selectItem")}
        </label>
        <select
          id={`${uid}-item`}
          required
          aria-invalid={!!errors.item}
          value={itemId}
          onChange={(e) => {
            setItemId(e.target.value);
            if (errors.item) setErrors((p) => ({ ...p, item: "" }));
          }}
          className="input"
        >
          <option value="">{t("allocations.chooseAItem")}</option>
          {items.map((c) => {
            const left = c.quantity - spokenFor(c._id);
            return (
              <option key={c._id} value={c._id} disabled={left <= 0}>
                {t("allocations.itemLeft", { name: c.name, left: left.toLocaleString(), total: c.quantity.toLocaleString() })}
              </option>
            );
          })}
        </select>
        {errors.item && (
          <p
            role="alert"
            className="mt-1 text-sm text-[var(--status-danger-text)]"
          >
            {errors.item}
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor={`${uid}-wh`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("allocations.selectWarehouse")}
        </label>
        <select
          id={`${uid}-wh`}
          required
          aria-invalid={!!errors.warehouse}
          value={warehouseId}
          onChange={(e) => {
            setWarehouseId(e.target.value);
            setBinId("");
            if (errors.warehouse) setErrors((p) => ({ ...p, warehouse: "" }));
          }}
          className="input"
        >
          <option value="">{t("allocations.chooseAWarehouse")}</option>
          {warehouses.map((w) => {
            const avail = w.totalCapacity - w.usedCapacity;
            const pct =
              w.totalCapacity > 0
                ? Math.round((w.usedCapacity / w.totalCapacity) * 100)
                : 0;
            return (
              <option key={w._id} value={w._id}>
                {t("allocations.nameFree", { name: w.name, n: Math.max(0, avail).toLocaleString() })} · {pct}%
              </option>
            );
          })}
        </select>
        {errors.warehouse && (
          <p
            role="alert"
            className="mt-1 text-sm text-[var(--status-danger-text)]"
          >
            {errors.warehouse}
          </p>
        )}
        {selectedWarehouse && (
          <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
            {t("allocations.available")}{" "}
            <strong>{t("listCommon.units", { n: Math.max(0, remainingCapacity ?? 0).toLocaleString() })}</strong>
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor={`${uid}-qty`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("allocations.quantity")}
        </label>
        <input
          id={`${uid}-qty`}
          required
          type="number"
          min={0}
          step="any"
          value={quantity}
          onChange={(e) => {
            setQuantity(e.target.value);
            if (errors.quantity) setErrors((p) => ({ ...p, quantity: "" }));
          }}
          aria-invalid={!!errors.quantity || (quantity.trim() !== "" && !(qty > 0))}
          aria-describedby={`${uid}-qty-error`}
          className={`input ${errors.quantity ? "input-error" : ""}`}
          placeholder={t("allocations.enterQuantityToAllocate")}
        />
        {errors.quantity && (
          <p
            role="alert"
            className="mt-1 text-sm text-[var(--status-danger-text)]"
          >
            {errors.quantity}
          </p>
        )}
        {!errors.quantity && quantity.trim() !== "" && !(qty > 0) && (
          <p id={`${uid}-qty-error`} role="alert" className="mt-1 text-xs text-[var(--status-danger-text)]">{t("allocations.moreThanZero")}</p>
        )}
        {selectedItem && unallocated !== null && (
          <p
            className={`text-xs mt-1 ${itemQtyOk ? "" : "text-[var(--status-danger-text)]"}`}
            style={itemQtyOk ? { color: "var(--text-muted)" } : undefined}
          >
            {itemQtyOk ? (
              <>
                {t("allocations.unallocated")} {selectedItem.name}:{" "}
                <strong>{t("listCommon.units", { n: unallocated.toLocaleString() })}</strong>
              </>
            ) : (
              t("allocations.onlyLeft", { n: Math.max(0, unallocated).toLocaleString(), name: selectedItem.name })
            )}
          </p>
        )}
      </div>

      {/* AI recommendations */}
      {recommendations.length > 0 && (
        <div
          className="rounded-lg px-3 py-2.5 space-y-1.5"
          style={{ background: "var(--surface-hover)" }}
        >
          <p
            className="text-xs font-medium flex items-center gap-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            <Warehouse size={12} /> {t("allocations.recommendedWarehouses")}
          </p>
          {recommendations.map((r) => (
            <button
              type="button"
              key={r.warehouse._id}
              onClick={() => { setWarehouseId(r.warehouse._id); setBinId(""); }}
              className={`w-full flex items-center justify-between text-left text-xs rounded-md px-2 py-1.5 transition-colors hover:bg-[var(--surface)] ${warehouseId === r.warehouse._id ? "ring-1 ring-[var(--brand-500)]" : ""}`}
            >
              <span style={{ color: "var(--text-primary)" }}>
                {r.warehouse.name}{" "}
                <span style={{ color: "var(--text-muted)" }}>· {r.reason}</span>
              </span>
              <span style={{ color: "var(--text-muted)" }}>
                {r.utilization}% · {t("heatmap.freeN", { n: r.remainingCapacity.toLocaleString() })}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Capacity check */}
      {selectedWarehouse && qty > 0 && (
        <div
          className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${capacityOk ? "bg-[var(--status-success-bg)]  text-[var(--status-success-text)] " : "bg-[var(--status-danger-bg)]  text-[var(--status-danger-text)] "}`}
        >
          {capacityOk ? <CheckCircle size={14} /> : <AlertTriangle size={14} />}
          {capacityOk
            ? t("allocations.fits", { n: (remainingCapacity! - qty).toLocaleString() })
            : t("allocations.doesNotFit", { n: Math.max(0, remainingCapacity ?? 0).toLocaleString() })}
        </div>
      )}

      {/* Resource checks */}
      {resourceChecks.length > 0 && qty > 0 && (
        <div className="space-y-1">
          <p
            className="text-xs font-medium"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("allocations.resourceRequirements")}
          </p>
          {resourceChecks.map((rc) => (
            <div
              key={rc.name}
              className={`flex items-center justify-between rounded-lg px-3 py-1.5 text-xs ${rc.ok ? "bg-[var(--status-success-bg)]  text-[var(--status-success-text)] " : "bg-[var(--status-danger-bg)]  text-[var(--status-danger-text)] "}`}
            >
              <span className="flex items-center gap-1.5">
                {rc.ok ? (
                  <CheckCircle size={12} />
                ) : (
                  <AlertTriangle size={12} />
                )}
                {rc.name}
              </span>
              <span>
                {t("allocations.needHave", { need: rc.needed.toLocaleString(), have: rc.available.toLocaleString() })}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label
            htmlFor={`${uid}-batch`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("allocations.batchLotOptional")}
          </label>
          <input
            id={`${uid}-batch`}
            value={batchNumber}
            maxLength={80}
            onChange={(e) => setBatchNumber(e.target.value)}
            className="input"
            placeholder={t("allocations.eGLot2026A")}
          />
        </div>
        <div>
          <label
            htmlFor={`${uid}-exp`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("allocations.expiryDateOptional")}
          </label>
          <input
            id={`${uid}-exp`}
            type="date"
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
            className="input"
          />
        </div>
      </div>

      {warehouseBins && warehouseBins.length > 0 && (
        <div>
          <label
            htmlFor={`${uid}-bin`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("allocations.storageBinZoneOptional")}
          </label>
          <select
            id={`${uid}-bin`}
            value={binId}
            onChange={(e) => setBinId(e.target.value)}
            className="input"
          >
            <option value="">{t("allocations.noSpecificBin")}</option>
            {warehouseBins.map((b) => (
              <option key={b._id} value={b._id}>
                {b.code}
                {b.zone ? ` (${b.zone})` : ""}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="flex justify-end gap-3 pt-2">
        <button type="button" onClick={onClose} className="btn btn-secondary">
          {t("common.cancel")}
        </button>
        <button
          type="submit"
          disabled={!canSubmit || isSubmitting}
          className="btn btn-primary disabled:opacity-40 flex items-center gap-2"
        >
          {isSubmitting && (
            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
          )}
          {t("allocations.allocateButton")}
        </button>
      </div>
    </form>
  );
}
