import { useId } from "react";
import { useOrganization } from "../contexts/OrganizationContext";
import { useTranslation } from "react-i18next";
import type { CustomFieldDef, CustomFieldValue } from "../types";

interface Props {
  defs: CustomFieldDef[];
  values: Record<string, CustomFieldValue>;
  onChange: (next: Record<string, CustomFieldValue>) => void;
  category?: string;
}

export function CustomFieldsInput({ defs, values, onChange, category }: Props) {
  const { t } = useTranslation();
  const { selectedOrganization } = useOrganization();
  const uid = useId();
  const applicable = defs.filter(
    (d) =>
      !d.archived &&
      (!d.category || (category && d.category.toLowerCase() === category.toLowerCase()))
  );

  if (applicable.length === 0) return null;

  function setField(key: string, nextVal: CustomFieldValue | undefined) {
    const next = { ...values };
    if (
      nextVal === undefined ||
      nextVal === "" ||
      (Array.isArray(nextVal) && nextVal.length === 0)
    ) {
      delete next[key];
    } else {
      next[key] = nextVal;
    }
    onChange(next);
  }

  return (
    <div className="pt-2 border-t border-[var(--border)] space-y-3">
      <p className="text-[11px] font-semibold text-[var(--text-muted)]">
        {t("customFields.title")}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {applicable.map((f) => {
          const val = values[f.key];
          const labelText = `${f.name}${f.required ? " *" : ""}`;

          if (f.fieldType === "boolean") {
            return (
              <label
                key={f._id}
                className="flex items-center gap-2 text-xs text-[var(--text-primary)] pt-4"
              >
                <input
                  type="checkbox"
                  checked={Boolean(val)}
                  onChange={(e) => setField(f.key, e.target.checked)}
                />
                {labelText}
              </label>
            );
          }

          if (f.fieldType === "longtext") {
            return (
              <div key={f._id} className="sm:col-span-2">
                <label htmlFor={`${uid}-${f._id}`} className="block text-[12px] font-medium mb-1 text-[var(--text-secondary)]">
                  {labelText}
                </label>
                <textarea
                  id={`${uid}-${f._id}`}
                  maxLength={2000}
                  rows={2}
                  required={f.required}
                  value={typeof val === "string" ? val : ""}
                  onChange={(e) => setField(f.key, e.target.value)}
                  className="input text-xs"
                />
              </div>
            );
          }

          if (f.fieldType === "select") {
            return (
              <div key={f._id}>
                <label htmlFor={`${uid}-${f._id}`} className="block text-[12px] font-medium mb-1 text-[var(--text-secondary)]">
                  {labelText}
                </label>
                <select
                  id={`${uid}-${f._id}`}
                  required={f.required}
                  value={typeof val === "string" ? val : ""}
                  onChange={(e) => setField(f.key, e.target.value)}
                  className="input text-xs"
                >
                  <option value="">{t("common.select")}</option>
                  {(f.options ?? []).map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
            );
          }

          if (f.fieldType === "multiselect") {
            const selected = Array.isArray(val) ? val : [];
            return (
              <div key={f._id} className="sm:col-span-2">
                <span id={`${uid}-${f._id}`} className="block text-[12px] font-medium mb-1 text-[var(--text-secondary)]">
                  {labelText}
                </span>
                <div role="group" aria-labelledby={`${uid}-${f._id}`} className="flex flex-wrap gap-2">
                  {(f.options ?? []).map((o) => {
                    const checked = selected.includes(o);
                    return (
                      <label
                        key={o}
                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-[var(--border)] text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...selected, o]
                              : selected.filter((x) => x !== o);
                            setField(f.key, next);
                          }}
                        />
                        {o}
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          }

          if (f.fieldType === "number" || f.fieldType === "currency") {
            return (
              <div key={f._id}>
                <label htmlFor={`${uid}-${f._id}`} className="block text-[12px] font-medium mb-1 text-[var(--text-secondary)]">
                  {labelText}
                  {f.fieldType === "currency" ? ` (${selectedOrganization?.currency ?? "USD"})` : ""}
                </label>
                <input
                  id={`${uid}-${f._id}`}
                  type="number"
                  step="any"
                  min={f.min}
                  max={f.max}
                  required={f.required}
                  value={typeof val === "number" ? val : ""}
                  onChange={(e) =>
                    setField(
                      f.key,
                      e.target.value === "" ? undefined : Number(e.target.value)
                    )
                  }
                  className="input text-xs tabular-nums"
                />
              </div>
            );
          }

          return (
            <div key={f._id}>
              <label htmlFor={`${uid}-${f._id}`} className="block text-[12px] font-medium mb-1 text-[var(--text-secondary)]">
                {labelText}
                {f.fieldType === "reference" && f.referenceEntityType
                  ? ` (${f.referenceEntityType} ID)`
                  : ""}
              </label>
              <input
                id={`${uid}-${f._id}`}
                type={f.fieldType === "date" ? "date" : "text"}
                required={f.required}
                minLength={f.min}
                maxLength={f.max ?? 2000}
                pattern={f.pattern}
                value={typeof val === "string" ? val : ""}
                onChange={(e) => setField(f.key, e.target.value)}
                className="input text-xs"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
