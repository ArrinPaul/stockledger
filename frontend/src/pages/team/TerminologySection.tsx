import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useUndoableChange } from "../../hooks/useUndoableChange";
import { Button } from "../../components/ui";

export default function TerminologySection() {
  const { t } = useTranslation();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const { isAdmin } = usePermissions();
  const updateOrganization = useMutation(api.organizations.updateOrganization);
  const undoable = useUndoableChange();
  const [termItem, setTermItem] = useState(
    () => selectedOrganization?.customDomainConfig?.terms?.item ?? "",
  );
  const [termItems, setTermItems] = useState(
    () => selectedOrganization?.customDomainConfig?.terms?.items ?? "",
  );
  const [termResource, setTermResource] = useState(
    () => selectedOrganization?.customDomainConfig?.terms?.resource ?? "",
  );
  const [termWarehouse, setTermWarehouse] = useState(
    () => selectedOrganization?.customDomainConfig?.terms?.warehouse ?? "",
  );
  const [savingTerms, setSavingTerms] = useState(false);
  async function handleSaveTerms(e: React.FormEvent) {
    e.preventDefault();
    if (!currentOrgId) return;
    setSavingTerms(true);
    const before = selectedOrganization?.customDomainConfig ?? {};
    const next = {
      ...selectedOrganization?.customDomainConfig,
      terms: {
        item: termItem.trim() || undefined,
        items: termItems.trim() || undefined,
        resource: termResource.trim() || undefined,
        warehouse: termWarehouse.trim() || undefined,
      },
    };
    await undoable({
      apply: () => updateOrganization({ id: currentOrgId, customDomainConfig: next }),
      revert: () => updateOrganization({ id: currentOrgId, customDomainConfig: before }),
      message: t("team.customTerminologySaved"),
    });
    setSavingTerms(false);
  }

  return (
    <div className="space-y-5">
      {isAdmin && (
        <form onSubmit={handleSaveTerms} className="card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[var(--text-muted)]">
              {t("team.customTerminologyOverrides")}
            </h2>
            <Button type="submit" variant="secondary" disabled={savingTerms}>
              {savingTerms ? "Saving…" : "Save terms"}
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={termItem}
              onChange={(e) => setTermItem(e.target.value)}
              placeholder={t("team.itemSingularEGLot")}
              className="input text-xs"
              aria-label={t("team.customItemSingularTerm")}
            />
            <input
              type="text"
              value={termItems}
              onChange={(e) => setTermItems(e.target.value)}
              placeholder={t("team.itemsPluralEGLots")}
              className="input text-xs"
              aria-label={t("team.customItemsPluralTerm")}
            />
            <input
              type="text"
              value={termResource}
              onChange={(e) => setTermResource(e.target.value)}
              placeholder={t("team.supplySingular")}
              className="input text-xs"
              aria-label={t("team.customResourceSingularTerm")}
            />
            <input
              type="text"
              value={termWarehouse}
              onChange={(e) => setTermWarehouse(e.target.value)}
              placeholder={t("team.facilitySingular")}
              className="input text-xs"
              aria-label={t("team.customWarehouseSingularTerm")}
            />
          </div>
        </form>
      )}
    </div>
  );
}
