import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "convex/react";
import { ShieldCheck } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useToast } from "../../components/Toast";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { Button } from "../../components/ui";

const SHOWN = 5;

/** Shown while the workspace has one admin: setup and settings should not hang on a single person. */
export default function SecondAdminCard() {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const { addToast } = useToast();
  const users = useQuery(api.users.listUsers, currentOrgId ? { organizationId: currentOrgId } : "skip");
  const setRole = useMutation(api.users.updateUserRole);
  if (!users || !currentOrgId) return null;
  const admins = users.filter((u) => u.role === "ADMIN");
  if (admins.length !== 1) return null;
  const others = users.filter((u) => u.role !== "ADMIN").slice(0, SHOWN);

  async function promote(id: Id<"users">, name: string) {
    try {
      await setRole({ userId: id, role: "ADMIN" });
      addToast(t("secondAdmin.promoted", { name }), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  return (
    <div className="card p-5 space-y-3 max-w-xl" aria-label={t("secondAdmin.title")}>
      <div className="flex items-center gap-2">
        <ShieldCheck size={16} className="text-[var(--text-secondary)]" aria-hidden="true" />
        <h2 className="text-sm font-medium text-[var(--text-primary)]">{t("secondAdmin.title")}</h2>
      </div>
      <p className="text-xs text-[var(--text-secondary)]">{t("secondAdmin.why")}</p>
      {others.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">{t("secondAdmin.invite")}</p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {others.map((u) => (
            <li key={u._id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate text-[var(--text-primary)]">{u.name || u.email}</span>
              <Button type="button" variant="secondary" onClick={() => void promote(u._id, u.name || u.email)} aria-label={t("secondAdmin.makeNamed", { name: u.name || u.email })}>
                {t("secondAdmin.make")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
