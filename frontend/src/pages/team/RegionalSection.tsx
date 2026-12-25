import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useUndoableChange } from "../../hooks/useUndoableChange";
import { Button } from "../../components/ui";
import { CURRENCIES, currencyLabel, timeZones } from "../../utils/region";
import AdminOnlyNote from "./AdminOnlyNote";

/** Each language in its own words, whatever the page language is. */
const LANGUAGES = [["en", "English"], ["hi", "हिन्दी"]] as const;

type Regional = { locale: string; currency: string; timezone: string; valuationMethod: "FIFO" | "FEFO" | "WEIGHTED_AVG" };

export default function RegionalSection() {
  const { t } = useTranslation();
  const { currentOrgId, selectedOrganization: org } = useOrganization();
  const { isAdmin } = usePermissions();
  const updateOrganization = useMutation(api.organizations.updateOrganization);
  const undoable = useUndoableChange();
  // Only what was chosen here; the rest follows the saved values, also when someone else saves meanwhile
  const [draft, setDraft] = useState<Partial<Regional>>({});
  const [saving, setSaving] = useState(false);
  const saved: Regional = {
    locale: org?.locale?.startsWith("hi") ? "hi" : "en",
    currency: org?.currency ?? "USD",
    timezone: org?.timezone ?? "UTC",
    valuationMethod: org?.valuationMethod ?? "FIFO",
  };
  const shown = { ...saved, ...draft };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!currentOrgId) return;
    setSaving(true);
    const ok = await undoable({
      apply: () => updateOrganization({ id: currentOrgId, ...shown }),
      revert: () => updateOrganization({ id: currentOrgId, ...saved }),
      message: t("team.regionalValuationSettingsSaved"),
    });
    if (ok) setDraft({});
    setSaving(false);
  }

  if (!isAdmin) return <AdminOnlyNote />;
  const label = "block text-xs font-medium text-[var(--text-secondary)] space-y-1.5 min-w-0";
  return (
    <form onSubmit={save} className="card p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold text-[var(--text-muted)]">{t("team.languageCurrencyTimezone")}</h2>
        <Button type="submit" variant="secondary" loading={saving}>
          {t("team.saveRegional")}
        </Button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className={label}>
          <span>{t("team.organizationLanguage")}</span>
          <select value={shown.locale} onChange={(e) => setDraft((d) => ({ ...d, locale: e.target.value }))} className="input text-xs w-full">
            {LANGUAGES.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span>{t("team.organizationCurrency")}</span>
          <select value={shown.currency} onChange={(e) => setDraft((d) => ({ ...d, currency: e.target.value }))} className="input text-xs w-full">
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {currencyLabel(c)}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span>{t("team.organizationTimezone")}</span>
          <select value={shown.timezone} onChange={(e) => setDraft((d) => ({ ...d, timezone: e.target.value }))} className="input text-xs w-full">
            {timeZones(saved.timezone).map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span>{t("team.inventoryValuationMethod")}</span>
          <select
            value={shown.valuationMethod}
            onChange={(e) => setDraft((d) => ({ ...d, valuationMethod: e.target.value as Regional["valuationMethod"] }))}
            className="input text-xs w-full"
          >
            <option value="FIFO">{t("team.valuationFifo")}</option>
            <option value="FEFO">{t("team.valuationFefo")}</option>
            <option value="WEIGHTED_AVG">{t("team.valuationWeightedAvg")}</option>
          </select>
        </label>
      </div>
      <p className="text-xs text-[var(--text-muted)]">{t("team.languageHelp")}</p>
    </form>
  );
}
