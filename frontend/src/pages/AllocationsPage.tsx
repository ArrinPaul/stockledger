import { useTranslation } from "react-i18next";
import { formatDate, formatDay } from "../utils/formatDate";
import { useState, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { Plus, Eye, Download, CheckSquare, ArrowLeftRight } from "lucide-react";
import { useData } from "../contexts/DataContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { useToast } from "../components/Toast";
import { usePagination } from "../hooks/usePagination";
import { getFriendlyErrorMessage } from "../utils/errors";
import { exportToExcel, exportToCsv } from "../utils/exportUtils";
import { getDomainConfig } from "../config/domain";
import Modal from "../components/Modal";
import { usePageShortcut } from "../hooks/useAccessibility";
import { useDeferredDelete } from "../hooks/useDeferredDelete";
import ConfirmDialog from "../components/ConfirmDialog";
import { SavedViewsBar } from "../components/SavedViewsBar";
import SearchBar from "../components/SearchBar";
import Pagination from "../components/Pagination";
import EmptyState from "../components/EmptyState";
import { SkeletonTable } from "../components/Skeleton";
import { PageHeader, Button, ActionMenu, ActionMenuItem, Tabs } from "../components/ui";
import type { Allocation } from "../types";
import { NewAllocationForm } from "./allocations/NewAllocationForm";
import { TransferForm } from "./allocations/TransferForm";

export default function AllocationsPage() {
  const { t } = useTranslation();
  const { allocations: allAllocations, deallocate, isLoading } = useData();
  const { hidden, deleteWithUndo } = useDeferredDelete();
  const allocations = useMemo(() => allAllocations.filter((a) => !hidden.has(a._id)), [allAllocations, hidden]);
  const { currentOrgId, selectedOrganization } = useOrganization();
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"newest" | "fefo">("newest");
  const [now] = useState(() => Date.now());
  const [tab, setTab] = useState<"allocations" | "transfers">("allocations");
  // Arriving from an item page's "Allocate" button opens the form with that item chosen
  const preselect = (useLocation().state as { newAllocationFor?: string } | null)?.newAllocationFor ?? "";
  const [createOpen, setCreateOpen] = useState(preselect !== "");
  usePageShortcut("n", () => setCreateOpen(true));
  const [transferOpen, setTransferOpen] = useState(() => Boolean(searchParams.get("transferFrom")));
  const [deallocateTarget, setDeallocateTarget] = useState<Allocation | null>(null);
  const [bulkSelectMode, setBulkSelectMode] = useState(false);
  const [selectedAllocations, setSelectedAllocations] = useState<Set<string>>(new Set());

  const transfers = useQuery(
    api.transfers.listTransfers,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );
  const allBins = useQuery(
    api.storageBins.listBins,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );
  const receiveTransferMutation = useMutation(api.transfers.receiveTransfer);
  const cancelTransferMutation = useMutation(api.transfers.cancelTransfer);

  async function handleReceiveTransfer(id: Id<"transfers">) {
    try {
      await receiveTransferMutation({ id });
      addToast(t("allocations.transferReceivedIntoDestinationWarehouse"), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  async function handleCancelTransfer(id: Id<"transfers">) {
    try {
      await cancelTransferMutation({ id });
      addToast(t("allocations.transferCancelledAndStockRestored"), "info");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  const [transferSearch, setTransferSearch] = useState("");
  const shownTransfers = useMemo(() => {
    const q = transferSearch.trim().toLowerCase();
    return (transfers ?? []).filter((tr) => !q || [tr.itemName, tr.fromWarehouseName, tr.toWarehouseName, tr.createdByName, tr.notes ?? ""].some((x) => x.toLowerCase().includes(q)));
  }, [transfers, transferSearch]);
  const transferPages = usePagination(shownTransfers, { resetKey: transferSearch });

  // Memoized filtered + sorted
  const sorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = allocations.filter((a) =>
      !q ||
      (a.itemName ?? "").toLowerCase().includes(q) ||
      (a.warehouseName ?? "").toLowerCase().includes(q) ||
      (a.batchNumber ?? "").toLowerCase().includes(q)
    );
    if (sortBy === "fefo") {
      return [...filtered].sort((a, b) => {
        if (a.expiresAt && b.expiresAt) return a.expiresAt - b.expiresAt;
        if (a.expiresAt) return -1;
        if (b.expiresAt) return 1;
        return b.createdAt - a.createdAt;
      });
    }
    return [...filtered].sort((a, b) => b.createdAt - a.createdAt);
  }, [allocations, search, sortBy]);

  // Pagination
  const {
    paginatedData,
    currentPage,
    itemsPerPage,
    setPage,
    setItemsPerPage,
  } = usePagination(sorted, { resetKey: `${sortBy}|${search}` });

  async function handleDeallocate() {
    if (!deallocateTarget) return;
    deleteWithUndo({ ids: [deallocateTarget._id], run: deallocate });
  }

  // Bulk operations
  function toggleSelection(id: string) {
    setSelectedAllocations(prev => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id); else s.add(id);
      return s;
    });
  }

  function toggleSelectAll() {
    if (selectedAllocations.size === paginatedData.items.length) {
      setSelectedAllocations(new Set());
    } else {
      setSelectedAllocations(new Set(paginatedData.items.map(a => a._id)));
    }
  }

  async function handleBulkDeallocate() {
    deleteWithUndo({ ids: [...selectedAllocations], run: deallocate });
    setSelectedAllocations(new Set());
    setBulkSelectMode(false);
  }

  function exportTable() {
    return {
      headers: [domain.terms.item, domain.terms.warehouse, t("allocations.bin"), t("allocations.batchLotOptional"), t("allocations.exp"), t("itemDetail.quantity"), t("allocationDetail.allocatedBy"), t("itemDetail.date")],
      rows: sorted.map((a) => [
        a.itemName ?? "",
        a.warehouseName ?? "",
        allBins?.find((b) => b._id === a.binId)?.code ?? "",
        a.batchNumber ?? "",
        a.expiresAt ? new Date(a.expiresAt).toISOString().slice(0, 10) : "",
        a.allocatedQuantity,
        a.createdByName ?? "",
        formatDate(a.createdAt),
      ]),
    };
  }

  function handleExport() {
    const { headers, rows } = exportTable();
    exportToCsv(headers, rows, `allocations_${new Date().toISOString().split("T")[0]}.csv`);
    addToast(t("allocations.allocationsExportedToCsv"), "success");
  }

  function handleExportExcel() {
    const { headers, rows } = exportTable();
    exportToExcel(headers, rows, `allocations_${new Date().toISOString().split("T")[0]}`);
    addToast(t("common.exportedExcel", { what: domain.terms.allocations }), "success");
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={domain.terms.allocations}
        description={`${t("listCommon.shownOf", { shown: sorted.length, total: allocations.length, name: domain.terms.allocations.toLowerCase() })}${bulkSelectMode && selectedAllocations.size > 0 ? ` — ${t("listCommon.selected", { count: selectedAllocations.size })}` : ""}`}
        actions={
          <>
            <ActionMenu label={t("common.more")}>
            <ActionMenuItem onClick={handleExport}>
              <Download size={14} aria-hidden="true" />
              {t("auditLog.exportCsv")}
            </ActionMenuItem>
            <ActionMenuItem onClick={handleExportExcel}>
              <Download size={14} aria-hidden="true" />
              {t("allocations.exportExcel")}
            </ActionMenuItem>
            <ActionMenuItem onClick={() => setTransferOpen(true)}>
              <ArrowLeftRight size={14} aria-hidden="true" />
              {t("allocations.transferStock")}
            </ActionMenuItem>
            </ActionMenu>
            <Button
              variant={bulkSelectMode ? "primary" : "secondary"}
              onClick={() => { setBulkSelectMode(!bulkSelectMode); setSelectedAllocations(new Set()); }}
            >
              <CheckSquare size={14} aria-hidden="true" />
              {bulkSelectMode ? t("listCommon.cancelSelection") : t("listCommon.bulkSelect")}
            </Button>
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus size={14} aria-hidden="true" />
              {t("allocations.new")} {domain.terms.allocation}
            </Button>
          </>
        }
      />

      <Tabs
        ariaLabel={t("allocations.transferOrders")}
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        items={[
          { id: "allocations", label: domain.terms.allocations, badge: allocations.length },
          { id: "transfers", label: t("allocations.transferOrders"), badge: transfers?.length ?? 0 },
        ]}
      />

      {tab === "transfers" ? (
        <div className="space-y-4">
        <SearchBar placeholder={t("allocations.searchTransfers")} onSearch={setTransferSearch} value={transferSearch} />
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "var(--surface-subtle)", borderBottom: "1px solid var(--border)" }}>
                <th className="text-left px-5 py-3 text-xs font-semibold text-[var(--text-muted)]">{t("customFieldsPage.item")}</th>
                <th className="text-left px-5 py-3 text-xs font-semibold text-[var(--text-muted)]">{t("allocations.route")}</th>
                <th className="text-left px-5 py-3 text-xs font-semibold text-[var(--text-muted)]">{t("itemDetail.quantity")}</th>
                <th className="text-left px-5 py-3 text-xs font-semibold text-[var(--text-muted)]">{t("allocationDetail.status")}</th>
                <th className="text-right px-5 py-3 text-xs font-semibold text-[var(--text-muted)]">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {transferPages.paginatedData.items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-10 text-[var(--text-muted)]">
                    {t("allocations.noTransfers")}
                  </td>
                </tr>
              ) : (
                transferPages.paginatedData.items.map((tr) => (
                  <tr key={tr._id} style={{ borderBottom: "1px solid var(--border-light)" }}>
                    <td className="px-5 py-3.5 font-medium text-[var(--text-primary)]">
                      {tr.itemName}
                      {tr.notes && <p className="text-xs font-normal text-[var(--text-muted)] [overflow-wrap:anywhere]">{tr.notes}</p>}
                    </td>
                    <td className="px-5 py-3.5 text-[var(--text-secondary)]">
                      {tr.fromWarehouseName} → {tr.toWarehouseName}{tr.toBinCode ? ` [${tr.toBinCode}]` : ""}
                      <p className="text-xs text-[var(--text-muted)]">{formatDate(tr.createdAt)} · {tr.createdByName}</p>
                    </td>
                    <td className="px-5 py-3.5 tabular-nums text-[var(--text-primary)]">{tr.quantity.toLocaleString()}</td>
                    <td className="px-5 py-3.5">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
 tr.status === "RECEIVED"
                          ? "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  "
                          : tr.status === "CANCELLED"
                            ? "bg-[var(--surface-subtle)] text-[var(--text-secondary)]  "
                            : "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  "
                      }`}>
                        {t(`allocations.transfer_${tr.status}`)}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {tr.status === "IN_TRANSIT" && (
                        <div className="flex justify-end gap-2">
                          {tr.canReceive && (
                            <Button size="sm" variant="primary" onClick={() => handleReceiveTransfer(tr._id)}>
                              {t("allocations.receive")}
                            </Button>
                          )}
                          {tr.canCancel && (
                            <Button size="sm" onClick={() => handleCancelTransfer(tr._id)}>
                              {t("common.cancel")}
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {transferPages.paginatedData.totalPages > 1 && (
            <Pagination
              currentPage={transferPages.currentPage}
              totalPages={transferPages.paginatedData.totalPages}
              totalItems={transferPages.paginatedData.totalItems}
              itemsPerPage={transferPages.itemsPerPage}
              hasNext={transferPages.paginatedData.hasNext}
              hasPrev={transferPages.paginatedData.hasPrev}
              onPageChange={transferPages.setPage}
              onItemsPerPageChange={transferPages.setItemsPerPage}
            />
          )}
        </div>
        </div>
      ) : (
      <>

      {/* Bulk Actions Bar */}
      {bulkSelectMode && selectedAllocations.size > 0 && (
        <div className="bg-[var(--status-info-bg)] border border-[var(--status-info-border)]  rounded-lg p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-[var(--status-info-text)] ">
              {t("listCommon.selected", { count: selectedAllocations.size })}
            </span>
            <button onClick={handleBulkDeallocate}
              className="px-3 py-1 text-xs bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]  rounded-md hover:bg-[var(--status-danger-bg)] ">
              {t("allocations.deallocateAll")}
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <SearchBar
          placeholder={t("allocations.searchByItemWarehouseOr")}
          onSearch={setSearch}
          value={search}
          delay={300}
          className="flex-1"
        />
        <select
          aria-label={t("allocations.sortAllocations")}
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as "newest" | "fefo")}
          className="input w-full sm:w-52"
        >
          <option value="newest">{t("allocations.sortNewestFirst")}</option>
          <option value="fefo">{t("allocations.sortFefoEarliestExpiry")}</option>
        </select>
      </div>

      <SavedViewsBar
        entity="allocations"
        currentView={{ filters: { search, sortBy } }}
        onApplyView={(v) => {
          const f = v.filters ?? {};
          setSearch(typeof f.search === "string" ? f.search : "");
          setSortBy(f.sortBy === "fefo" ? "fefo" : "newest");
        }}
      />

      {isLoading && allocations.length === 0 ? (
        <SkeletonTable rows={5} cols={5} />
      ) : allocations.length === 0 ? (
        <EmptyState
          icon={<Plus size={28} />}
          title={t("allocations.noAllocationsYet")}
          description={t("pageText.allocationsEmpty")}
          action={<button onClick={() => setCreateOpen(true)} className="btn btn-primary">{t("allocations.newAllocation")}</button>}
        />
      ) : (
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--surface-hover)" }}>
              {bulkSelectMode && (
                <th scope="col" className="px-5 py-3.5">
                  <input type="checkbox" aria-label={t("allocations.selectAllAllocationsOnThis")}
                    checked={selectedAllocations.size === paginatedData.items.length && paginatedData.items.length > 0}
                    onChange={toggleSelectAll}
                    className="rounded border-[var(--border)] text-[var(--status-success-text)] focus:ring-[var(--border-focus)]" />
                </th>
              )}
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("customFieldsPage.item")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.warehouse")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("itemDetail.quantity")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.allocatedBy")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("itemDetail.date")}</th>
              <th scope="col" className="px-5 py-3.5"><span className="sr-only">{t("common.actions")}</span></th>
            </tr>
          </thead>
          <tbody>
            {paginatedData.items.length === 0 && (
              <tr><td colSpan={bulkSelectMode ? 7 : 6} className="text-center py-10" style={{ color: "var(--text-muted)" }}>{t("allocations.noAllocationsMatchYourSearch")}</td></tr>
            )}
            {paginatedData.items.map((a) => (
              <tr key={a._id} className="table-row" style={{ borderBottom: "1px solid var(--border-light)" }}>
                {bulkSelectMode && (
                  <td className="px-5 py-4">
                    <input type="checkbox" aria-label={`Select allocation of ${a.itemName ?? "unknown item"}`} checked={selectedAllocations.has(a._id)} onChange={() => toggleSelection(a._id)}
                      className="rounded border-[var(--border)] text-[var(--status-success-text)] focus:ring-[var(--border-focus)]" />
                  </td>
                )}
                <td className="px-5 py-4 font-medium" style={{ color: "var(--text-primary)" }}>
                  <button onClick={() => navigate(`/allocations/${a._id}`)} className="font-medium text-[var(--text-primary)] hover:underline">{a.itemName ?? "—"}</button>
                  {(a.batchNumber || a.expiresAt || a.binId) && (
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      {a.binId && allBins?.find((b) => b._id === a.binId) && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--accent-subtle)] font-mono text-[10px] text-[var(--accent-text)]">
                          {t("allocations.bin")} {allBins.find((b) => b._id === a.binId)?.code}
                        </span>
                      )}
                      {a.batchNumber && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--surface-subtle)] border border-[var(--border)] font-mono text-[10px] text-[var(--text-secondary)]">
                          {a.batchNumber}
                        </span>
                      )}
                      {a.expiresAt && (
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
 a.expiresAt + 86400000 <= now
                            ? "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]  "
                            : a.expiresAt < now + 14 * 86400000
                              ? "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  "
                              : "bg-[var(--status-info-bg)] text-[var(--status-info-text)]  "
                        }`}>
                          {t("allocations.exp")} {formatDay(a.expiresAt)}
                        </span>
                      )}
                    </div>
                  )}
                </td>
                <td className="px-5 py-4" style={{ color: "var(--text-secondary)" }}>{a.warehouseName ?? "—"}</td>
                <td className="px-5 py-4 font-medium tabular-nums" style={{ color: "var(--text-primary)" }}>
                  {t("listCommon.units", { n: (a.allocatedQuantity ?? 0).toLocaleString() })}
                </td>
                <td className="px-5 py-4" style={{ color: "var(--text-muted)" }}>{a.createdByName ?? a.createdBy}</td>
                <td className="px-5 py-4 text-sm tabular-nums" style={{ color: "var(--text-muted)" }}>{formatDate(a.createdAt)}</td>
                <td className="px-5 py-4">
                  <div className="flex items-center gap-2 justify-end">
                    <button
                      onClick={() => navigate(`/allocations/${a._id}`)}
                      className="btn btn-secondary text-xs py-1 px-2.5"
                      aria-label={`View details for ${a.itemName ?? "allocation"}`}
                    >
                      <Eye size={13} aria-hidden="true" />
                      {t("allocations.view")}
                    </button>
                    <button
                      onClick={() => setDeallocateTarget(a)}
                      aria-label={`Deallocate ${a.itemName ?? "allocation"}`}
                      className="btn btn-ghost text-xs py-1 px-2.5 hover:text-[var(--status-danger-text)]"
                    >
                      {t("allocations.deallocate")}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Pagination */}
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
      )}

      </>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t("allocations.newAllocation")}>
        <NewAllocationForm onClose={() => setCreateOpen(false)} initialItemId={preselect} />
      </Modal>

      <Modal
        open={transferOpen}
        onClose={() => {
          setTransferOpen(false);
          if (searchParams.get("transferFrom")) setSearchParams({});
        }}
        title={t("allocations.transferStockBetweenWarehouses")}
      >
        <TransferForm
          initialFromName={searchParams.get("transferFrom") ?? undefined}
          initialToName={searchParams.get("transferTo") ?? undefined}
          initialQty={searchParams.get("transferQty") ?? undefined}
          onClose={() => {
            setTransferOpen(false);
            if (searchParams.get("transferFrom")) setSearchParams({});
            setTab("transfers");
          }}
        />
      </Modal>

      <ConfirmDialog
        open={!!deallocateTarget}
        onClose={() => setDeallocateTarget(null)}
        onConfirm={handleDeallocate}
        title={t("allocations.deallocate")}
        confirmLabel={t("ui.deallocate")}
        message={t("allocations.deallocateMessage", { n: deallocateTarget?.allocatedQuantity.toLocaleString() ?? "", item: deallocateTarget?.itemName ?? "—", warehouse: deallocateTarget?.warehouseName ?? "—" })}
      />
    </div>
  );
}
