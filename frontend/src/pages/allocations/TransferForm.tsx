import { useTranslation } from "react-i18next";
import { useState, useMemo, useId } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useData } from "../../contexts/DataContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useToast } from "../../components/Toast";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { confirmText } from "../../utils/confirmError";
import ConfirmDialog from "../../components/ConfirmDialog";

export function TransferForm({
  initialFromName,
  initialToName,
  initialQty,
  onClose,
}: {
  initialFromName?: string;
  initialToName?: string;
  initialQty?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { items, warehouses, allocations } = useData();
  const { currentOrgId } = useOrganization();
  const { addToast } = useToast();
  const createTransfer = useMutation(api.transfers.createTransfer);
  const uid = useId();

  const [fromWarehouseId, setFromWarehouseId] = useState<string>(
    () => warehouses.find((w) => w.name === initialFromName)?._id ?? "",
  );
  const [toWarehouseId, setToWarehouseId] = useState<string>(
    () => warehouses.find((w) => w.name === initialToName)?._id ?? "",
  );
  const [itemId, setItemId] = useState<string>("");
  const [quantity, setQuantity] = useState<string>(initialQty ?? "");
  const [notes, setNotes] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);

  const availableByItem = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of allocations) {
      if (a.warehouseId !== fromWarehouseId) continue;
      const targetId = a.itemId;
      if (!targetId) continue;
      map.set(targetId, (map.get(targetId) ?? 0) + a.allocatedQuantity);
    }
    return map;
  }, [allocations, fromWarehouseId]);

  const toWh = warehouses.find((w) => w._id === toWarehouseId);
  const toFree = toWh ? toWh.totalCapacity - toWh.usedCapacity : 0;
  const maxInSource = itemId ? (availableByItem.get(itemId) ?? 0) : 0;
  const qty = Number(quantity);
  const canSubmit =
    Boolean(
      currentOrgId &&
      itemId &&
      fromWarehouseId &&
      toWarehouseId &&
      fromWarehouseId !== toWarehouseId,
    ) &&
    Number.isFinite(qty) &&
    qty > 0 &&
    qty <= maxInSource &&
    qty <= toFree;

  async function send(confirmed = false) {
    setWarning(null);
    if (!currentOrgId || !canSubmit) return;
    setIsSubmitting(true);
    try {
      await createTransfer({
        organizationId: currentOrgId,
        itemId: itemId as Id<"items">,
        fromWarehouseId: fromWarehouseId as Id<"warehouses">,
        toWarehouseId: toWarehouseId as Id<"warehouses">,
        quantity: qty,
        notes: notes.trim() || undefined,
        confirmed,
      });
      addToast(t("allocations.transferOrderCreatedInTransit"), "success");
      onClose();
    } catch (err) {
      const ask = confirmText(err);
      if (ask) setWarning(ask);
      else addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="space-y-4"
    >
      <div>
        <label
          htmlFor={`${uid}-from`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("allocations.sourceWarehouse")}
        </label>
        <select
          id={`${uid}-from`}
          required
          value={fromWarehouseId}
          onChange={(e) => {
            setFromWarehouseId(e.target.value);
            setItemId("");
          }}
          className="input"
        >
          <option value="">{t("allocations.chooseSource")}</option>
          {warehouses.map((w) => (
            <option key={w._id} value={w._id}>
              {t("allocations.nameUsed", { name: w.name, used: w.usedCapacity.toLocaleString(), total: w.totalCapacity.toLocaleString() })}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor={`${uid}-item`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("allocations.itemToTransfer")}
        </label>
        <select
          id={`${uid}-item`}
          required
          value={itemId}
          onChange={(e) => setItemId(e.target.value)}
          className="input"
          disabled={!fromWarehouseId}
        >
          <option value="">{t("allocations.chooseItem")}</option>
          {items
            .filter((c) => (availableByItem.get(c._id) ?? 0) > 0)
            .map((c) => (
              <option key={c._id} value={c._id}>
                {c.name} ({availableByItem.get(c._id)?.toLocaleString()})
              </option>
            ))}
        </select>
      </div>

      <div>
        <label
          htmlFor={`${uid}-to`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("allocations.destinationWarehouse")}
        </label>
        <select
          id={`${uid}-to`}
          required
          value={toWarehouseId}
          onChange={(e) => setToWarehouseId(e.target.value)}
          className="input"
        >
          <option value="">{t("allocations.chooseDestination")}</option>
          {warehouses
            .filter((w) => w._id !== fromWarehouseId)
            .map((w) => (
              <option key={w._id} value={w._id}>
                {t("allocations.nameFree", { name: w.name, n: Math.max(0, w.totalCapacity - w.usedCapacity).toLocaleString() })}
              </option>
            ))}
        </select>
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
          onChange={(e) => setQuantity(e.target.value)}
          className="input"
          placeholder={t("allocations.eG50")}
        />
        {itemId && toWarehouseId && (
          <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
            {t("allocations.availableInSource")} {maxInSource.toLocaleString()} · {t("allocations.freeAtDestination", { n: Math.max(0, toFree).toLocaleString() })}
          </p>
        )}
        {itemId && toWarehouseId && quantity.trim() !== "" && !canSubmit && (
          <p role="alert" className="mt-1 text-xs text-[var(--status-danger-text)]">
            {!(qty > 0) ? t("allocations.moreThanZero") : qty > maxInSource ? t("allocations.notThatMany") : t("allocations.notEnoughRoom")}
          </p>
        )}
      </div>

      <div>
        <label
          htmlFor={`${uid}-notes`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("allocations.notesOptional")}
        </label>
        <input
          id={`${uid}-notes`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="input"
          placeholder={t("allocations.eGRebalancingOverloadedSilo")}
        />
      </div>

      <div className="flex justify-end gap-3 pt-2">
        <button type="button" onClick={onClose} className="btn btn-secondary">
          {t("common.cancel")}
        </button>
        <button
          type="submit"
          disabled={!canSubmit || isSubmitting}
          className="btn btn-primary disabled:opacity-40"
        >
          {t("allocations.createTransfer")}
        </button>
      </div>
      <ConfirmDialog
        open={warning !== null}
        onClose={() => setWarning(null)}
        onConfirm={() => void send(true)}
        title={t("allocations.heldTitle")}
        message={warning ?? ""}
        confirmLabel={t("allocations.moveAnyway")}
      />
    </form>
  );
}
