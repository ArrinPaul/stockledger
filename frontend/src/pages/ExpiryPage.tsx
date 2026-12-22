import { useTranslation } from "react-i18next";
import { formatDate } from "../utils/formatDate";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { Hourglass } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { useOrganization } from "../contexts/OrganizationContext";
import { PageHeader } from "../components/ui";
import EmptyState from "../components/EmptyState";

type Band = "expired" | "week" | "month" | "later";
const BAND_STYLE: Record<Band, { bg: string; fg: string }> = {
  expired: { bg: "var(--status-danger-bg)", fg: "var(--status-danger-text)" },
  week: { bg: "var(--status-warning-bg)", fg: "var(--status-warning-text)" },
  month: { bg: "var(--status-info-bg)", fg: "var(--status-info-text)" },
  later: { bg: "var(--surface-hover)", fg: "var(--text-secondary)" },
};

/** First expired, first out: active lots with an expiry date, soonest first, and which lot to pick next for each item. */
export default function ExpiryPage() {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const data = useQuery(api.lots.listByExpiry, currentOrgId ? { organizationId: currentOrgId } : "skip");
  const bands: Band[] = ["expired", "week", "month", "later"];

  return (
    <div className="space-y-6">
      <PageHeader title={t("expiry.title")} description={t("expiry.subtitle")} />
      {data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="list" aria-label={t("expiry.summary")}>
          {bands.map((b) => (
            <div key={b} role="listitem" className="card p-4">
              <p className="flex items-center gap-2 text-xs text-[var(--text-secondary)]"><span className="h-2 w-2 rounded-full" style={{ background: BAND_STYLE[b].fg }} aria-hidden="true" />{t(`expiry.band_${b}`)}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text-primary)]">{data.counts[b]}</p>
            </div>
          ))}
        </div>
      )}
      {data && data.counts.noExpiry > 0 && (
        <p className="text-xs text-[var(--text-muted)]">{t("expiry.noExpiry", { count: data.counts.noExpiry })}</p>
      )}
      {data && data.rows.length === 0 ? (
        <EmptyState icon={<Hourglass size={28} aria-hidden="true" />} title={t("expiry.emptyTitle")} description={t("expiry.emptyBody")} />
      ) : (
        data && (
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[var(--text-muted)]" style={{ borderBottom: "1px solid var(--border)" }}>
                  <th scope="col" className="p-3 font-medium">{t("expiry.item")}</th>
                  <th scope="col" className="p-3 font-medium">{t("expiry.lot")}</th>
                  <th scope="col" className="p-3 font-medium">{t("expiry.where")}</th>
                  <th scope="col" className="p-3 font-medium text-right">{t("expiry.quantity")}</th>
                  <th scope="col" className="p-3 font-medium">{t("expiry.expires")}</th>
                  <th scope="col" className="p-3 font-medium">{t("expiry.action")}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.lotId} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td className="p-3 text-[var(--text-primary)]">
                      <Link to={`/items/${r.itemId}`} className="hover:underline">{r.itemName}</Link>
                    </td>
                    <td className="p-3 font-mono text-xs text-[var(--text-secondary)]">{r.lotNumber}</td>
                    <td className="p-3 text-[var(--text-secondary)]">{r.warehouseName ?? "-"}</td>
                    <td className="p-3 text-right tabular-nums">{r.quantity.toLocaleString()}</td>
                    <td className="p-3">
                      <span className="rounded px-2 py-0.5 text-xs" style={{ background: BAND_STYLE[r.band].bg, color: BAND_STYLE[r.band].fg }}>
                        {formatDate(r.expiresAt)} · {r.band === "expired" ? t("expiry.expiredAgo", { count: -r.daysLeft }) : t("expiry.daysLeft", { count: r.daysLeft })}
                      </span>
                    </td>
                    <td className="p-3 text-xs">
                      {r.band === "expired" ? (
                        <span className="rounded-full bg-[var(--status-danger-bg)] px-2 py-0.5 font-medium text-[var(--status-danger-text)]">{t("expiry.removeFromStock")}</span>
                      ) : r.useFirst ? (
                        <span className="rounded-full bg-[var(--status-success-bg)] px-2 py-0.5 font-medium text-[var(--status-success-text)]">{t("expiry.useFirst")}</span>
                      ) : (
                        <span className="text-[var(--text-muted)]">{t("expiry.later")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  );
}
