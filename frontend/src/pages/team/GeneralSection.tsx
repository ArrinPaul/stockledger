import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation } from "convex/react";
import { Building2 } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useUndoableChange } from "../../hooks/useUndoableChange";
import { Button, Input } from "../../components/ui";
import DataCard from "./DataCard";
import { INDUSTRY_PRESETS } from "../../config/domain";
import type { IndustryProfile } from "../../types";

export default function GeneralSection() {
  const { t } = useTranslation();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const { isAdmin } = usePermissions();
  const updateOrganization = useMutation(api.organizations.updateOrganization);
  const undoable = useUndoableChange();
  const [savingIndustry, setSavingIndustry] = useState(false);
  // Undefined until something is typed, so a change saved by someone else still shows
  const [nameDraft, setNameDraft] = useState<string>();
  const [warnDraft, setWarnPct] = useState<string>();
  const [critDraft, setCritPct] = useState<string>();
  const savedName = selectedOrganization?.name ?? "";
  const warnPct = warnDraft ?? String(selectedOrganization?.capacityWarningPct ?? 85);
  const critPct = critDraft ?? String(selectedOrganization?.capacityCriticalPct ?? 95);
  const [savingName, setSavingName] = useState(false);
  const [savingThresholds, setSavingThresholds] = useState(false);
  async function handleIndustryChange(industry: IndustryProfile) {
    if (!currentOrgId) return;
    setSavingIndustry(true);
    const before = selectedOrganization?.industry;
    await undoable({
      apply: () => updateOrganization({ id: currentOrgId, industry }),
      revert: () => updateOrganization({ id: currentOrgId, industry: before ?? "GENERAL" }),
      message: t("team.industryUpdated", { label: INDUSTRY_PRESETS[industry].label }),
    });
    setSavingIndustry(false);
  }
  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    const name = nameDraft?.trim();
    if (!currentOrgId || !name || name === savedName) return;
    setSavingName(true);
    const saved = await undoable({
      apply: () => updateOrganization({ id: currentOrgId, name }),
      revert: () => updateOrganization({ id: currentOrgId, name: savedName }),
      message: t("team.workspaceRenamed"),
    });
    if (saved) setNameDraft(undefined);
    setSavingName(false);
  }
  async function handleSaveThresholds(e: React.FormEvent) {
    e.preventDefault();
    if (!currentOrgId) return;
    setSavingThresholds(true);
    const org = selectedOrganization;
    try {
      const saved = await undoable({
        apply: () => updateOrganization({ id: currentOrgId, capacityWarningPct: Number(warnPct), capacityCriticalPct: Number(critPct) }),
        revert: () => updateOrganization({ id: currentOrgId, capacityWarningPct: org?.capacityWarningPct ?? 85, capacityCriticalPct: org?.capacityCriticalPct ?? 95 }),
        message: t("team.capacityAlertThresholdsUpdated"),
      });
      if (saved) {
        setWarnPct(undefined);
        setCritPct(undefined);
      }
    } finally {
      setSavingThresholds(false);
    }
  }

  return (
    <div className="space-y-5">
      {isAdmin && (
        <form onSubmit={handleSaveName} className="card p-5 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-48">
            <Input label={t("onboarding.workspaceName")} required maxLength={100} value={nameDraft ?? savedName} onChange={(e) => setNameDraft(e.target.value)} />
          </div>
          <Button type="submit" variant="secondary" loading={savingName} disabled={!nameDraft?.trim() || nameDraft.trim() === savedName}>
            {t("team.rename")}
          </Button>
        </form>
      )}
      <div className="card overflow-hidden">
        <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2
              size={14}
              style={{ color: "var(--accent)" }}
              aria-hidden="true"
            />
            <h2 className="text-xs font-semibold text-[var(--text-muted)]">
              {t("team.industryProfile")}
            </h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            {isAdmin
              ? "Configures terminology, statuses & resource types"
              : "Configured by Admin"}
          </span>
        </div>
        <div className="p-5 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div>
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {
                INDUSTRY_PRESETS[
                  selectedOrganization?.industry ?? "GENERAL"
                ].label
              }
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {
                INDUSTRY_PRESETS[
                  selectedOrganization?.industry ?? "GENERAL"
                ].description
              }
            </p>
          </div>
          {isAdmin && (
            <select
              aria-label={t("team.industryProfile2")}
              className="input w-full sm:w-64"
              disabled={savingIndustry}
              value={selectedOrganization?.industry ?? "GENERAL"}
              onChange={(e) =>
                handleIndustryChange(e.target.value as IndustryProfile)
              }
            >
              {(Object.keys(INDUSTRY_PRESETS) as IndustryProfile[]).map(
                (key) => (
                  <option key={key} value={key}>
                    {INDUSTRY_PRESETS[key].label}
                  </option>
                ),
              )}
            </select>
          )}
        </div>
        {isAdmin && (
          <form
            onSubmit={handleSaveThresholds}
            className="px-5 py-3.5 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3 bg-[var(--surface-subtle)]"
          >
            <div className="text-xs">
              <p className="font-medium text-[var(--text-primary)]">
                {t("team.capacityAlertThresholds")}
              </p>
              <p className="text-[var(--text-muted)]">
                {t("team.triggerWarningAndCriticalAlerts")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-[var(--text-secondary)]">
                {t("team.warn")}
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={warnPct}
                  onChange={(e) => setWarnPct(e.target.value)}
                  className="input w-16 ml-1.5 py-1 text-xs"
                />
              </label>
              <label className="text-xs text-[var(--text-secondary)]">
                {t("team.crit")}
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={critPct}
                  onChange={(e) => setCritPct(e.target.value)}
                  className="input w-16 ml-1.5 py-1 text-xs"
                />
              </label>
              <Button
                type="submit"
                variant="secondary"
                disabled={savingThresholds}
              >
                {savingThresholds ? "Saving…" : "Save"}
              </Button>
            </div>
          </form>
        )}
      </div>
      {isAdmin && <DataCard />}
    </div>
  );
}
