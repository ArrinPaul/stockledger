import { SkeletonDetail } from "../components/Skeleton";
import { formatDate } from "../utils/formatDate";
import { useTranslation } from "react-i18next";
import { useParams, useNavigate } from "react-router-dom";
import { GitMerge, Calendar, Warehouse, BookOpen, User } from "lucide-react";
import { useData } from "../contexts/DataContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { getDomainConfig } from "../config/domain";
import { PageHeader } from "../components/ui";

export default function AllocationDetailPage() {
  const { t } = useTranslation();
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { allocations, warehouses, items, itemResources, resources, isLoading } = useData();
    const { selectedOrganization } = useOrganization();
    const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);

    const allocation = allocations.find((a) => a._id === id);
    if (!allocation && isLoading) {
        return (
            <SkeletonDetail />
        );
    }
    if (!allocation) {
        return (
            <div className="text-center py-20">
                <GitMerge size={40} className="mx-auto mb-3" style={{ color: "var(--text-muted)" }} />
                <p className="font-medium" style={{ color: "var(--text-muted)" }}>{domain.terms.allocation} not found</p>
                <button onClick={() => navigate("/allocations")} className="text-sm hover:underline mt-2" style={{ color: "var(--brand-600)" }}>
                    {t("allocationDetail.backTo")} {domain.terms.allocations}
                </button>
            </div>
        );
    }

    const warehouse = warehouses.find((w) => w._id === allocation.warehouseId);
    const item = items.find((c) => c._id === allocation.itemId);
    const linkedResources = itemResources
        .filter((cr) => cr.itemId === allocation.itemId)
        .map((cr) => {
            const res = resources.find((r) => r._id === cr.resourceId);
            return { ...cr, resource: res, consumed: cr.requiredQuantity * allocation.allocatedQuantity };
        });

    const whUtil = warehouse && warehouse.totalCapacity > 0
        ? Math.round((warehouse.usedCapacity / warehouse.totalCapacity) * 100)
        : 0;

    return (
        <div className="space-y-5 animate-fade-in">
            <PageHeader
                title={`${domain.terms.allocation} Detail`}
                description={`${allocation.itemName ?? `Unknown ${domain.terms.item.toLowerCase()}`} → ${allocation.warehouseName ?? `Unknown ${domain.terms.warehouse.toLowerCase()}`}`}
                backTo={{ label: t("common.backTo", { what: domain.terms.allocations.toLowerCase() }), to: "/allocations" }}
            />

            {/* Detail cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Item info */}
                <div className="card p-5">
                    <h2 className="font-semibold font-display flex items-center gap-2 mb-4" style={{ color: "var(--text-primary)" }}>
                        <BookOpen size={16} style={{ color: "var(--brand-600)" }} /> {domain.terms.item}
                    </h2>
                    <dl className="grid grid-cols-[140px_1fr] gap-y-3 text-sm">
                        <dt style={{ color: "var(--text-muted)" }}>{t("allocationDetail.name")}</dt>
                        <dd className="font-medium" style={{ color: "var(--text-primary)" }}>{allocation.itemName ?? "Unknown item"}</dd>
                        {item && (
                            <>
                                <dt style={{ color: "var(--text-muted)" }}>{t("allocationDetail.status")}</dt>
                                <dd className="font-medium" style={{ color: "var(--text-primary)" }}>{item.status}</dd>
                                <dt style={{ color: "var(--text-muted)" }}>{t("allocationDetail.totalQuantity")}</dt>
                                <dd className="font-mono font-medium tabular-nums" style={{ color: "var(--text-primary)" }}>{(item.quantity ?? 0).toLocaleString()} units</dd>
                            </>
                        )}
                    </dl>
                </div>

                {/* Warehouse info */}
                <div className="card p-5">
                    <h2 className="font-semibold font-display flex items-center gap-2 mb-4" style={{ color: "var(--text-primary)" }}>
                        <Warehouse size={16} style={{ color: "var(--accent)" }} /> {t("allocationDetail.warehouse")}
                    </h2>
                    <dl className="grid grid-cols-[140px_1fr] gap-y-3 text-sm">
                        <dt style={{ color: "var(--text-muted)" }}>{t("allocationDetail.name")}</dt>
                        <dd className="font-medium" style={{ color: "var(--text-primary)" }}>{allocation.warehouseName ?? "Unknown warehouse"}</dd>
                        {warehouse && (
                            <>
                                <dt style={{ color: "var(--text-muted)" }}>{t("allocationDetail.location")}</dt>
                                <dd className="font-medium" style={{ color: "var(--text-primary)" }}>{warehouse.location}</dd>
                                <dt style={{ color: "var(--text-muted)" }}>{t("allocationDetail.currentUtilization")}</dt>
                                <dd className="font-mono font-medium tabular-nums" style={{ color: "var(--text-primary)" }}>{whUtil}%</dd>
                            </>
                        )}
                    </dl>
                </div>
            </div>

            {/* Allocation details */}
            <div className="card p-5">
                <h2 className="font-semibold font-display mb-4" style={{ color: "var(--text-primary)" }}>{t("allocationDetail.allocationSummary")}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                        <p className="text-xs mb-1" style={{ color: "var(--text-muted)" }}>{t("allocationDetail.allocatedQuantity")}</p>
                        <p className="font-display text-xl font-bold tabular-nums" style={{ color: "var(--text-primary)" }}>
                            {(allocation.allocatedQuantity ?? 0).toLocaleString()} <span className="text-sm font-normal text-[var(--text-muted)]">units</span>
                        </p>
                    </div>
                    <div>
                        <p className="text-xs mb-1 flex items-center gap-1" style={{ color: "var(--text-muted)" }}><Calendar size={12} /> {t("allocationDetail.recordedAt")}</p>
                        <p className="text-sm font-mono font-medium" style={{ color: "var(--text-secondary)" }}>
                            {formatDate(allocation.createdAt)} · {new Date(allocation.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </p>
                    </div>
                    <div>
                        <p className="text-xs mb-1 flex items-center gap-1" style={{ color: "var(--text-muted)" }}><User size={12} /> {t("allocationDetail.allocatedBy")}</p>
                        <p className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>{allocation.createdByName ?? "—"}</p>
                    </div>
                </div>
            </div>

            {/* Resources consumed */}
            {linkedResources.length > 0 && (
                <div className="card p-5">
                    <h2 className="font-semibold font-display mb-4" style={{ color: "var(--text-primary)" }}>{t("allocationDetail.resourcesConsumed")}</h2>
                    <table className="w-full text-sm">
                        <thead>
                            <tr style={{ borderBottom: "1px solid var(--border)" }}>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("allocationDetail.resource")}</th>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("allocationDetail.perUnit")}</th>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("heatmap.totalUsed")}</th>
                                <th scope="col" className="text-left py-2 font-medium" style={{ color: "var(--text-muted)" }}>{t("allocationDetail.remainingStock")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {linkedResources.map((lr) => (
                                <tr key={lr._id} style={{ borderBottom: "1px solid var(--border)" }}>
                                    <td className="py-2 font-medium" style={{ color: "var(--text-primary)" }}>{lr.resource?.name ?? lr.resourceId}</td>
                                    <td className="py-2 font-mono tabular-nums" style={{ color: "var(--text-muted)" }}>{lr.requiredQuantity} {lr.resource?.unit ?? "u"}</td>
                                    <td className="py-2 font-mono font-semibold tabular-nums" style={{ color: "var(--text-primary)" }}>{lr.consumed.toLocaleString()} {lr.resource?.unit ?? "u"}</td>
                                    <td className="py-2 font-mono tabular-nums" style={{ color: "var(--text-muted)" }}>{lr.resource?.stockQuantity !== undefined ? `${lr.resource.stockQuantity.toLocaleString()} ${lr.resource.unit ?? "u"}` : "—"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
