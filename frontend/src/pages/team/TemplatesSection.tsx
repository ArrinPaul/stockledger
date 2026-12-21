import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useConvex, useMutation, useQuery } from "convex/react";
import { Download, LayoutTemplate, RotateCcw, Upload } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { TEMPLATE_COLOURS, WORKSPACE_TEMPLATES, type WorkspaceTemplate } from "../../../../convex/lib/templates";
import { parseSetup, SETUP_MAX_BYTES } from "../../../../convex/lib/setupFile";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useToast } from "../../components/Toast";
import Modal from "../../components/Modal";
import { Button } from "../../components/ui";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { INDUSTRY_PRESETS } from "../../config/domain";
import { WIDGET_CATALOG, widgetTitle } from "../../config/dashboardTemplates";


/** Settings, Templates: pick a whole starting setup, see what it changes, apply it, undo it. */
export default function TemplatesSection({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const { isAdmin } = usePermissions();
  const { addToast } = useToast();
  const apply = useMutation(api.templates.applyTemplate);
  const revert = useMutation(api.templates.revertTemplate);
  const importSetup = useMutation(api.templates.importSetup);
  const convex = useConvex();
  const fileRef = useRef<HTMLInputElement>(null);
  // Text of a setup file waiting in the preview; null when the preview shows a built-in template
  const [fileText, setFileText] = useState<string | null>(null);
  const state = useQuery(api.templates.getTemplateState, currentOrgId && isAdmin ? { organizationId: currentOrgId } : "skip");
  const [preview, setPreview] = useState<WorkspaceTemplate | null>(null);
  const [replaceDashboard, setReplaceDashboard] = useState(false);
  const [setModules, setSetModules] = useState(false);
  const [useColour, setUseColour] = useState(false);
  const setBranding = useMutation(api.branding.setBranding);
  const [busy, setBusy] = useState(false);

  async function confirmApply() {
    if (!currentOrgId || !preview) return;
    setBusy(true);
    try {
      const res = fileText !== null
        ? await importSetup({ organizationId: currentOrgId, setup: fileText, replaceDashboard, setModules })
        : await apply({ organizationId: currentOrgId, templateId: preview.id, replaceDashboard, setModules });
      const colour = fileText === null ? TEMPLATE_COLOURS[preview.id] : undefined;
      if (useColour && colour) await setBranding({ organizationId: currentOrgId, brandColor: colour });
      addToast(t("templates.applied", { name: preview.name, count: res ? res.added.categories + res.added.units + res.added.fields + res.added.rules : 0 }), "success");
      setPreview(null);
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function exportFile() {
    if (!currentOrgId) return;
    setBusy(true);
    try {
      const data = await convex.query(api.templates.exportSetup, { organizationId: currentOrgId });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "stockledger-setup.json";
      link.click();
      URL.revokeObjectURL(url);
      addToast(t("templates.exported"), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function chooseFile(file: File) {
    if (file.size > SETUP_MAX_BYTES) return void addToast(t("templates.fileTooLarge"), "error");
    const text = await file.text();
    // the same rules the server applies; nothing in the file is ever run
    const parsed = parseSetup(text, WIDGET_CATALOG.map((w) => w.type));
    if (!parsed.ok) return void addToast(t("templates.importFailed", { reason: parsed.error }), "error");
    setFileText(text);
    setReplaceDashboard(false);
    setSetModules(false);
    setPreview(parsed.template);
  }

  async function undo() {
    if (!currentOrgId) return;
    setBusy(true);
    try {
      await revert({ organizationId: currentOrgId });
      addToast(t("templates.undone"), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  const lastName = state && !state.reverted ? (WORKSPACE_TEMPLATES.find((x) => x.id === state.templateId)?.name ?? t("templates.importedName")) : undefined;

  return (
    <div className="space-y-5">
      {!embedded && <div className="card p-5">
        <div className="flex items-center gap-2">
          <LayoutTemplate size={14} style={{ color: "var(--accent)" }} aria-hidden="true" />
          <h2 className="text-xs font-semibold text-[var(--text-muted)]">{t("templates.title")}</h2>
        </div>
        <p className="mt-2 text-xs text-[var(--text-secondary)] max-w-2xl">{t("templates.intro")}</p>
        {!isAdmin && <p className="mt-2 text-xs text-[var(--text-muted)]">{t("templates.adminOnly")}</p>}
      </div>}

      {lastName && (
        <div className="card p-4 flex flex-wrap items-center justify-between gap-3" role="status">
          <p className="text-xs text-[var(--text-secondary)]">{t("templates.lastApplied", { name: lastName })}</p>
          <Button type="button" variant="secondary" loading={busy} onClick={undo}>
            <RotateCcw size={14} aria-hidden="true" /> {t("templates.undo")}
          </Button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {WORKSPACE_TEMPLATES.map((tpl) => {
          const current = selectedOrganization?.industry === tpl.industry && state?.templateId === tpl.id && !state.reverted;
          return (
            <div key={tpl.id} className="card p-5 flex flex-col gap-3">
              <div>
                <h3 className="font-display text-base text-[var(--text-primary)]">{tpl.name}</h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{tpl.description}</p>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                {t("templates.counts", { widgets: tpl.dashboard.length, fields: tpl.customFields.length, categories: tpl.categories.length })}
              </p>
              <div className="mt-auto flex items-center justify-between gap-2">
                {current ? <span className="text-[11px] text-[var(--text-muted)]">{t("templates.inUse")}</span> : <span />}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!isAdmin}
                  onClick={() => {
                    setFileText(null);
                    setReplaceDashboard(false);
                    setSetModules(false);
                    setUseColour(false);
                    setPreview(tpl);
                  }}
                >
                  {t("templates.preview")}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {!embedded && <div className="card p-5 space-y-3">
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{t("templates.shareTitle")}</h3>
        <p className="text-xs text-[var(--text-secondary)] max-w-2xl">{t("templates.shareIntro")}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={!isAdmin || busy} onClick={exportFile}>
            <Download size={13} aria-hidden="true" /> {t("templates.exportSetup")}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            aria-label={t("templates.importSetup")}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void chooseFile(f);
            }}
          />
          <Button type="button" variant="secondary" size="sm" disabled={!isAdmin || busy} onClick={() => fileRef.current?.click()}>
            <Upload size={13} aria-hidden="true" /> {t("templates.importSetup")}
          </Button>
        </div>
      </div>}

      <Modal open={preview !== null} onClose={() => setPreview(null)} title={preview?.name ?? ""}>
        {preview && (
          <div className="space-y-4 text-xs text-[var(--text-secondary)]">
            <p>{preview.description}</p>
            <dl className="space-y-3">
              <div>
                <dt className="font-semibold text-[var(--text-primary)]">{t("templates.sets")}</dt>
                <dd>{t("templates.setsDetail", { industry: INDUSTRY_PRESETS[preview.industry].label, terms: preview.terms?.items ?? INDUSTRY_PRESETS[preview.industry].terms.items })}</dd>
              </div>
              <div>
                <dt className="font-semibold text-[var(--text-primary)]">{t("templates.adds")}</dt>
                <dd>{preview.categories.join(", ")}</dd>
                <dd>{preview.units.map((u) => u.symbol).join(", ")}</dd>
                <dd>{preview.customFields.map((f) => f.name).join(", ")}</dd>
              </div>
              <div>
                <dt className="font-semibold text-[var(--text-primary)]">{t("templates.dashboardWidgets")}</dt>
                <dd>{preview.dashboard.map((w) => widgetTitle(w.type)).join(", ")}</dd>
              </div>
            </dl>
            <p className="text-[var(--text-muted)]">{t("templates.safe")}</p>
            <label className="flex items-start gap-2 text-[var(--text-primary)]">
              <input type="checkbox" className="mt-0.5" checked={replaceDashboard} onChange={(e) => setReplaceDashboard(e.target.checked)} />
              <span>{t("templates.replaceDashboard")}</span>
            </label>
            <label className="flex items-start gap-2 text-[var(--text-primary)]">
              <input type="checkbox" className="mt-0.5" checked={setModules} onChange={(e) => setSetModules(e.target.checked)} />
              <span>{t("templates.setModules", { list: preview.modules.map((m) => t(`modules.items.${m}.name`)).join(", ") })}</span>
            </label>
            {fileText === null && TEMPLATE_COLOURS[preview.id] && (
              <label className="flex items-start gap-2 text-[var(--text-primary)]">
                <input type="checkbox" className="mt-0.5" checked={useColour} onChange={(e) => setUseColour(e.target.checked)} />
                <span className="inline-flex items-center gap-2">
                  {t("templates.useColour")}
                  <span aria-hidden="true" className="inline-block h-4 w-4 rounded-full border border-[var(--border)]" style={{ background: TEMPLATE_COLOURS[preview.id] }} />
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">{TEMPLATE_COLOURS[preview.id]}</span>
                </span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setPreview(null)}>
                {t("common.cancel")}
              </Button>
              <Button type="button" variant="primary" loading={busy} onClick={confirmApply}>
                {t("templates.apply")}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
