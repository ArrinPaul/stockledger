import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useUndoableChange } from "../../hooks/useUndoableChange";
import { Button, Input } from "../../components/ui";
import type { CustomDomainConfig } from "../../types";
import AdminOnlyNote from "./AdminOnlyNote";

type Terms = NonNullable<CustomDomainConfig["terms"]>;
const TERM_KEYS = ["item", "items", "resource", "resources", "warehouse", "warehouses", "allocation", "allocations"] as const;

export default function TerminologySection() {
  const { t } = useTranslation();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const { isAdmin } = usePermissions();
  const updateOrganization = useMutation(api.organizations.updateOrganization);
  const undoable = useUndoableChange();
  // Only what was typed here; the rest follows the saved values, also when someone else saves meanwhile
  const [draft, setDraft] = useState<Terms>({});
  const [saving, setSaving] = useState(false);
  const config = selectedOrganization?.customDomainConfig;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!currentOrgId) return;
    setSaving(true);
    const before = config ?? {};
    const merged = { ...config?.terms, ...draft };
    const terms: Terms = {};
    for (const k of TERM_KEYS) if (merged[k]?.trim()) terms[k] = merged[k].trim();
    const saved = await undoable({
      apply: () => updateOrganization({ id: currentOrgId, customDomainConfig: { ...config, terms } }),
      revert: () => updateOrganization({ id: currentOrgId, customDomainConfig: before }),
      message: t("team.customTerminologySaved"),
    });
    if (saved) setDraft({});
    setSaving(false);
  }

  if (!isAdmin) return <AdminOnlyNote />;
  return (
    <form onSubmit={save} className="card p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold text-[var(--text-muted)]">{t("team.customTerminologyOverrides")}</h2>
        <Button type="submit" variant="secondary" loading={saving}>
          {t("team.saveTerms")}
        </Button>
      </div>
      <p className="text-xs text-[var(--text-secondary)]">{t("team.termsHelp")}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {TERM_KEYS.map((k) => (
          <Input
            key={k}
            label={t(`team.term.${k}`)}
            value={draft[k] ?? config?.terms?.[k] ?? ""}
            maxLength={40}
            onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
          />
        ))}
      </div>
    </form>
  );
}
