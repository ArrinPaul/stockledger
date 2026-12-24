import { useTranslation } from "react-i18next";
import { useState, useId } from "react";
import {
  validateStringLength,
  validateNumberRange,
} from "../../utils/security";
import { getDomainConfig } from "../../config/domain";
import type { IndustryProfile } from "../../types";
import type { FormData } from "./shared";

export function ResourceForm({
  initial,
  industry,
  suppliers,
  onSubmit,
  onClose,
}: {
  initial?: Partial<FormData>;
  industry?: IndustryProfile;
  suppliers?: { _id: string; name: string }[];
  onSubmit: (d: FormData) => Promise<void> | void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const domain = getDomainConfig(industry);
  const uid = useId();
  const [form, setForm] = useState<FormData>({
    name: initial?.name ?? "",
    type: initial?.type ?? domain.resourceTypes[0]?.value ?? "FERTILIZER",
    stockQuantity: initial?.stockQuantity ?? "",
    unitCost: initial?.unitCost ?? "",
    minStockThreshold: initial?.minStockThreshold ?? "",
    reorderQuantity: initial?.reorderQuantity ?? "",
    supplierId: initial?.supplierId ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const set = (k: keyof FormData, v: string) => {
    setForm((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((prev) => ({ ...prev, [k]: "" }));
  };

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};
    const nameValid = validateStringLength(form.name, 1, 100, "Resource name");
    if (!nameValid.valid) newErrors.name = nameValid.error!;
    const qty = Number(form.stockQuantity);
    const qtyValid = validateNumberRange(qty, 0, 1000000000, "Stock quantity");
    if (!qtyValid.valid) newErrors.stockQuantity = qtyValid.error!;
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    setIsSubmitting(true);
    try {
      await onSubmit(form);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label
          htmlFor={`${uid}-f1`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("resources.name")}
        </label>
        <input
          id={`${uid}-f1`}
          required
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
          className={`input ${errors.name ? "input-error" : ""}`}
          placeholder={t("resources.eGNpkFertilizer")}
        />
        {errors.name && (
          <p
            role="alert"
            className="mt-1 text-sm text-[var(--status-danger-text)]"
          >
            {errors.name}
          </p>
        )}
      </div>
      <div>
        <label
          htmlFor={`${uid}-f2`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("resources.type")}
        </label>
        <select
          id={`${uid}-f2`}
          value={form.type}
          onChange={(e) => set("type", e.target.value)}
          className="input"
        >
          {domain.resourceTypes.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label
          htmlFor={`${uid}-f3`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("resources.stockQuantity")}
        </label>
        <input
          id={`${uid}-f3`}
          required
          type="number"
          min={0}
          value={form.stockQuantity}
          onChange={(e) => set("stockQuantity", e.target.value)}
          className={`input ${errors.stockQuantity ? "input-error" : ""}`}
          placeholder={t("resources.eG100")}
        />
        {errors.stockQuantity && (
          <p
            role="alert"
            className="mt-1 text-sm text-[var(--status-danger-text)]"
          >
            {errors.stockQuantity}
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label
            htmlFor={`${uid}-f4`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("resources.minStockAlert")}
          </label>
          <input
            id={`${uid}-f4`}
            type="number"
            min={0}
            value={form.minStockThreshold}
            onChange={(e) => set("minStockThreshold", e.target.value)}
            className="input"
            placeholder={t("resources.default50")}
          />
        </div>
        <div>
          <label
            htmlFor={`${uid}-f5`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("resources.reorderQty")}
          </label>
          <input
            id={`${uid}-f5`}
            type="number"
            min={0}
            value={form.reorderQuantity}
            onChange={(e) => set("reorderQuantity", e.target.value)}
            className="input"
            placeholder={t("resources.eG200")}
          />
        </div>
      </div>
      <div>
        <div>
          <label
            htmlFor={`${uid}-cost`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("items.unitCost")}
          </label>
          <input
            id={`${uid}-cost`}
            type="number"
            min={0}
            step="0.01"
            value={form.unitCost}
            onChange={(e) => set("unitCost", e.target.value)}
            className="input"
            placeholder="0.00"
          />
        </div>
      </div>
      {suppliers && suppliers.length > 0 && (
        <div>
          <label
            htmlFor={`${uid}-sup`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("resources.supplierOptional")}
          </label>
          <select
            id={`${uid}-sup`}
            value={form.supplierId}
            onChange={(e) => set("supplierId", e.target.value)}
            className="input"
          >
            <option value="">{t("resources.noSupplier")}</option>
            {suppliers.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name}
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
          disabled={isSubmitting}
          className="btn btn-primary disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {isSubmitting && (
            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
          )}
          Save
        </button>
      </div>
    </form>
  );
}
