import { useTranslation } from "react-i18next";
import { useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { ProgressMeter } from "../../components/ui/ProgressMeter";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";

/** Admin: how much of each limit the workspace has used. */
export default function UsageSection() {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const { isAdmin } = usePermissions();
  const usage = useQuery(api.usage.getUsage, currentOrgId && isAdmin ? { organizationId: currentOrgId } : "skip");

  if (!isAdmin) return <div className="card p-5 text-sm text-[var(--text-secondary)]">{t("usage.adminOnly")}</div>;
  return (
    <div className="space-y-6">
      {(["held", "daily"] as const).map((group) => (
        <section key={group} className="card p-5">
          <h2 className="text-sm font-semibold">{t(`usage.${group}`)}</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t(`usage.${group}Detail`)}</p>
          <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {usage?.[group].map((u) => <ProgressMeter key={u.key} label={t(`usage.${u.key}`)} value={u.used} max={u.limit} unit="" />)}
          </div>
        </section>
      ))}
    </div>
  );
}
