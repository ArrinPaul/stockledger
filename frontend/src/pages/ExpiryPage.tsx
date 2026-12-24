import { useTranslation } from "react-i18next";
import { useState } from "react";
import { formatDay } from "../utils/formatDate";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { Hourglass } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { useOrganization } from "../contexts/OrganizationContext";
import { PageHeader } from "../components/ui";
import EmptyState from "../components/EmptyState";
import Pagination from "../components/Pagination";
import SearchBar from "../components/SearchBar";
import { usePagination } from "../hooks/usePagination";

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
  const [band, setBand] = useState<Band | null>(null);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = (data?.rows ?? []).filter(
    (r) => (!band || r.band === band) && (!q || `${r.itemName} ${r.lotNumber} ${r.warehouseName ?? ""}`.toLowerCase().includes(q))
  );
  const { paginatedData, currentPage, itemsPerPage, setPage, setItemsPerPage } = usePagination(filtered, { itemsPerPage: 25, resetKey: `${band}|${q}` });

  return (
    <div className="space-y-6">
      <PageHeader title={t("expiry.title")} description={t("expiry.subtitle")} />
      {data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="list" aria-label={t("expiry.summary")}>
          {bands.map((b) => (
            <div key={b} role="listitem">
              <button type="button" aria-pressed={band === b} onClick={() => setBand(band === b ? null : b)} className="card w-full p-4 text-left" style={band === b ? { borderColor: "var(--accent)" } : undefined}>
              <p className="flex items-center gap-2 text-xs text-[var(--text-secondary)]"><span className="h-2 w-2 rounded-full" style={{ background: BAND_STYLE[b].fg }} aria-hidden="true" />{t(`expiry.band_${b}`)}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text-primary)]">{data.counts[b]}</p>
              </button>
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
          <div className="space-y-3">
          {data.truncated && <p className="text-xs text-[var(--status-warning-text)]">{t("expiry.truncated")}</p>}
          <SearchBar value={query} onSearch={setQuery} placeholder={t("expiry.search")} />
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
                {paginatedData.items.map((r) => (
                  <tr key={r.key} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td className="p-3 text-[var(--text-primary)]">
                      <Link to={`/items/${r.itemId}`} className="hover:underline">{r.itemName}</Link>
                    </td>
                    <td className="p-3 font-mono text-xs text-[var(--text-secondary)]">{r.lotNumber}</td>
                    <td className="p-3 text-[var(--text-secondary)]">{r.warehouseName ?? "-"}</td>
                    <td className="p-3 text-right tabular-nums">{r.quantity.toLocaleString()}</td>
                    <td className="p-3">
                      <span className="rounded px-2 py-0.5 text-xs" style={{ background: BAND_STYLE[r.band].bg, color: BAND_STYLE[r.band].fg }}>
                        {formatDay(r.expiresAt)} · {r.band === "expired" ? t("expiry.expiredAgo", { count: -r.daysLeft }) : r.daysLeft === 0 ? t("expiry.lastDay") : t("expiry.daysLeft", { count: r.daysLeft })}
                      </span>
                    </td>
                    <td className="p-3 text-xs">
                      {r.status !== "ACTIVE" ? (
                        <span className="rounded-full bg-[var(--status-warning-bg)] px-2 py-0.5 font-medium text-[var(--status-warning-text)]">{t(`lots.status_${r.status}`)}</span>
                      ) : r.band === "expired" ? (
                        <Link to={r.warehouseName ? "/allocations" : "/lots"} className="rounded-full bg-[var(--status-danger-bg)] px-2 py-0.5 font-medium text-[var(--status-danger-text)] underline">{t("expiry.removeFromStock")}</Link>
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
            {filtered.length === 0 && <p className="p-4 text-sm text-[var(--text-muted)]">{t("expiry.noMatch")}</p>}
          </div>
          {paginatedData.totalPages > 1 && (
            <Pagination
              currentPage={currentPage}
              totalPages={paginatedData.totalPages}
              totalItems={paginatedData.totalItems}
              itemsPerPage={itemsPerPage}
              hasNext={paginatedData.hasNext}
              hasPrev={paginatedData.hasPrev}
              onPageChange={setPage}
              onItemsPerPageChange={setItemsPerPage}
              showItemsPerPage={true}
            />
          )}
          </div>
        )
      )}
    </div>
  );
}
