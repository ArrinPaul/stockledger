import { useTranslation } from "react-i18next";
import { useQuery } from "convex/react";
import { History } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { describeAction, detailSummary } from "../../utils/activityText";
import { formatDate } from "../../i18n";

/** Everything the audit log recorded about one item, newest first. */
export default function ItemActivity({ itemId }: { itemId: string }) {
  const { t } = useTranslation();
  const logs = useQuery(api.auditLogs.getLogsForEntity, { entityType: "item", entityId: itemId });
  return (
    <div className="card p-5">
      <h2 className="font-semibold flex items-center gap-2 mb-4" style={{ color: "var(--text-primary)" }}>
        <History size={16} style={{ color: "var(--accent)" }} aria-hidden="true" /> {t("itemDetail.activity")}
      </h2>
      {logs === undefined ? null : logs.length === 0 ? (
        <p className="text-sm text-center py-6" style={{ color: "var(--text-muted)" }}>{t("itemDetail.noActivity")}</p>
      ) : (
        <ol className="space-y-3" aria-label={t("itemDetail.activity")}>
          {logs.slice(0, 50).map((l) => (
            <li key={l._id} className="flex items-start gap-3 text-sm">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: "var(--accent)" }} aria-hidden="true" />
              <div className="min-w-0">
                <p style={{ color: "var(--text-primary)" }}>{describeAction(l.action)}</p>
                {detailSummary(l.details) && <p className="text-xs" style={{ color: "var(--text-muted)" }}>{detailSummary(l.details)}</p>}
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {l.performedByName} · {formatDate(l.timestamp)}, {new Date(l.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
