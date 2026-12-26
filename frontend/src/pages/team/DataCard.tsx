import { localDay } from "../../utils/exportUtils";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAction, useConvex } from "convex/react";
import { Download, Trash2 } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useToast } from "../../components/Toast";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { Button } from "../../components/ui";

/** Admin card: download every record of the organization, or delete the organization for good. */
export default function DataCard() {
  const { t } = useTranslation();
  const convex = useConvex();
  const { currentOrgId, selectedOrganization, setCurrentOrgId } = useOrganization();
  const deleteOrganization = useAction(api.orgDeletion.gdprDeleteOrganization);
  const { addToast } = useToast();
  const [exporting, setExporting] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [password, setPassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const orgName = selectedOrganization?.name ?? "";

  async function exportAll() {
    if (!currentOrgId) return;
    setExporting(true);
    try {
      await convex.mutation(api.governance.recordExport, { organizationId: currentOrgId });
      const overview = await convex.query(api.governance.exportOrganizationData, { organizationId: currentOrgId });
      const data: Record<string, unknown[]> = {};
      for (const table of overview.tables) {
        const rows: unknown[] = [];
        let cursor: string | undefined;
        for (let guard = 0; guard < 10_000; guard++) {
          const page = await convex.query(api.governance.exportOrganizationPage, { organizationId: currentOrgId, table, cursor, numItems: 500 });
          rows.push(...page.rows);
          if (page.nextCursor === null) break;
          cursor = page.nextCursor;
        }
        data[table] = rows;
      }
      const file = JSON.stringify({ ...overview, tables: undefined, data }, null, 2);
      const url = URL.createObjectURL(new Blob([file], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${orgName.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, "_").replace(/^_+$/, "") || "organization"}_export_${localDay()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      addToast(t("dataCard.exported"), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setExporting(false);
    }
  }

  async function deleteForever(e: React.FormEvent) {
    e.preventDefault();
    if (!currentOrgId) return;
    setDeleting(true);
    try {
      await deleteOrganization({ organizationId: currentOrgId, confirmName, password });
      setCurrentOrgId(null);
      window.location.assign("/");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
      setDeleting(false);
    }
  }

  return (
    <div className="card overflow-hidden">
      <div className="px-5 py-3 border-b border-[var(--border)]">
        <h2 className="text-xs font-semibold text-[var(--text-muted)]">{t("dataCard.title")}</h2>
      </div>
      <div className="p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--text-secondary)] max-w-md">{t("dataCard.exportHelp")}</p>
          <Button type="button" variant="secondary" loading={exporting} onClick={exportAll}>
            <Download size={14} aria-hidden="true" /> {t("dataCard.export")}
          </Button>
        </div>
        <div className="rounded-lg border border-[var(--status-danger-border)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--text-secondary)] max-w-md">{t("dataCard.deleteHelp")}</p>
            {!showDelete && (
              <Button type="button" variant="secondary" className="text-[var(--status-danger-text)] border-[var(--status-danger-border)]" onClick={() => setShowDelete(true)}>
                <Trash2 size={14} aria-hidden="true" /> {t("dataCard.delete")}
              </Button>
            )}
          </div>
          {showDelete && (
            <form onSubmit={deleteForever} className="mt-4 space-y-3 max-w-sm">
              <label className="block text-xs text-[var(--text-secondary)]">
                {t("dataCard.typeName", { name: orgName })}
                <input className="input mt-1 w-full" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoComplete="off" />
              </label>
              <label className="block text-xs text-[var(--text-secondary)]">
                {t("dataCard.password")}
                <input type="password" className="input mt-1 w-full" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
              </label>
              <div className="flex gap-2">
                <Button type="submit" variant="danger" loading={deleting} disabled={confirmName.trim() !== orgName || password === ""}>
                  {t("dataCard.deleteForever")}
                </Button>
                <Button type="button" variant="secondary" onClick={() => { setShowDelete(false); setConfirmName(""); setPassword(""); }}>
                  {t("common.cancel")}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
