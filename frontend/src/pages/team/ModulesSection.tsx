import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "convex/react";
import { Blocks } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { MODULE_IDS, type ModuleId } from "../../../../convex/lib/modules";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useModules } from "../../hooks/useModules";
import { useUndoableChange } from "../../hooks/useUndoableChange";

/** Settings, Modules: switch optional parts of the product on or off. Nothing is deleted. */
export default function ModulesSection({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const { isAdmin } = usePermissions();
  const { isEnabled } = useModules();
  const undoable = useUndoableChange();
  const save = useMutation(api.modules.setEnabledModules);
  const [busy, setBusy] = useState<ModuleId | null>(null);

  async function toggle(id: ModuleId) {
    if (!currentOrgId) return;
    const next = MODULE_IDS.filter((m) => (m === id ? !isEnabled(id) : isEnabled(m)));
    const before = MODULE_IDS.filter((m) => isEnabled(m));
    setBusy(id);
    await undoable({
      apply: () => save({ organizationId: currentOrgId, modules: next }),
      revert: () => save({ organizationId: currentOrgId, modules: before }),
      message: t("undoable.moduleSaved", { name: t(`modules.items.${id}.name`), state: t(next.includes(id) ? "undoable.on" : "undoable.off") }),
    });
    setBusy(null);
  }

  return (
    <div className="space-y-5">
      {!embedded && <div className="card p-5">
        <div className="flex items-center gap-2">
          <Blocks size={14} style={{ color: "var(--accent)" }} aria-hidden="true" />
          <h2 className="text-xs font-semibold text-[var(--text-muted)]">{t("modules.title")}</h2>
        </div>
        <p className="mt-2 text-xs text-[var(--text-secondary)] max-w-2xl">{t("modules.intro")}</p>
        {!isAdmin && <p className="mt-2 text-xs text-[var(--text-muted)]">{t("modules.adminOnly")}</p>}
      </div>}

      <ul className="card divide-y divide-[var(--border)]">
        {MODULE_IDS.map((id) => {
          const on = isEnabled(id);
          return (
            <li key={id} className="flex items-center justify-between gap-4 p-4">
              <div>
                <p className="text-sm font-medium text-[var(--text-primary)]">{t(`modules.items.${id}.name`)}</p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t(`modules.items.${id}.what`)}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={t(`modules.items.${id}.name`)}
                disabled={!isAdmin || busy !== null}
                onClick={() => toggle(id)}
                className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors disabled:opacity-50 ${on ? "bg-[var(--accent)] border-[var(--accent)]" : "bg-[var(--surface-subtle)] border-[var(--border)]"}`}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${on ? "left-[1.375rem]" : "left-0.5"}`} />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-[var(--text-muted)]">{t("modules.keptNote")}</p>
    </div>
  );
}
