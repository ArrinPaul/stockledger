import i18n from "../i18n";
import { formatDate, formatDay } from "../utils/formatDate";
import { useTranslation } from "react-i18next";
import { useState, useMemo, useId } from "react";
import { Link } from "react-router-dom";
import { Layers, Plus, Search, ShieldAlert, AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { useData } from "../contexts/DataContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { usePermissions } from "../hooks/usePermissions";
import { useToast } from "../components/Toast";
import { getFriendlyErrorMessage } from "../utils/errors";
import Modal from "../components/Modal";
import SearchBar from "../components/SearchBar";
import Pagination from "../components/Pagination";
import { usePagination } from "../hooks/usePagination";
import EmptyState from "../components/EmptyState";
import { SkeletonTable } from "../components/Skeleton";
import { PageHeader, Button, KPI } from "../components/ui";
import { CustomFieldsInput } from "../components/CustomFieldsInput";
import { formatCustomFieldValue, useCustomFieldsForEntity } from "../hooks/useCustomFields";
import type { CustomFieldValue } from "../types";
import { getDomainConfig } from "../config/domain";

type LotStatus = "ACTIVE" | "QA_HOLD" | "RECALLED" | "EXPIRED";

const LOT_STATUS_META: Record<LotStatus, { label: string; badgeClass: string }> = {
  ACTIVE: { get label() { return i18n.t("lots.active"); }, badgeClass: "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  border-[var(--status-success-border)]" },
  QA_HOLD: { get label() { return i18n.t("lots.qaHold"); }, badgeClass: "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  border-[var(--status-warning-border)]" },
  RECALLED: { get label() { return i18n.t("lots.recalled"); }, badgeClass: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30" },
  EXPIRED: { get label() { return i18n.t("lots.expired"); }, badgeClass: "bg-[var(--surface-hover)] text-[var(--text-secondary)]  border-[var(--border)]" },
};

export default function LotsPage() {
  const { t } = useTranslation();
  const { items, warehouses, isLoading } = useData();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const { canManage } = usePermissions();
  const { addToast } = useToast();
  const uid = useId();

  const lots = useQuery(
    api.lots.listLots,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );
  const bins = useQuery(
    api.storageBins.listBins,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );
  const createLot = useMutation(api.lots.createLot);
  const updateLotStatus = useMutation(api.lots.updateLotStatus);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<LotStatus | "ALL">("ALL");
  const [createOpen, setCreateOpen] = useState(false);

  // Recall Lookup state
  const [lookupMode, setLookupMode] = useState<"lot" | "serial">("lot");
  const [lookupInput, setLookupInput] = useState("");
  const [submittedLookup, setSubmittedLookup] = useState<{ mode: "lot" | "serial"; query: string } | null>(null);

  const recallResults = useQuery(
    api.lots.recallLookup,
    currentOrgId && submittedLookup
      ? {
          organizationId: currentOrgId,
          lotNumber: submittedLookup.mode === "lot" ? submittedLookup.query : undefined,
          serialNumber: submittedLookup.mode === "serial" ? submittedLookup.query : undefined,
        }
      : "skip"
  );

  // Create form state
  const [itemId, setItemId] = useState("");
  const [lotNumber, setLotNumber] = useState("");
  const [quantity, setQuantity] = useState("");
  const [lotStatus, setLotStatus] = useState<LotStatus>("ACTIVE");
  const [expiresAtDate, setExpiresAtDate] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [binId, setBinId] = useState("");
  const [serialsText, setSerialsText] = useState("");
  const [notes, setNotes] = useState("");
  const [lotCustomFields, setLotCustomFields] = useState<Record<string, CustomFieldValue>>({});
  const [creating, setCreating] = useState(false);

  const customFieldDefs = useCustomFieldsForEntity("lot");
  const listCustomFields = useMemo(() => customFieldDefs.filter((f) => f.showInList), [customFieldDefs]);

  const filteredLots = useMemo(() => {
    const list = lots ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((lot) => {
      if (statusFilter !== "ALL" && lot.status !== statusFilter) return false;
      if (!q) return true;
      const itemName = items.find((c) => c._id === lot.itemId)?.name.toLowerCase() ?? "";
      const serialMatch = lot.serialNumbers?.some((s) => s.toLowerCase().includes(q));
      return (
        lot.lotNumber.toLowerCase().includes(q) ||
        itemName.includes(q) ||
        Boolean(serialMatch)
      );
    });
  }, [lots, items, searchQuery, statusFilter]);

  const { paginatedData, currentPage, itemsPerPage, setPage, setItemsPerPage } = usePagination(filteredLots, { itemsPerPage: 25, resetKey: `${searchQuery}|${statusFilter}` });

  const counts = useMemo(() => {
    const list = lots ?? [];
    return {
      total: list.length,
      active: list.filter((l) => l.status === "ACTIVE").length,
      qaHold: list.filter((l) => l.status === "QA_HOLD").length,
      recalledOrExpired: list.filter((l) => l.status === "RECALLED" || l.status === "EXPIRED").length,
    };
  }, [lots]);

  const warehouseBins = useMemo(() => {
    if (!bins) return [];
    if (!warehouseId) return bins;
    return bins.filter((b) => b.warehouseId === warehouseId);
  }, [bins, warehouseId]);

  async function handleCreateLot(e: React.FormEvent) {
    e.preventDefault();
    if (!currentOrgId || !itemId) return;
    if (!lotNumber.trim()) {
      addToast(t("lots.numberNeeded"), "error");
      return;
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty < 0) {
      addToast(t("lots.quantityMustBe0Or"), "error");
      return;
    }
    const serialNumbers = serialsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    setCreating(true);
    try {
      await createLot({
        organizationId: currentOrgId,
        itemId: itemId as Id<"items">,
        lotNumber: lotNumber.trim(),
        quantity: qty,
        status: lotStatus,
        expiresAt: expiresAtDate ? new Date(`${expiresAtDate}T00:00:00Z`).getTime() : undefined,
        warehouseId: warehouseId ? (warehouseId as Id<"warehouses">) : undefined,
        binId: binId ? (binId as Id<"storageBins">) : undefined,
        serialNumbers: serialNumbers.length > 0 ? serialNumbers : undefined,
        notes: notes.trim() || undefined,
        customFields: Object.keys(lotCustomFields).length > 0 ? lotCustomFields : undefined,
      });
      addToast(t("lots.created", { number: lotNumber.trim() }), "success");
      setCreateOpen(false);
      setItemId("");
      setLotNumber("");
      setQuantity("");
      setLotStatus("ACTIVE");
      setExpiresAtDate("");
      setWarehouseId("");
      setLotCustomFields({});
      setBinId("");
      setSerialsText("");
      setNotes("");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setCreating(false);
    }
  }

  async function handleStatusChange(id: Id<"lots">, status: LotStatus) {
    try {
      await updateLotStatus({ id, status });
      addToast(t("lots.statusUpdated", { status: LOT_STATUS_META[status].label }), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  function handleRecallSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = lookupInput.trim();
    if (!q) {
      setSubmittedLookup(null);
      return;
    }
    setSubmittedLookup({ mode: lookupMode, query: q });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("nav.lots")}
        description={`Track ${domain.terms.item.toLowerCase()} batches, serial numbers, QA holds, and recall traceability`}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus size={15} /> {t("lots.newLot")}
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPI label={t("lots.totalLots")} value={counts.total} icon={<Layers size={18} />} />
        <KPI label={t("lots.active")} value={counts.active} icon={<CheckCircle2 size={18} />} />
        <KPI label={t("lots.qaHold")} value={counts.qaHold} icon={<Clock size={18} />} />
        <KPI label={t("lots.recalledExpired")} value={counts.recalledOrExpired} icon={<AlertTriangle size={18} />} />
      </div>

      {/* Recall & Traceability Lookup */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert size={16} style={{ color: "var(--accent)" }} aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t("lots.recallSerialTraceabilityLookup")}
            </h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            {t("lots.traceAffected")} {domain.terms.warehouses.toLowerCase()}, bins, and {domain.terms.allocations.toLowerCase()}
          </span>
        </div>

        <form onSubmit={handleRecallSearch} className="flex flex-wrap items-center gap-2">
          <select
            value={lookupMode}
            onChange={(e) => setLookupMode(e.target.value as "lot" | "serial")}
            className="input w-40 text-xs"
            aria-label={t("lots.lookupMode")}
          >
            <option value="lot">{t("lots.lotNumber")}</option>
            <option value="serial">{t("lots.serialNumber")}</option>
          </select>
          <input
            type="text"
            value={lookupInput}
            onChange={(e) => setLookupInput(e.target.value)}
            placeholder={lookupMode === "lot" ? "Exact lot number (e.g. LOT-2026-01)" : "Exact serial number (e.g. SN-0042)"}
            className="input flex-1 min-w-[220px] text-xs"
            aria-label={t("lots.recallLookupQuery")}
          />
          <Button type="submit" variant="secondary">
            <Search size={14} /> {t("lots.trace")}
          </Button>
          {submittedLookup && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setLookupInput("");
                setSubmittedLookup(null);
              }}
            >
              {t("lots.clear")}
            </Button>
          )}
        </form>

        {submittedLookup && recallResults !== undefined && (
          <div className="space-y-3 pt-2 border-t border-[var(--border)]">
            {recallResults.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {t("lots.noLotsMatched")} {submittedLookup.mode === "lot" ? "lot" : "serial"} "{submittedLookup.query}". {t("lots.wholeNumber")}
              </p>
            ) : (
              recallResults.map(({ lot, itemName, locations, hiddenLocations, inTransit, shipped, recordedAt }) => (
                <div
                  key={lot._id}
                  className="p-3.5 rounded-lg border space-y-2"
                  style={{ borderColor: "var(--border)" }}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">{lot.lotNumber}</span>
                      <span className="text-xs text-[var(--text-secondary)]">· {itemName}</span>
                      <span className={`text-[11px] font-medium px-2 py-0.5 rounded border ${LOT_STATUS_META[lot.status].badgeClass}`}>
                        {LOT_STATUS_META[lot.status].label}
                      </span>
                    </div>
                    <span className="text-xs tabular-nums text-[var(--text-muted)]">
                      {t("lots.qty")} {lot.quantity.toLocaleString()}
                    </span>
                  </div>
                  {lot.serialNumbers && lot.serialNumbers.length > 0 && (
                    <p className="text-[11px] font-mono text-[var(--text-muted)]">
                      {t("lots.serials2")} {lot.serialNumbers.join(", ")}
                    </p>
                  )}
                  {hiddenLocations > 0 && (
                    <p className="text-xs font-medium text-[var(--status-warning-text)]">{t("lots.hiddenLocations", { count: hiddenLocations })}</p>
                  )}
                  {locations.length + inTransit.length + shipped.length === 0 && recordedAt && (
                    <p className="text-xs text-[var(--text-secondary)]">{t("lots.recordedAt", { place: recordedAt })}</p>
                  )}
                  {inTransit.map((x) => (
                    <p key={x.transferId} className="text-xs font-medium text-[var(--status-warning-text)]">
                      {t("lots.inTransit", { count: x.quantity, from: x.from, to: x.to })}
                    </p>
                  ))}
                  {shipped.map((x) => (
                    <p key={x.id} className="text-xs font-medium text-[var(--status-danger-text)]">
                      {t("lots.shippedTo", { count: x.quantity, customer: x.customerName, order: x.orderNumber, date: formatDate(x.shippedAt) })}
                    </p>
                  ))}
                  {locations.length === 0 ? (
                    hiddenLocations + inTransit.length + shipped.length > 0 || recordedAt ? null : (
                      <p className="text-xs text-[var(--text-muted)]">{t("lots.noActiveAllocationsLinkedTo")}</p>
                    )
                  ) : (
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold text-[var(--text-muted)]">
                        {t("lots.tracedLocations")} ({locations.length})
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {locations.map((loc) => (
                          <Link
                            key={loc.allocationId}
                            to={`/allocations/${loc.allocationId}`}
                            className="text-xs px-2.5 py-1 rounded border hover:bg-[var(--bg-hover)]"
                            style={{ borderColor: "var(--border)" }}
                          >
                            {loc.warehouseName}
                            {loc.binCode ? ` (${loc.binCode})` : ""} · {loc.quantity}
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchBar
          value={searchQuery}
          onSearch={setSearchQuery}
          placeholder={`Search lots, ${domain.terms.items.toLowerCase()}, or serials...`}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {(["ALL", "ACTIVE", "QA_HOLD", "RECALLED", "EXPIRED"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
 statusFilter === st
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              {st === "ALL" ? "All" : LOT_STATUS_META[st].label}
            </button>
          ))}
        </div>
      </div>

      {/* Lots Table */}
      {isLoading || lots === undefined ? (
        <SkeletonTable rows={5} cols={6} />
      ) : filteredLots.length === 0 ? (
        <EmptyState
          icon={<Layers size={36} />}
          title={t("lots.noLotsFound")}
          description={searchQuery || statusFilter !== "ALL" ? t("listCommon.clearFilters") : t("listCommon.emptyLots")}
          action={
            !searchQuery && statusFilter === "ALL" ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus size={14} /> {t("lots.newLot")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] text-[11px] text-[var(--text-muted)]">
                <th className="py-3 px-4">{t("lots.lot")}</th>
                <th className="py-3 px-4">{domain.terms.item}</th>
                <th className="py-3 px-4">{t("salesOrders.qty")}</th>
                <th className="py-3 px-4">{t("lots.serials")}</th>
                <th className="py-3 px-4">{t("allocationDetail.location")}</th>
                <th className="py-3 px-4">{t("lots.expiry")}</th>
                <th className="py-3 px-4">{t("allocationDetail.status")}</th>
                {listCustomFields.map((f) => (
                  <th key={f._id} className="py-3 px-4">{f.name}</th>
                ))}
                {canManage && <th className="py-3 px-4 text-right">{t("lots.qaRecall")}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-sm">
              {paginatedData.items.map((lot) => {
                const item = items.find((c) => c._id === lot.itemId);
                const wh = lot.warehouseId ? warehouses.find((w) => w._id === lot.warehouseId) : undefined;
                const bin = lot.binId ? bins?.find((b) => b._id === lot.binId) : undefined;
                const meta = LOT_STATUS_META[lot.status];
                return (
                  <tr key={lot._id} className="hover:bg-[var(--bg-hover)]/50">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-[var(--text-primary)]">
                      {lot.lotNumber}
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--text-primary)]">
                      {item ? (
                        <Link to={`/items/${item._id}`} className="hover:underline" style={{ color: "var(--accent)" }}>
                          {item.name}
                        </Link>
                      ) : (
                        "Unknown"
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs tabular-nums text-[var(--text-secondary)]">
                      {lot.quantity.toLocaleString()} {item?.unit || ""}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-[var(--text-muted)]">
                      {lot.serialNumbers && lot.serialNumbers.length > 0
                        ? lot.serialNumbers.length <= 2
                          ? lot.serialNumbers.join(", ")
                          : `${lot.serialNumbers.slice(0, 2).join(", ")} +${lot.serialNumbers.length - 2}`
                        : "—"}
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                      {wh ? `${wh.name}${bin ? ` (${bin.code})` : ""}` : "—"}
                    </td>
                    <td className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                      {lot.expiresAt ? formatDay(lot.expiresAt) : "—"}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded border ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                    </td>
                    {listCustomFields.map((f) => (
                      <td key={f._id} className="py-3 px-4 text-xs text-[var(--text-secondary)]">
                        {formatCustomFieldValue(
                          (lot as { customFields?: Record<string, CustomFieldValue> }).customFields?.[f.key]
                        )}
                      </td>
                    ))}
                    {canManage && (
                      <td className="py-3 px-4 text-right">
                        <select
                          aria-label={t("listCommon.statusFor", { name: lot.lotNumber })}
                          value={lot.status}
                          onChange={(e) => handleStatusChange(lot._id, e.target.value as LotStatus)}
                          className="input text-xs py-1 px-2 w-32 inline-block"
                        >
                          <option value="ACTIVE">{t("lots.active")}</option>
                          <option value="QA_HOLD">{t("lots.qaHold")}</option>
                          <option value="RECALLED">{t("lots.recalled")}</option>
                          <option value="EXPIRED">{t("lots.expired")}</option>
                        </select>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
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

      {/* Create Lot Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t("lots.createLot")}>
        <form onSubmit={handleCreateLot} className="space-y-4">
          <div>
            <label htmlFor={`${uid}-item`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
              {domain.terms.item} *
            </label>
            <select
              id={`${uid}-item`}
              required
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
              className="input"
            >
              <option value="">{t("team.select")} {domain.terms.item.toLowerCase()}...</option>
              {items.map((c) => (
                <option key={c._id} value={c._id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-lot`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("lots.lotNumber2")}
              </label>
              <input
                id={`${uid}-lot`}
                required
                value={lotNumber}
                onChange={(e) => setLotNumber(e.target.value)}
                className="input font-mono"
                placeholder={t("lots.lot2026001")}
              />
            </div>
            <div>
              <label htmlFor={`${uid}-qty`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("allocations.quantity")}
              </label>
              <input
                id={`${uid}-qty`}
                required
                type="number"
                min={0}
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="input"
                placeholder="100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-status`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("lots.initialStatus")}
              </label>
              <select
                id={`${uid}-status`}
                value={lotStatus}
                onChange={(e) => setLotStatus(e.target.value as LotStatus)}
                className="input"
              >
                <option value="ACTIVE">{t("lots.active")}</option>
                <option value="QA_HOLD">{t("lots.qaHold")}</option>
                <option value="RECALLED">{t("lots.recalled")}</option>
                <option value="EXPIRED">{t("lots.expired")}</option>
              </select>
            </div>
            <div>
              <label htmlFor={`${uid}-exp`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("lots.expiryDate")}
              </label>
              <input
                id={`${uid}-exp`}
                type="date"
                value={expiresAtDate}
                onChange={(e) => setExpiresAtDate(e.target.value)}
                className="input"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${uid}-wh`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {domain.terms.warehouse}
              </label>
              <select
                id={`${uid}-wh`}
                value={warehouseId}
                onChange={(e) => {
                  setWarehouseId(e.target.value);
                  setBinId("");
                }}
                className="input"
              >
                <option value="">{t("workOrders.unassigned")}</option>
                {warehouses.map((w) => (
                  <option key={w._id} value={w._id}>{w.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${uid}-bin`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
                {t("lots.storageBin")}
              </label>
              <select
                id={`${uid}-bin`}
                value={binId}
                onChange={(e) => setBinId(e.target.value)}
                className="input"
                disabled={warehouseBins.length === 0}
              >
                <option value="">{t("lots.none")}</option>
                {warehouseBins.map((b) => (
                  <option key={b._id} value={b._id}>{b.code}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor={`${uid}-serials`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
              {t("lots.serialNumbersCommaOrNewline")}
            </label>
            <textarea
              id={`${uid}-serials`}
              rows={2}
              value={serialsText}
              onChange={(e) => setSerialsText(e.target.value)}
              className="input font-mono text-xs"
              placeholder={t("lots.sn001Sn002Sn")}
            />
          </div>

          <div>
            <label htmlFor={`${uid}-notes`} className="block text-[13px] font-medium mb-1.5 text-[var(--text-secondary)]">
              {t("cycleCounts.notes")}
            </label>
            <input
              id={`${uid}-notes`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="input"
              placeholder={t("lots.optionalQaOrBatchNotes")}
            />
          </div>

          <CustomFieldsInput
            defs={customFieldDefs}
            values={lotCustomFields}
            onChange={setLotCustomFields}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" loading={creating}>
              {t("lots.createLot")}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
