import { useTranslation } from "react-i18next";
import { useState, useMemo } from "react";
import { Plus, Pencil, Trash2, SlidersHorizontal, FlaskConical, AlertTriangle, Download, Upload, CheckSquare, Check, Truck, ShoppingCart, QrCode, Printer } from "lucide-react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { getFriendlyErrorMessage } from "../utils/errors";
import { useData } from "../contexts/DataContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { useToast } from "../components/Toast";
import { usePagination } from "../hooks/usePagination";
import { usePermissions } from "../hooks/usePermissions";
import Modal from "../components/Modal";
import CsvImportModal from "../components/CsvImportModal";
import BarcodeScannerModal from "../components/BarcodeScannerModal";
import { exportBarcodeLabels } from "../utils/labelExport";
import { exportToExcel, exportToCsv } from "../utils/exportUtils";
import { usePageShortcut } from "../hooks/useAccessibility";
import { useDeferredDelete } from "../hooks/useDeferredDelete";
import ConfirmDialog from "../components/ConfirmDialog";
import { SavedViewsBar } from "../components/SavedViewsBar";
import SearchBar from "../components/SearchBar";
import Pagination from "../components/Pagination";
import EmptyState from "../components/EmptyState";
import { SkeletonTable } from "../components/Skeleton";
import { PageHeader, Button, ActionMenu, ActionMenuItem } from "../components/ui";
import { getDomainConfig, getResourceTypeLabel } from "../config/domain";
import type { Resource, ResourceType } from "../types";
import { ResourceForm } from "./resources/ResourceForm";
import { AdjustStockModal } from "./resources/AdjustStockModal";
import { SuppliersModal } from "./resources/SuppliersModal";
import { PurchaseOrdersModal } from "./resources/PurchaseOrdersModal";
import { TYPE_COLORS } from "./resources/shared";
import type { FormData } from "./resources/shared";

