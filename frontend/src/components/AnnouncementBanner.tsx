import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "convex/react";
import { Megaphone, X } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { useOrganization } from "../contexts/OrganizationContext";

/** The newest unread announcement, shown above the dashboard until the person dismisses it. */
export default function AnnouncementBanner() {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const list = useQuery(api.announcements.listForMe, currentOrgId ? { organizationId: currentOrgId } : "skip");
  const markRead = useMutation(api.announcements.markRead);
  const unread = (list ?? []).filter((a) => !a.read);
  // Important ones first, then newest
  const top = [...unread].sort((a, b) => (a.severity === b.severity ? b.createdAt - a.createdAt : a.severity === "important" ? -1 : 1))[0];
  if (!top || !currentOrgId) return null;
  const important = top.severity === "important";

  return (
    <section
      aria-label={t("announcements.bannerLabel")}
      role={important ? "alert" : "status"}
      className="stagger-in flex items-start gap-3 rounded-xl border p-4"
      style={{
        background: important ? "var(--status-warning-bg)" : "var(--surface)",
        borderColor: important ? "var(--status-warning-border)" : "var(--border-strong)",
      }}
    >
      <Megaphone size={18} className="mt-0.5 shrink-0" style={{ color: important ? "var(--status-warning-text)" : "var(--accent)" }} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-semibold text-[var(--text-primary)]">{top.title}</p>
        {top.body && <p className="mt-1 whitespace-pre-line break-words text-sm text-[var(--text-secondary)]">{top.body}</p>}
        {unread.length > 1 && <p className="mt-1.5 text-xs text-[var(--text-muted)]">{t("announcements.moreUnread", { count: unread.length - 1 })}</p>}
      </div>
      <button
        type="button"
        onClick={() => void markRead({ organizationId: currentOrgId, id: top._id })}
        aria-label={t("announcements.dismiss")}
        title={t("announcements.dismiss")}
        className="btn btn-ghost shrink-0"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </section>
  );
}
