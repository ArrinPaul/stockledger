import { useTranslation } from "react-i18next";
import { useState, useId } from "react";
import { CustomFieldsInput } from "../../components/CustomFieldsInput";
import type { CustomFieldDef } from "../../types";
import type { FormData, CategoryOption, UnitOption } from "./shared";

export function ItemForm({
  initial,
  itemLabel,
  customFieldDefs,
  categories,
  units,
  parentItems,
  editingItemId,
  onSubmit,
  onClose,
}: {
  initial?: Partial<FormData>;
  itemLabel?: string;
  customFieldDefs?: CustomFieldDef[];
  categories?: CategoryOption[];
  units?: UnitOption[];
  parentItems?: Array<{ _id: string; name: string; parentItemId?: string }>;
  editingItemId?: string;
  onSubmit: (d: FormData) => Promise<void> | void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const uid = useId();
  const [form, setForm] = useState<FormData>({
    name: initial?.name ?? "",
    quantity: initial?.quantity ?? "",
    sku: initial?.sku ?? "",
    category: initial?.category ?? "",
    categoryId: initial?.categoryId ?? "",
    parentItemId: initial?.parentItemId ?? "",
    variantSize: initial?.variantSize ?? "",
    variantColour: initial?.variantColour ?? "",
    unit: initial?.unit ?? "",
    baseUnitId: initial?.baseUnitId ?? "",
    purchaseUnitId: initial?.purchaseUnitId ?? "",
    salesUnitId: initial?.salesUnitId ?? "",
    unitCost: initial?.unitCost ?? "",
    customFields: initial?.customFields ?? {},
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const set = (k: keyof FormData, v: string) => {
    setForm((p) => ({ ...p, [k]: v }));
    // Clear error when user starts typing
    if (errors[k]) {
      setErrors((prev) => ({ ...prev, [k]: "" }));
    }
  };

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    // Validate name
    if (!form.name.trim() || form.name.length > 100) newErrors.name = t("items.nameLength");

    // Validate quantity
    const qty = Number(form.quantity);
    if (!(qty >= 0 && qty <= 1e9)) newErrors.quantity = t("items.quantityRange");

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
          {t("items.nameOf", { name: itemLabel ?? t("customFieldsPage.item") })} *
        </label>
        <input
          id={`${uid}-f1`}
          required
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
          className={`input ${errors.name ? "input-error" : ""}`}
          placeholder={t("items.eGHardRedWheat")}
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
      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:grid-cols-3 gap-2">
        <div>
          <label
            htmlFor={`${uid}-sku`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            SKU
          </label>
          <input
            id={`${uid}-sku`}
            maxLength={100}
            value={form.sku}
            onChange={(e) => set("sku", e.target.value)}
            className="input"
            placeholder={t("items.sku001")}
          />
        </div>
        <div>
          <label
            htmlFor={`${uid}-cat`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("items.category")}
          </label>
          <input
            id={`${uid}-cat`}
            maxLength={100}
            value={form.category}
            onChange={(e) => set("category", e.target.value)}
            className="input"
            placeholder={t("items.grainParts")}
          />
        </div>
        <div>
          <label
            htmlFor={`${uid}-unit`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("items.unit")}
          </label>
          <input
            id={`${uid}-unit`}
            maxLength={30}
            value={form.unit}
            onChange={(e) => set("unit", e.target.value)}
            className="input"
            placeholder={t("items.kgPcs")}
          />
        </div>
      </div>

      {((categories && categories.length > 0) ||
        (parentItems && parentItems.length > 0)) && (
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2">
          {categories && categories.length > 0 && (
            <div>
              <label
                htmlFor={`${uid}-cat-id`}
                className="block text-[13px] font-medium mb-1.5"
                style={{ color: "var(--text-secondary)" }}
              >
                {t("items.categoryTree")}
              </label>
              <select
                id={`${uid}-cat-id`}
                value={form.categoryId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const chosen = categories.find((c) => c._id === nextId);
                  setForm((p) => ({
                    ...p,
                    categoryId: nextId,
                    category: p.category || (chosen ? chosen.name : ""),
                  }));
                }}
                className="input"
              >
                <option value="">{t("lots.none")}</option>
                {categories.map((cat) => {
                  const parent = cat.parentId
                    ? categories.find((c) => c._id === cat.parentId)
                    : undefined;
                  return (
                    <option key={cat._id} value={cat._id}>
                      {parent ? `${parent.name} › ${cat.name}` : cat.name}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
          {parentItems && parentItems.length > 0 && (
            <div>
              <label
                htmlFor={`${uid}-parent-item`}
                className="block text-[13px] font-medium mb-1.5"
                style={{ color: "var(--text-secondary)" }}
              >
                {t("items.variantOfParentItem")}
              </label>
              <select
                id={`${uid}-parent-item`}
                value={form.parentItemId}
                onChange={(e) => set("parentItemId", e.target.value)}
                disabled={!!editingItemId}
                className="input"
              >
                <option value="">{t("items.standaloneItem")}</option>
                {parentItems
                  .filter((it) => it._id !== editingItemId && !it.parentItemId)
                  .map((it) => (
                    <option key={it._id} value={it._id}>
                      {it.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-2">
        <div>
          <label
            htmlFor={`${uid}-var-size`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("items.variantSize")}
          </label>
          <input
            id={`${uid}-var-size`}
            value={form.variantSize}
            onChange={(e) => set("variantSize", e.target.value)}
            className="input"
            placeholder={t("items.eGL500g")}
          />
        </div>
        <div>
          <label
            htmlFor={`${uid}-var-colour`}
            className="block text-[13px] font-medium mb-1.5"
            style={{ color: "var(--text-secondary)" }}
          >
            {t("items.variantColourGrade")}
          </label>
          <input
            id={`${uid}-var-colour`}
            value={form.variantColour}
            onChange={(e) => set("variantColour", e.target.value)}
            className="input"
            placeholder={t("items.eGRedGradeA")}
          />
        </div>
      </div>

      {units && units.length > 0 && (
        <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:grid-cols-3 gap-2">
          <div>
            <label
              htmlFor={`${uid}-base-unit`}
              className="block text-[13px] font-medium mb-1.5"
              style={{ color: "var(--text-secondary)" }}
            >
              {t("items.baseUnit")}
            </label>
            <select
              id={`${uid}-base-unit`}
              value={form.baseUnitId}
              onChange={(e) => {
                const nextId = e.target.value;
                const chosen = units.find((u) => u._id === nextId);
                setForm((p) => ({
                  ...p,
                  baseUnitId: nextId,
                  unit: p.unit || (chosen ? chosen.symbol : ""),
                }));
              }}
              className="input"
            >
              <option value="">{t("lots.none")}</option>
              {units.map((u) => (
                <option key={u._id} value={u._id}>
                  {u.name} ({u.symbol})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor={`${uid}-purchase-unit`}
              className="block text-[13px] font-medium mb-1.5"
              style={{ color: "var(--text-secondary)" }}
            >
              {t("items.purchaseUnit")}
            </label>
            <select
              id={`${uid}-purchase-unit`}
              value={form.purchaseUnitId}
              onChange={(e) => set("purchaseUnitId", e.target.value)}
              className="input"
            >
              <option value="">{t("items.sameAsBase")}</option>
              {units.map((u) => (
                <option key={u._id} value={u._id}>
                  {u.name} ({u.symbol})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor={`${uid}-sales-unit`}
              className="block text-[13px] font-medium mb-1.5"
              style={{ color: "var(--text-secondary)" }}
            >
              {t("items.salesUnit")}
            </label>
            <select
              id={`${uid}-sales-unit`}
              value={form.salesUnitId}
              onChange={(e) => set("salesUnitId", e.target.value)}
              className="input"
            >
              <option value="">{t("items.sameAsBase")}</option>
              {units.map((u) => (
                <option key={u._id} value={u._id}>
                  {u.name} ({u.symbol})
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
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
            step="any"
            value={form.unitCost}
            onChange={(e) => set("unitCost", e.target.value)}
            className="input"
            placeholder="0.00"
          />
        </div>
      </div>
      <div>
        <label
          htmlFor={`${uid}-f2`}
          className="block text-[13px] font-medium mb-1.5"
          style={{ color: "var(--text-secondary)" }}
        >
          {t("items.quantityUnits")}
        </label>
        <input
          id={`${uid}-f2`}
          required
          type="number"
          min={0}
          step="any"
          value={form.quantity}
          onChange={(e) => set("quantity", e.target.value)}
          className={`input ${errors.quantity ? "input-error" : ""}`}
          placeholder={t("items.eG500")}
        />
        {errors.quantity && (
          <p
            role="alert"
            className="mt-1 text-sm text-[var(--status-danger-text)]"
          >
            {errors.quantity}
          </p>
        )}
      </div>
      <CustomFieldsInput
        defs={customFieldDefs ?? []}
        values={form.customFields ?? {}}
        onChange={(next) => setForm((p) => ({ ...p, customFields: next }))}
        category={form.category.trim() || undefined}
      />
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
          {t("common.save")}
        </button>
      </div>
    </form>
  );
}
