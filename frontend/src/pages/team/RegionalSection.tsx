import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useUndoableChange } from "../../hooks/useUndoableChange";
import { Button } from "../../components/ui";

export default function RegionalSection() {
  const { t } = useTranslation();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const { isAdmin } = usePermissions();
  const updateOrganization = useMutation(api.organizations.updateOrganization);
  const undoable = useUndoableChange();
  const [locale, setLocale] = useState(
    () => selectedOrganization?.locale ?? "en",
  );
  const [currency, setCurrency] = useState(
    () => selectedOrganization?.currency ?? "USD",
  );
  const [timezone, setTimezone] = useState(
    () => selectedOrganization?.timezone ?? "UTC",
  );
  const [valuationMethod, setValuationMethod] = useState<
    "FIFO" | "FEFO" | "WEIGHTED_AVG"
  >(() => selectedOrganization?.valuationMethod ?? "FIFO");
  const [savingRegional, setSavingRegional] = useState(false);

  return (
    <div className="space-y-5">
      {isAdmin && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!currentOrgId) return;
            setSavingRegional(true);
            const org = selectedOrganization;
            await undoable({
              apply: () => updateOrganization({ id: currentOrgId, locale, currency, timezone, valuationMethod }),
              revert: () =>
                updateOrganization({
                  id: currentOrgId,
                  locale: org?.locale ?? "en-US",
                  currency: org?.currency ?? "USD",
                  timezone: org?.timezone ?? "UTC",
                  valuationMethod: org?.valuationMethod ?? "FIFO",
                }),
              message: t("team.regionalValuationSettingsSaved"),
            });
            setSavingRegional(false);
          }}
          className="card p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[var(--text-muted)]">
              {t("team.languageCurrencyTimezone")}
            </h2>
            <Button type="submit" variant="secondary" disabled={savingRegional}>
              {savingRegional ? "Saving…" : "Save regional"}
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={locale}
              onChange={(e) => setLocale(e.target.value)}
              className="input text-xs"
              aria-label={t("team.organizationLanguage")}
            >
              <option value="en">English (en)</option>
              <option value="hi">हिन्दी (hi)</option>
            </select>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="input text-xs"
              aria-label={t("team.organizationCurrency")}
            >
              <option value="USD">USD ($)</option>
              <option value="INR">INR (₹)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
            </select>
            <select
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="input text-xs"
              aria-label={t("team.organizationTimezone")}
            >
              <option value="UTC">UTC</option>
              <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
              <option value="America/New_York">America/New_York (EST)</option>
              <option value="Europe/London">Europe/London (GMT)</option>
            </select>
            <select
              value={valuationMethod}
              onChange={(e) =>
                setValuationMethod(
                  e.target.value as "FIFO" | "FEFO" | "WEIGHTED_AVG",
                )
              }
              className="input text-xs"
              aria-label={t("team.inventoryValuationMethod")}
            >
              <option value="FIFO">{t("team.valuationFifo")}</option>
              <option value="FEFO">{t("team.valuationFefo")}</option>
              <option value="WEIGHTED_AVG">
                {t("team.valuationWeightedAvg")}
              </option>
            </select>
          </div>
        </form>
      )}
    </div>
  );
}
