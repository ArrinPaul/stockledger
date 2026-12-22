import { SkeletonDetail } from "../components/Skeleton";
import { useTranslation } from "react-i18next";
import { useParams, useNavigate, Link } from "react-router-dom";
import { BookOpen, Calendar, Package, FlaskConical, GitMerge } from "lucide-react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { useData } from "../contexts/DataContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { getDomainConfig, getResourceTypeLabel, getStatusMeta } from "../config/domain";
import ItemActivity from "./items/ItemActivity";
import { PageHeader, StatusPill, type PillTone } from "../components/ui";

const STATUS_TONE: Record<string, PillTone> = {
    PLANTED: "accent",
    GROWING: "info",
    HARVESTED: "warning",
    STORED: "success",
};

export default function ItemDetailPage() {
  const { t } = useTranslation();
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { items, getResourcesForItem, getAllocationsForItem, isLoading } = useData();
    const { selectedOrganization } = useOrganization();
    const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);

    const item = items.find((c) => c._id === id);
    const variants = useQuery(
        api.items.listItemVariants,
        item && !item.parentItemId ? { parentItemId: item._id as Id<"items"> } : "skip"
    );
    if (!item && isLoading) {
        return (
            <SkeletonDetail />
        );
    }
    if (!item) {
        return (
            <div className="text-center py-20">
                <BookOpen size={40} className="mx-auto mb-3" style={{ color: "var(--text-muted)" }} />
                <p className="font-medium" style={{ color: "var(--text-muted)" }}>{domain.terms.item} not found</p>
                <button onClick={() => navigate("/items")} className="text-sm hover:underline mt-2" style={{ color: "var(--brand-600)" }}>
                    {t("allocationDetail.backTo")} {domain.terms.items}
                </button>
            </div>
        );
    }

    const linkedResources = getResourcesForItem(item._id);
    const itemAllocations = getAllocationsForItem(item._id);
    const totalAllocated = itemAllocations.reduce((sum, a) => sum + (a.allocatedQuantity ?? 0), 0);
    const unallocated = item.quantity - totalAllocated;

    const statusMeta = getStatusMeta(item.status, selectedOrganization?.industry);

    return (
        <div className="space-y-5">
            <PageHeader
                title={item.name}
                description={`${domain.terms.item} details, linked ${domain.terms.resources.toLowerCase()}, and allocation history.`}
                backTo={{ label: t("common.backTo", { what: domain.terms.items.toLowerCase() }), to: "/items" }}
                actions={
                    <>
                        <StatusPill tone={STATUS_TONE[item.status] ?? "neutral"} dot>{statusMeta.label}</StatusPill>
                        <Link to="/allocations" state={{ newAllocationFor: item._id }} className="btn btn-primary">{t("itemDetail.allocate")}</Link>
                    </>
                }
            />

            {/* Overview cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="card p-4">
                    <p className="text-[11px] font-semibold mb-1 flex items-center gap-1" style={{ color: "var(--text-muted)" }}><Package size={12} /> {t("allocationDetail.totalQuantity")}</p>
                    <p className="font-display text-2xl font-bold tabular-nums" style={{ color: "var(--text-primary)" }}>{(item.quantity ?? 0).toLocaleString()} units</p>
                    <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>{linkedResources.length} linked input{linkedResources.length === 1 ? "" : "s"}</p>
                </div>
                <div className="card p-4">
                    <p className="text-[11px] font-semibold mb-1 flex items-center gap-1" style={{ color: "var(--text-muted)" }}><GitMerge size={12} /> {t("itemDetail.totalAllocated")}</p>
                    <p className="font-display text-2xl font-bold tabular-nums" style={{ color: "var(--text-primary)" }}>{totalAllocated.toLocaleString()} units</p>
                    <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>{unallocated.toLocaleString()} units unallocated</p>
                </div>
                <div className="card p-4">
                    <p className="text-[11px] font-semibold mb-1 flex items-center gap-1" style={{ color: "var(--text-muted)" }}><Calendar size={12} /> {t("itemDetail.batchCreated")}</p>
                    <p className="font-display text-2xl font-bold tabular-nums" style={{ color: "var(--text-primary)" }}>{new Date(item.createdAt).toLocaleDateString()}</p>
                    <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>{itemAllocations.length} allocation record{itemAllocations.length === 1 ? "" : "s"}</p>
                </div>
            </div>

            {/* Linked Resources */}
            <div className="card p-5">
                <h2 className="font-semibold flex items-center gap-2 mb-4" style={{ color: "var(--text-primary)" }}>
                    <FlaskConical size={16} className="text-[var(--status-success-text)]" /> {t("itemDetail.linkedResources")}
                </h2>
                {linkedResources.length === 0 ? (
                    <p className="text-sm text-center py-6" style={{ color: "var(--text-muted)" }}>{t("itemDetail.noResourcesLinkedToThis")}</p>
                ) : (
                    <table className="w-full text-sm">
                        <thead>
                            <tr style={{ borderBottom: "1px solid var(--border)" }}>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("allocationDetail.resource")}</th>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("customFieldsPage.type")}</th>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("itemDetail.requiredUnit")}</th>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("itemDetail.availableStock")}</th>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("itemDetail.stockCoverage")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {linkedResources.map((lr) => {
                                const stock = lr.resource?.stockQuantity ?? 0;
                                const needed = Math.round(lr.requiredQuantity * Math.max(unallocated, 0));
                                const unit = lr.resource?.unit ?? "u";
                                // Can the remaining unallocated item be allocated with current stock?
                                const ok = stock >= needed;
                                return (
                                    <tr key={lr._id} style={{ borderBottom: "1px solid var(--border)" }}>
                                        <td className="py-2 font-medium" style={{ color: "var(--text-primary)" }}>{lr.resource?.name ?? lr.resourceId}</td>
                                        <td className="py-2">
                                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${lr.resource?.type === "FERTILIZER" ? "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  " : "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  "}`}>
                                                {lr.resource?.type ? getResourceTypeLabel(lr.resource.type, selectedOrganization?.industry) : t("common.unknown", { defaultValue: "Unknown" })}
                                            </span>
                                        </td>
                                        <td className="py-2.5 font-mono tabular-nums" style={{ color: "var(--text-muted)" }}>{lr.requiredQuantity} {unit}/unit</td>
                                        <td className="py-2.5 font-mono tabular-nums" style={{ color: "var(--text-muted)" }}>{stock.toLocaleString()} {unit}</td>
                                        <td className="py-2.5">
                                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${ok ? "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  " : "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]  "}`}>
                                                {ok ? "Sufficient" : `Insufficient (${needed.toLocaleString()} ${unit} needed)`}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                )}
            </div>

            {/* Custom Fields */}
            {item.customFields && Object.keys(item.customFields).length > 0 && (
                <div className="card p-5">
                    <h2 className="font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                        {t("itemDetail.customAttributes")}
                    </h2>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                        {Object.entries(item.customFields).map(([k, v]) => (
                            <div key={k} className="rounded-lg p-3" style={{ background: "var(--surface-hover)" }}>
                                <p className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>{k}</p>
                                <p className="font-medium mt-0.5" style={{ color: "var(--text-primary)" }}>{String(v)}</p>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {item.variantAttributes && Object.keys(item.variantAttributes).length > 0 && (
                <div className="card p-5">
                    <h2 className="text-[14px] font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                        {t("itemDetail.variantAttributes")}
                    </h2>
                    <div className="flex flex-wrap gap-2">
                        {Object.entries(item.variantAttributes).map(([key, val]) => (
                            <span
                                key={key}
                                className="inline-flex items-center gap-1.5 text-[12px] px-2.5 py-1 rounded-md border"
                                style={{ borderColor: "var(--border-light)", color: "var(--text-secondary)" }}
                            >
                                <span className="capitalize font-medium" style={{ color: "var(--text-muted)" }}>{key}:</span>
                                <span style={{ color: "var(--text-primary)" }}>{val}</span>
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {variants && variants.length > 0 && (
                <div className="card p-5">
                    <h2 className="text-[14px] font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                        {t("itemDetail.variants")} ({variants.length})
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {variants.map((v) => (
                            <Link
                                key={v._id}
                                to={`/items/${v._id}`}
                                className="p-3 rounded-lg border transition-colors hover:bg-[var(--bg-hover)]"
                                style={{ borderColor: "var(--border-light)" }}
                            >
                                <p className="text-[13.5px] font-semibold" style={{ color: "var(--text-primary)" }}>{v.name}</p>
                                <p className="text-[12px] tabular-nums mt-0.5" style={{ color: "var(--text-secondary)" }}>
                                    {v.quantity.toLocaleString()} {item.unit || "units"} · {v.status}
                                </p>
                                {v.variantAttributes && Object.keys(v.variantAttributes).length > 0 && (
                                    <p className="text-[11px] mt-1" style={{ color: "var(--text-muted)" }}>
                                        {Object.entries(v.variantAttributes).map(([k, val]) => `${k}: ${val}`).join(" · ")}
                                    </p>
                                )}
                            </Link>
                        ))}
                    </div>
                </div>
            )}

            {/* Allocation History */}
            <div className="card p-5">
                <h2 className="font-semibold flex items-center gap-2 mb-4" style={{ color: "var(--text-primary)" }}>
                    <GitMerge size={16} style={{ color: "var(--accent)" }} aria-hidden="true" /> {t("itemDetail.allocationHistory")}
                </h2>
                {itemAllocations.length === 0 ? (
                    <p className="text-sm text-center py-6" style={{ color: "var(--text-muted)" }}>{t("itemDetail.noAllocationsForThisItem")}</p>
                ) : (
                    <table className="w-full text-sm">
                        <thead>
                            <tr style={{ borderBottom: "1px solid var(--border)" }}>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("itemDetail.date")}</th>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("allocationDetail.warehouse")}</th>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("itemDetail.quantity")}</th>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("allocationDetail.allocatedBy")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {[...itemAllocations].sort((a, b) => b.createdAt - a.createdAt).map((a) => (
                                <tr key={a._id} style={{ borderBottom: "1px solid var(--border)" }}>
                                    <td className="py-2" style={{ color: "var(--text-muted)" }}>{new Date(a.createdAt).toLocaleDateString()}</td>
                                    <td className="py-2" style={{ color: "var(--text-secondary)" }}>
                                        <Link to={`/allocations/${a._id}`} className="text-[var(--status-success-text)] hover:underline">{a.warehouseName ?? "Unknown warehouse"}</Link>
                                    </td>
                                    <td className="py-2 font-semibold" style={{ color: "var(--text-primary)" }}>{(a.allocatedQuantity ?? 0).toLocaleString()} units</td>
                                    <td className="py-2" style={{ color: "var(--text-muted)" }}>{a.createdByName}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            {id && <ItemActivity itemId={id} />}
        </div>
    );
}