export default function ResourcesPage() {
  const { t } = useTranslation();
  const { resources: allResources, createResource, updateResource, deleteResource, adjustStock, isLoading } = useData();
  const { hidden, deleteWithUndo } = useDeferredDelete();
  const resources = useMemo(() => allResources.filter((r) => !hidden.has(r._id)), [allResources, hidden]);
  const { currentOrgId, selectedOrganization } = useOrganization();
  const bulkImportResources = useMutation(api.imports.bulkImportResources);
  const suppliers = useQuery(api.suppliers.listSuppliers, currentOrgId ? { organizationId: currentOrgId } : "skip");
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const { canManage } = usePermissions();
  const { addToast } = useToast();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<ResourceType | "ALL">("ALL");
  const [createOpen, setCreateOpen] = useState(false);
  usePageShortcut("n", () => setCreateOpen(true), canManage);
  const [importOpen, setImportOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [suppliersOpen, setSuppliersOpen] = useState(false);
  const [posOpen, setPosOpen] = useState(false);
  const createPO = useMutation(api.purchaseOrders.createPurchaseOrder);
  const [editTarget, setEditTarget] = useState<Resource | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Resource | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<Resource | null>(null);
  const [bulkSelectMode, setBulkSelectMode] = useState(false);
  const [selectedResources, setSelectedResources] = useState<Set<string>>(new Set());
  const [optimisticUpdates, setOptimisticUpdates] = useState<Map<string, Partial<Resource>>>(new Map());

  // Memoized filtered data
  const filtered = useMemo(() => {
    return resources.filter((r) => {
      const q = search.toLowerCase();
      const matchSearch = !search || (r.name ?? "").toLowerCase().includes(q) || (r.barcode ?? "").toLowerCase().includes(q);
      const matchType = typeFilter === "ALL" || r.type === typeFilter;
      return matchSearch && matchType;
    });
  }, [resources, search, typeFilter]);

  // Pagination
  const {
    paginatedData,
    currentPage,
    itemsPerPage,
    setPage,
    setItemsPerPage,
  } = usePagination(filtered, { initialPage: 1, itemsPerPage: 10 });

  async function handleCreate(form: FormData) {
    const qty = Number(form.stockQuantity);
    if (qty < 0) { addToast(t("resources.stockCannotBeNegative"), "error"); return; }
    const barcode = form.barcode.trim() || undefined;
    const unitCost = form.unitCost.trim() ? Number(form.unitCost) : undefined;
    const minStockThreshold = form.minStockThreshold.trim() ? Number(form.minStockThreshold) : undefined;
    const reorderQuantity = form.reorderQuantity.trim() ? Number(form.reorderQuantity) : undefined;
    const err = await createResource({
      name: form.name.trim(),
      type: form.type,
      stockQuantity: qty,
      barcode,
      unitCost,
      minStockThreshold,
      reorderQuantity,
      supplierId: form.supplierId || undefined,
    });
    if (err) { addToast(err, "error"); return; }
    addToast(t("resources.resourceCreated"), "success");
    setCreateOpen(false);
  }

  async function handleEdit(form: FormData) {
    if (!editTarget) return;
    const id = editTarget._id;
    const barcode = form.barcode.trim() || undefined;
    const unitCost = form.unitCost.trim() ? Number(form.unitCost) : undefined;
    const minStockThreshold = form.minStockThreshold.trim() ? Number(form.minStockThreshold) : undefined;
    const reorderQuantity = form.reorderQuantity.trim() ? Number(form.reorderQuantity) : undefined;
    const changes = {
      name: form.name.trim(),
      type: form.type,
      stockQuantity: Number(form.stockQuantity),
      barcode,
      unitCost,
      minStockThreshold,
      reorderQuantity,
      supplierId: form.supplierId || undefined,
    };
    setOptimisticUpdates(prev => new Map(prev).set(id, changes));
    const err = await updateResource(id, changes);
    setOptimisticUpdates(prev => { const m = new Map(prev); m.delete(id); return m; });
    if (err) { addToast(err, "error"); return; }
    addToast(t("resources.resourceUpdated"), "success");
    setEditTarget(null);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    deleteWithUndo({ ids: [deleteTarget._id], message: t("resources.resourceDeleted"), run: deleteResource });
  }

  async function handleAdjust(delta: number) {
    if (!adjustTarget) return;
    const err = await adjustStock(adjustTarget._id, delta);
    if (err) { addToast(err, "error"); return; }
    addToast(delta >= 0 ? t("resources.stockAdded") : t("resources.stockDeducted"), "success");
  }

  // Bulk operations
  function toggleResourceSelection(id: string) {
    setSelectedResources(prev => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id); else s.add(id);
      return s;
    });
  }

  function toggleSelectAll() {
    if (selectedResources.size === paginatedData.items.length) {
      setSelectedResources(new Set());
    } else {
      setSelectedResources(new Set(paginatedData.items.map(r => r._id)));
    }
  }

  async function handleBulkDelete() {
    deleteWithUndo({ ids: [...selectedResources], message: t("resources.deletedCount", { count: selectedResources.size }), run: deleteResource });
    setSelectedResources(new Set());
    setBulkSelectMode(false);
  }

  // CSV Export
  function handleExport() {
    const headers = ["Name", "Type", "Stock quantity", "Status"];
    const rows = filtered.map(r => [
      r.name,
      r.type,
      r.stockQuantity.toString(),
      r.stockQuantity <= 0 ? "Out of stock" : r.stockQuantity < 50 ? "Low stock" : "In stock"
    ]);
    exportToCsv(headers, rows, `resources_${new Date().toISOString().split("T")[0]}.csv`);
    addToast(t("resources.resourcesExportedToCsv"), "success");
  }

  function handleExportExcel() {
    const headers = ["Name", "Type", "Stock quantity", "Status"];
    const rows = filtered.map((r) => [
      r.name,
      r.type,
      r.stockQuantity,
      r.stockQuantity <= 0 ? "Out of stock" : r.stockQuantity < 50 ? "Low stock" : "In stock",
    ]);
    exportToExcel(headers, rows, `resources_${new Date().toISOString().split("T")[0]}`);
    addToast(t("common.exportedExcel", { what: domain.terms.resources }), "success");
  }

  const outOfStock = resources.filter((r) => (r.stockQuantity ?? 0) === 0).length;
  const lowStock = resources.filter((r) => r.stockQuantity > 0 && r.stockQuantity < 50).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("nav.resources")}
        description={`${t("listCommon.shownOf", { shown: filtered.length, total: resources.length, name: domain.terms.resources.toLowerCase() })}${bulkSelectMode && selectedResources.size > 0 ? ` — ${t("listCommon.selected", { count: selectedResources.size })}` : ""}`}
        actions={
          <>
            <ActionMenu label={t("common.more")}>
            <ActionMenuItem onClick={() => setScanOpen(true)}>
              <QrCode size={14} aria-hidden="true" />
              {t("items.scan")}
            </ActionMenuItem>
            <ActionMenuItem
              onClick={() =>
                exportBarcodeLabels(
                  filtered.map((r) => ({
                    title: r.name,
                    code: r.barcode || r._id,
                    subtitle: `${r.stockQuantity} ${r.unit ?? "units"} • ${r.type}`,
                  })),
                  "resource_labels.pdf"
                )
              }
            >
              <Printer size={14} aria-hidden="true" />
              {t("items.labels")}
            </ActionMenuItem>
            <ActionMenuItem onClick={() => setPosOpen(true)}>
              <ShoppingCart size={14} aria-hidden="true" />
              {t("resources.purchaseOrders")}
            </ActionMenuItem>
            <ActionMenuItem onClick={() => setSuppliersOpen(true)}>
              <Truck size={14} aria-hidden="true" />
              {t("resources.suppliers")}
            </ActionMenuItem>
            <ActionMenuItem onClick={handleExport}>
              <Download size={14} aria-hidden="true" />
              {t("auditLog.exportCsv")}
            </ActionMenuItem>
            <ActionMenuItem onClick={handleExportExcel}>
              <Download size={14} aria-hidden="true" />
              {t("allocations.exportExcel")}
            </ActionMenuItem>
            {canManage && (
              <ActionMenuItem onClick={() => setImportOpen(true)}>
                  <Upload size={14} aria-hidden="true" />
                  {t("warehouses.importCsv")}
                </ActionMenuItem>
            )}
            </ActionMenu>
            {canManage && (
              <>
                
                <Button
                  variant={bulkSelectMode ? "primary" : "secondary"}
                  onClick={() => { setBulkSelectMode(!bulkSelectMode); setSelectedResources(new Set()); }}
                >
                  <CheckSquare size={14} aria-hidden="true" />
                  {bulkSelectMode ? t("listCommon.cancelSelection") : t("listCommon.bulkSelect")}
                </Button>
                <Button variant="primary" onClick={() => setCreateOpen(true)}>
                  <Plus size={14} aria-hidden="true" />
                  {t("resources.addResource")}
                </Button>
              </>
            )}
          </>
        }
      />

      {/* Warnings */}
      {(outOfStock > 0 || lowStock > 0) && (
        <div className="flex gap-3 flex-wrap">
          {outOfStock > 0 && (
            <div className="flex items-center gap-2 bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)]  rounded-lg px-3 py-2 text-sm text-[var(--status-danger-text)] ">
              <AlertTriangle size={14} /> {outOfStock} {outOfStock === 1 ? "resource" : "resources"} out of stock
            </div>
          )}
          {lowStock > 0 && (
            <div className="flex items-center gap-2 bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)]  rounded-lg px-3 py-2 text-sm text-[var(--status-warning-text)] ">
              <AlertTriangle size={14} /> {t("listCommon.runningLow", { count: lowStock })}
            </div>
          )}
        </div>
      )}

      {/* Bulk Actions Bar */}
      {bulkSelectMode && selectedResources.size > 0 && (
        <div className="bg-[var(--status-info-bg)] border border-[var(--status-info-border)]  rounded-lg p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-[var(--status-info-text)] ">
              {selectedResources.size} resources selected
            </span>
            <button onClick={handleBulkDelete}
              className="px-3 py-1 text-xs bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]  rounded-md hover:bg-[var(--status-danger-bg)] ">
              {t("items.deleteAll")}
            </button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <SearchBar
          placeholder={t("resources.searchResourcesByName")}
          onSearch={setSearch}
          value={search}
          delay={300}
          className="flex-1 min-w-48"
        />
        <div className="flex gap-1 flex-wrap">
          <button type="button" aria-pressed={typeFilter === "ALL"} onClick={() => setTypeFilter("ALL")}
            className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors ${
 typeFilter === "ALL"
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
            }`}>
            {t("resources.all")}
          </button>
          {domain.resourceTypes.map((t) => (
            <button key={t.value} type="button" aria-pressed={typeFilter === t.value} onClick={() => setTypeFilter(t.value)}
              className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors ${
 typeFilter === t.value
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
              }`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <SavedViewsBar
        entity="resources"
        currentView={{ filters: { search, typeFilter } }}
        onApplyView={(v) => {
          const f = v.filters ?? {};
          setSearch(typeof f.search === "string" ? f.search : "");
          setTypeFilter(typeof f.typeFilter === "string" ? (f.typeFilter as ResourceType | "ALL") : "ALL");
        }}
      />

      {/* Table */}
      {isLoading && resources.length === 0 ? (
        <SkeletonTable rows={5} cols={4} />
      ) : resources.length === 0 ? (
        <EmptyState
          icon={<FlaskConical size={28} />}
          title={t("resources.noResourcesYet")}
          description={canManage ? "Add fertilizers and pesticides to track stock." : "Ask an Admin or Manager to add resources."}
          action={canManage ? <button onClick={() => setCreateOpen(true)} className="btn btn-primary"><Plus size={15} /> {t("resources.addResource")}</button> : undefined}
        />
      ) : (
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--surface-hover)" }}>
              {bulkSelectMode && (
                <th scope="col" className="px-5 py-3.5">
                  <input type="checkbox" aria-label={t("resources.selectAllResourcesOnThis")}
                    checked={selectedResources.size === paginatedData.items.length && paginatedData.items.length > 0}
                    onChange={toggleSelectAll}
                    className="rounded border-[var(--border)] text-[var(--status-success-text)] focus:ring-[var(--border-focus)]" />
                </th>
              )}
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.name")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("customFieldsPage.type")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("resources.stock")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.status")}</th>
              <th scope="col" className="px-5 py-3.5"><span className="sr-only">{t("common.actions")}</span></th>
            </tr>
          </thead>
          <tbody>
            {paginatedData.items.length === 0 && (
              <tr><td colSpan={bulkSelectMode ? 6 : 5} className="text-center py-10" style={{ color: "var(--text-muted)" }}>{t("resources.noResourcesMatchYourFilters")}</td></tr>
            )}
            {paginatedData.items.map((r) => {
              const optimistic = optimisticUpdates.get(r._id);
              const displayName = optimistic?.name ?? r.name;
              const displayStock = optimistic?.stockQuantity ?? r.stockQuantity;
              const threshold = r.minStockThreshold ?? 50;
              const status = displayStock === 0 ? "OUT" : displayStock < threshold ? "LOW" : "OK";
              return (
                <tr key={r._id} className={`table-row ${optimistic ? "ring-1 ring-inset ring-[var(--status-success-border)] " : ""}`} style={{ borderBottom: "1px solid var(--border-light)" }}>
                  {bulkSelectMode && (
                    <td className="px-5 py-4">
                      <input type="checkbox" aria-label={`Select ${r.name}`} checked={selectedResources.has(r._id)} onChange={() => toggleResourceSelection(r._id)}
                        className="rounded border-[var(--border)] text-[var(--status-success-text)] focus:ring-[var(--border-focus)]" />
                    </td>
                  )}
                  <td className="px-5 py-4 font-medium" style={{ color: "var(--text-primary)" }}>
                    <div className="flex items-center gap-2">
                      <FlaskConical size={15} className="text-[var(--status-success-text)] flex-shrink-0" />
                      <span>{displayName}</span>
                      {optimistic && <Check size={12} className="text-[var(--status-success-text)]" />}
                    </div>
                    {r.supplierId && suppliers?.find((s) => s._id === r.supplierId) && (
                      <p className="text-[11px] font-normal text-[var(--text-muted)] pl-5 mt-0.5">
                        {t("resources.supplier")} {suppliers.find((s) => s._id === r.supplierId)?.name}
                      </p>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${TYPE_COLORS[r.type] ?? ""}`}>
                      {getResourceTypeLabel(r.type, selectedOrganization?.industry)}
                    </span>
                  </td>
                  <td className="px-5 py-4 font-mono font-semibold tabular-nums" style={{ color: "var(--text-primary)" }}>
                    {(displayStock ?? 0).toLocaleString()} <span className="text-xs font-normal text-[var(--text-muted)]">{r.unit ?? "units"}</span>
                  </td>
                  <td className="px-5 py-4">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${status === "OUT" ? "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]  " : status === "LOW" ? "bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]  " : "bg-[var(--status-success-bg)] text-[var(--status-success-text)]  "}`}>
                      {status === "OUT" ? t("listCommon.outOfStock") : status === "LOW" ? t("listCommon.lowStock") : t("listCommon.inStock")}
                    </span>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-1 justify-end">
                      {canManage && (status === "LOW" || status === "OUT") && currentOrgId && (
                        <button
                          onClick={async () => {
                            try {
                              await createPO({
                                organizationId: currentOrgId,
                                resourceId: r._id as Id<"resources">,
                                quantity: r.reorderQuantity && r.reorderQuantity > 0 ? r.reorderQuantity : 100,
                              });
                              addToast(t("resources.draftPoCreated", { name: r.name }), "success");
                              setPosOpen(true);
                            } catch (err) {
                              addToast(getFriendlyErrorMessage(err), "error");
                            }
                          }}
                          className="btn btn-secondary text-xs py-1 px-2"
                          title={t("resources.createPurchaseOrder")}
                        >
                          <ShoppingCart size={12} aria-hidden="true" />
                          {t("resources.reorder")}
                        </button>
                      )}
                      <button
                        onClick={() => setAdjustTarget(r)}
                        className="btn btn-secondary text-xs py-1 px-2.5"
                        title={t("resources.adjustStock")}
                        aria-label={`Adjust stock for ${r.name}`}
                      >
                        <SlidersHorizontal size={13} aria-hidden="true" />
                        {t("resources.adjust")}
                      </button>
                      {canManage && <button onClick={() => setEditTarget(r)} className="btn-ghost p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-info-text)] hover:bg-[var(--status-info-bg)] transition-colors" aria-label={`Edit ${r.name}`}><Pencil size={15} aria-hidden="true" /></button>}
                      {canManage && <button onClick={() => setDeleteTarget(r)} className="btn-ghost p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-danger-text)] hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors" aria-label={`Delete ${r.name}`}><Trash2 size={15} aria-hidden="true" /></button>}
                    </div>
                  </td>
                </tr>
              );
            })}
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

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={`Add ${domain.terms.resource}`}>
        <ResourceForm industry={selectedOrganization?.industry} suppliers={suppliers} onSubmit={handleCreate} onClose={() => setCreateOpen(false)} />
      </Modal>

      <Modal open={!!editTarget} onClose={() => setEditTarget(null)} title={`Edit ${domain.terms.resource}`}>
        {editTarget && (
          <ResourceForm
            industry={selectedOrganization?.industry}
            suppliers={suppliers}
            initial={{
              name: editTarget.name,
              type: editTarget.type,
              stockQuantity: String(editTarget.stockQuantity),
              barcode: editTarget.barcode ?? "",
              unitCost: editTarget.unitCost !== undefined ? String(editTarget.unitCost) : "",
              minStockThreshold: editTarget.minStockThreshold !== undefined ? String(editTarget.minStockThreshold) : "",
              reorderQuantity: editTarget.reorderQuantity !== undefined ? String(editTarget.reorderQuantity) : "",
              supplierId: editTarget.supplierId ?? "",
            }}
            onSubmit={handleEdit}
            onClose={() => setEditTarget(null)}
          />
        )}
      </Modal>

      <Modal open={!!adjustTarget} onClose={() => setAdjustTarget(null)} title={`Adjust Stock — ${adjustTarget?.name}`}>
        {adjustTarget && (
          <AdjustStockModal resource={adjustTarget} onAdjust={handleAdjust} onClose={() => setAdjustTarget(null)} />
        )}
      </Modal>

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={`Import ${domain.terms.resources} from CSV`}
        templateFilename="resources_template.csv"
        templateCsv={`name,type,stockQuantity,unit\nSample Supply,${domain.resourceTypes[0]?.value ?? "FERTILIZER"},100,kg`}
        expectedColumns={["name", "type", "stockQuantity", "unit (optional)"]}
        parseRow={(cells, headers) => {
          const idx = (k: string) => headers.indexOf(k);
          const name = (idx("name") >= 0 ? cells[idx("name")] : cells[0]) ?? "";
          const typeRaw = ((idx("type") >= 0 ? cells[idx("type")] : cells[1]) ?? "").toUpperCase();
          const qtyRaw = (idx("stockquantity") >= 0 ? cells[idx("stockquantity")] : cells[2]) ?? "";
          const unit = (idx("unit") >= 0 ? cells[idx("unit")] : cells[3]) || undefined;
          const stockQuantity = Number(qtyRaw);
          if (!name.trim()) return { error: "Missing name" };
          const validType = domain.resourceTypes.find((t) => t.value === typeRaw)?.value;
          if (!validType) return { error: `Invalid type "${typeRaw}"` };
          if (!Number.isFinite(stockQuantity) || stockQuantity < 0) return { error: "stockQuantity must be >= 0" };
          return { row: { name: name.trim(), type: validType, stockQuantity, unit } };
        }}
        onImport={async (rows) => {
          if (!currentOrgId) throw new Error("No organization selected");
          const res = await bulkImportResources({ organizationId: currentOrgId, rows });
          addToast(t("common.importedCount", { count: res.imported, what: domain.terms.resources.toLowerCase() }), "success");
          return res;
        }}
      />

      <Modal open={posOpen} onClose={() => setPosOpen(false)} title={t("resources.purchaseOrders")}>
        {currentOrgId && (
          <PurchaseOrdersModal organizationId={currentOrgId} resources={resources} canManage={canManage} onClose={() => setPosOpen(false)} />
        )}
      </Modal>

      <Modal open={suppliersOpen} onClose={() => setSuppliersOpen(false)} title={t("resources.suppliers")}>
        {currentOrgId && (
          <SuppliersModal organizationId={currentOrgId} canManage={canManage} onClose={() => setSuppliersOpen(false)} />
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t("resources.deleteResource")}
        message={`Delete "${deleteTarget?.name}"? You can undo this for a few seconds afterwards.`}
      />

      <BarcodeScannerModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onSelect={(res) => {
          if (res.kind === "resource") setAdjustTarget(res.resource as Resource);
        }}
      />
    </div>
  );
}
