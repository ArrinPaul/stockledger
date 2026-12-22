import { useTranslation } from "react-i18next";
import { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Pencil, Trash2, ChevronDown, Eye, Download, Upload, Check, CheckSquare, BookOpen, Package, Warehouse, QrCode, Printer } from "lucide-react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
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
import SearchBar from "../components/SearchBar";
import Pagination from "../components/Pagination";
import EmptyState from "../components/EmptyState";
import { SkeletonTable } from "../components/Skeleton";
import { PageHeader, Button, KPI, ActionMenu, ActionMenuItem } from "../components/ui";
import { getDomainConfig, getStatusMeta } from "../config/domain";
import { formatCustomFieldValue } from "../hooks/useCustomFields";
import { SavedViewsBar } from "../components/SavedViewsBar";
import type { Item, ItemStatus, CustomFieldDef } from "../types";
import { ItemForm } from "./items/ItemForm";
import { ResourceLinkPanel } from "./items/ResourceLinkPanel";
import { STATUS_STYLE } from "./items/shared";
import type { FormData } from "./items/shared";

export default function ItemsPage() {
  const { t } = useTranslation();
  const { items: allItems, resources, itemResources, allocations, createItem, updateItem, deleteItem, linkResource, unlinkResource, isLoading } = useData();
  const { hidden, deleteWithUndo } = useDeferredDelete();
  const items = useMemo(() => allItems.filter((c) => !hidden.has(c._id)), [allItems, hidden]);
  const { currentOrgId, selectedOrganization } = useOrganization();
  const bulkImportItems = useMutation(api.imports.bulkImportItems);
  const customFieldDefs = useQuery(
    api.customFields.listCustomFields,
    currentOrgId ? { organizationId: currentOrgId, entityType: "item" } : "skip"
  ) as CustomFieldDef[] | undefined;
  const listCustomFields = useMemo(
    () => (customFieldDefs ?? []).filter((f) => f.showInList),
    [customFieldDefs]
  );
  const categories = useQuery(
    api.itemCategories.listCategories,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );
  const units = useQuery(
    api.units.listUnits,
    currentOrgId ? { organizationId: currentOrgId } : "skip"
  );
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const { canManage } = usePermissions();
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ItemStatus | "ALL">("ALL");
  const [createOpen, setCreateOpen] = useState(false);
  usePageShortcut("n", () => setCreateOpen(true), canManage);
  const [importOpen, setImportOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Item | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Item | null>(null);
  const [resourcesTarget, setResourcesTarget] = useState<Item | null>(null);
  const [bulkSelectMode, setBulkSelectMode] = useState(false);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [optimisticUpdates, setOptimisticUpdates] = useState<Map<string, Partial<Item>>>(new Map());

  // Memoized filtered data
  const filtered = useMemo(() => {
    return items.filter((c) => {
      const q = searchQuery.toLowerCase();
      const matchSearch =
        !searchQuery ||
        (c.name ?? "").toLowerCase().includes(q) ||
        (c.sku ?? "").toLowerCase().includes(q) ||
        (c.barcode ?? "").toLowerCase().includes(q);
      const matchStatus = statusFilter === "ALL" || c.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [items, searchQuery, statusFilter]);

  // Pagination
  const {
    paginatedData,
    currentPage,
    itemsPerPage,
    setPage,
    setItemsPerPage,
  } = usePagination(filtered, { initialPage: 1, itemsPerPage: 10 });

  async function handleCreate(form: FormData) {
    const qty = Number(form.quantity);
    if (qty <= 0) { addToast(t("items.quantityMustBe0"), "error"); return; }
    const defaultStatus = domain.statuses[0]?.value ?? "PLANTED";
    const unitCost = form.unitCost.trim() ? Number(form.unitCost) : undefined;
    const variantAttributes: Record<string, string> = {};
    if (form.variantSize.trim()) variantAttributes.size = form.variantSize.trim();
    if (form.variantColour.trim()) variantAttributes.colour = form.variantColour.trim();
    const err = await createItem({
      name: form.name.trim(),
      quantity: qty,
      status: defaultStatus,
      sku: form.sku.trim() || undefined,
      barcode: form.barcode.trim() || undefined,
      category: form.category.trim() || undefined,
      categoryId: form.categoryId ? (form.categoryId as Id<"itemCategories">) : undefined,
      parentItemId: form.parentItemId ? (form.parentItemId as Id<"items">) : undefined,
      variantAttributes: Object.keys(variantAttributes).length > 0 ? variantAttributes : undefined,
      unit: form.unit.trim() || undefined,
      baseUnitId: form.baseUnitId ? (form.baseUnitId as Id<"unitDefinitions">) : undefined,
      purchaseUnitId: form.purchaseUnitId ? (form.purchaseUnitId as Id<"unitDefinitions">) : undefined,
      salesUnitId: form.salesUnitId ? (form.salesUnitId as Id<"unitDefinitions">) : undefined,
      unitCost,
      customFields: form.customFields && Object.keys(form.customFields).length > 0 ? form.customFields : undefined,
    });
    if (err) { addToast(err, "error"); return; }
    addToast(t("common.termCreated", { term: domain.terms.item }), "success");
    setCreateOpen(false);
  }

  async function handleEdit(form: FormData) {
    if (!editTarget) return;
    const qty = Number(form.quantity);
    if (qty <= 0) { addToast(t("items.quantityMustBe0"), "error"); return; }
    const unitCost = form.unitCost.trim() ? Number(form.unitCost) : undefined;
    const variantAttributes: Record<string, string> = {};
    if (form.variantSize.trim()) variantAttributes.size = form.variantSize.trim();
    if (form.variantColour.trim()) variantAttributes.colour = form.variantColour.trim();
    const err = await updateItem(editTarget._id, {
      name: form.name.trim(),
      quantity: qty,
      sku: form.sku.trim() || undefined,
      barcode: form.barcode.trim() || undefined,
      category: form.category.trim() || undefined,
      categoryId: form.categoryId ? (form.categoryId as Id<"itemCategories">) : undefined,
      variantAttributes: Object.keys(variantAttributes).length > 0 ? variantAttributes : undefined,
      unit: form.unit.trim() || undefined,
      baseUnitId: form.baseUnitId ? (form.baseUnitId as Id<"unitDefinitions">) : undefined,
      purchaseUnitId: form.purchaseUnitId ? (form.purchaseUnitId as Id<"unitDefinitions">) : undefined,
      salesUnitId: form.salesUnitId ? (form.salesUnitId as Id<"unitDefinitions">) : undefined,
      unitCost,
      customFields: form.customFields,
    });
    if (err) { addToast(err, "error"); return; }
    addToast(t("common.termUpdated", { term: domain.terms.item }), "success");
    setEditTarget(null);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    deleteWithUndo({ ids: [deleteTarget._id], message: t("items.itemDeleted"), run: deleteItem });
  }

  // Optimistic UI update for status changes (rolled back if the server rejects it)
  async function handleStatusChange(itemId: string, status: ItemStatus) {
    setOptimisticUpdates(prev => new Map(prev).set(itemId, { status }));
    const err = await updateItem(itemId, { status });
    if (err) addToast(err, "error");
    else addToast(t("items.statusUpdated"), "success");
    setTimeout(() => {
      setOptimisticUpdates(prev => {
        const newMap = new Map(prev);
        newMap.delete(itemId);
        return newMap;
      });
    }, err ? 0 : 800);
  }

  async function handleLink(itemId: string, resourceId: string, qty: number) {
    const err = await linkResource(itemId, resourceId, qty);
    addToast(err ?? "Resource linked", err ? "error" : "success");
  }

  async function handleUnlink(itemId: string, resourceId: string) {
    const err = await unlinkResource(itemId, resourceId);
    addToast(err ?? "Resource unlinked", err ? "error" : "info");
  }

  // Bulk operations
  function toggleItemSelection(itemId: string) {
    setSelectedItems(prev => {
      const newSet = new Set(prev);
      if (newSet.has(itemId)) {
        newSet.delete(itemId);
      } else {
        newSet.add(itemId);
      }
      return newSet;
    });
  }

  function toggleSelectAll() {
    if (selectedItems.size === paginatedData.items.length) {
      setSelectedItems(new Set());
    } else {
      setSelectedItems(new Set(paginatedData.items.map(c => c._id)));
    }
  }

  async function handleBulkStatusUpdate(status: ItemStatus) {
    const errors: string[] = [];
    for (const itemId of selectedItems) {
      const err = await updateItem(itemId, { status });
      if (err) errors.push(err);
    }
    const done = selectedItems.size - errors.length;
    if (errors.length > 0) addToast(t("items.updatedPartial", { done, total: selectedItems.size, error: errors[0] }), "error");
    else addToast(t("items.updatedStatus", { count: done, status }), "success");
    setSelectedItems(new Set());
    setBulkSelectMode(false);
  }

  async function handleBulkDelete() {
    deleteWithUndo({ ids: [...selectedItems], message: t("items.deletedCount", { count: selectedItems.size }), run: deleteItem });
    setSelectedItems(new Set());
    setBulkSelectMode(false);
  }

  // CSV Export
  function handleExport() {
    const headers = ["Name", "Quantity", "Allocated", "Status", "Created", "Resources", ...listCustomFields.map((f) => f.name)];
    const rows = filtered.map(c => [
      c.name,
      c.quantity.toString(),
      allocations.filter(a => a.itemId === c._id).reduce((s, a) => s + a.allocatedQuantity, 0).toString(),
      c.status,
      new Date(c.createdAt).toLocaleDateString(),
      itemResources.filter(cr => cr.itemId === c._id).length.toString(),
      ...listCustomFields.map((f) => formatCustomFieldValue(c.customFields?.[f.key])),
    ]);
    
    exportToCsv(headers, rows, `items_${new Date().toISOString().split("T")[0]}.csv`);
    addToast(t("items.itemsExportedToCsv"), "success");
  }

  function handleExportExcel() {
    const headers = ["Name", "Quantity", "Allocated", "Status", "Created", "Resources", ...listCustomFields.map((f) => f.name)];
    const rows = filtered.map((c) => [
      c.name,
      c.quantity,
      allocations.filter((a) => a.itemId === c._id).reduce((s, a) => s + a.allocatedQuantity, 0),
      c.status,
      new Date(c.createdAt).toLocaleDateString(),
      itemResources.filter((cr) => cr.itemId === c._id).length,
      ...listCustomFields.map((f) => formatCustomFieldValue(c.customFields?.[f.key])),
    ]);
    exportToExcel(headers, rows, `items_${new Date().toISOString().split("T")[0]}`);
    addToast(t("common.exportedExcel", { what: domain.terms.items }), "success");
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={domain.terms.items}
        description={`${t("listCommon.shownOf", { shown: filtered.length, total: items.length, name: domain.terms.items.toLowerCase() })}${bulkSelectMode && selectedItems.size > 0 ? ` — ${t("listCommon.selected", { count: selectedItems.size })}` : ""}`}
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
                  filtered.map((c) => {
                    const cfParts = listCustomFields
                      .map((f) => {
                        const v = c.customFields?.[f.key];
                        return v !== undefined ? `${f.name}: ${formatCustomFieldValue(v)}` : null;
                      })
                      .filter(Boolean);
                    return {
                      title: c.name,
                      code: c.barcode || c.sku || c._id,
                      subtitle: [
                        `${c.quantity} ${c.unit ?? "units"} • ${c.status}`,
                        ...cfParts,
                      ].join(" • "),
                    };
                  }),
                  "item_labels.pdf"
                )
              }
            >
              <Printer size={14} aria-hidden="true" />
              {t("items.labels")}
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
            <Button
              variant={bulkSelectMode ? "primary" : "secondary"}
              onClick={() => { setBulkSelectMode(!bulkSelectMode); setSelectedItems(new Set()); }}
            >
              <CheckSquare size={14} aria-hidden="true" />
              {bulkSelectMode ? t("listCommon.cancelSelection") : t("listCommon.bulkSelect")}
            </Button>
            {canManage && (
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus size={14} aria-hidden="true" />
                {t("items.addItem")}
              </Button>
            )}
          </>
        }
      />

      {/* Bulk Actions Bar */}
      {bulkSelectMode && selectedItems.size > 0 && (
        <div className="bg-[var(--status-info-bg)] border border-[var(--status-info-border)]  rounded-lg p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-[var(--status-info-text)] ">
              {selectedItems.size} items selected
            </span>
            <div className="flex gap-2 flex-wrap">
              {domain.statuses.map(s => (
                <button
                  key={s.value}
                  onClick={() => handleBulkStatusUpdate(s.value)}
                  className="px-3 py-1 text-xs bg-[var(--status-info-bg)] text-[var(--status-info-text)]  rounded-md hover:bg-[var(--status-info-bg)] "
                >
                  {t("items.set")} {s.label}
                </button>
              ))}
              {canManage && (
                <button
                  onClick={handleBulkDelete}
                  className="px-3 py-1 text-xs bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]  rounded-md hover:bg-[var(--status-danger-bg)] "
                >
                  {t("items.deleteAll")}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Summary Strip */}
      {items.length > 0 && (() => {
        const totalQty = items.reduce((s, c) => s + (c.quantity ?? 0), 0);
        const readyCount = items.filter((c) => c.status === "HARVESTED" || c.status === "STORED" || c.status === "READY").length;
        const readyQty = items.filter((c) => c.status === "HARVESTED" || c.status === "STORED" || c.status === "READY").reduce((s, c) => s + (c.quantity ?? 0), 0);
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1">
            <KPI label={t("items.trackedVarieties")} value={items.length} meta={t("listCommon.resourceLinks", { count: itemResources.length })} icon={<BookOpen size={17} />} />
            <KPI label={t("items.totalVolume")} value={t("listCommon.units", { count: totalQty, n: totalQty.toLocaleString() })} meta={t("listCommon.acrossStages")} icon={<Package size={17} />} />
            <KPI label={t("items.harvestedStored")} value={t("listCommon.units", { count: readyQty, n: readyQty.toLocaleString() })} meta={t("listCommon.batchesInStock", { count: readyCount })} icon={<Warehouse size={17} />} />
          </div>
        );
      })()}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <SearchBar
          placeholder={t("listCommon.searchByName", { name: domain.terms.items.toLowerCase() })}
          onSearch={setSearchQuery}
          value={searchQuery}
          delay={300}
          className="flex-1 min-w-48"
        />
        <select
          aria-label={`Filter by ${domain.terms.item.toLowerCase()} status`}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ItemStatus | "ALL")}
          className="input w-full sm:w-44"
        >
          <option value="ALL">{t("items.allStatuses")} ({items.length})</option>
          {domain.statuses.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      <SavedViewsBar
        entity="items"
        currentView={{ filters: { searchQuery, statusFilter } }}
        onApplyView={(v) => {
          const f = v.filters ?? {};
          setSearchQuery(typeof f.searchQuery === "string" ? f.searchQuery : "");
          setStatusFilter(typeof f.statusFilter === "string" ? (f.statusFilter as ItemStatus | "ALL") : "ALL");
        }}
      />

      {/* Table */}
      {isLoading && items.length === 0 ? (
        <SkeletonTable rows={5} cols={5} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Plus size={28} />}
          title={t("items.noItemsYet")}
          description={canManage ? "Add your first item to start allocating it to warehouses." : "Ask an Admin or Manager to add a item."}
          action={canManage ? <button onClick={() => setCreateOpen(true)} className="btn btn-primary"><Plus size={15} /> {t("items.addItem")}</button> : undefined}
        />
      ) : (
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--surface-hover)" }}>
              {bulkSelectMode && (
                <th scope="col" className="px-5 py-3.5">
                  <input 
                    type="checkbox" aria-label={t("items.selectAllItemsOnThis")}
                    checked={selectedItems.size === paginatedData.items.length && paginatedData.items.length > 0}
                    onChange={toggleSelectAll}
                    className="rounded border-[var(--border)] text-[var(--brand-600)] focus:ring-[var(--brand-500)]"
                  />
                </th>
              )}
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.name")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("itemDetail.quantity")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.status")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("nav.resources")}</th>
              {listCustomFields.map((f) => (
                <th key={f._id} scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>
                  {f.name}
                </th>
              ))}
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("salesOrders.created")}</th>
              <th scope="col" className="px-5 py-3.5"><span className="sr-only">{t("common.actions")}</span></th>
            </tr>
          </thead>
          <tbody>
            {paginatedData.items.length === 0 && (
              <tr><td colSpan={bulkSelectMode ? 7 : 6} className="text-center py-10" style={{ color: "var(--text-muted)" }}>{t("items.noItemsMatchYourFilters")}</td></tr>
            )}
            {paginatedData.items.map((c) => {
              const linkedCount = itemResources.filter((cr) => cr.itemId === c._id).length;
              const optimisticUpdate = optimisticUpdates.get(c._id);
              const displayStatus = optimisticUpdate?.status || c.status;
              
              return (
                <tr key={c._id} className="table-row" style={{ borderBottom: "1px solid var(--border-light)" }}>
                  {bulkSelectMode && (
                    <td className="px-5 py-4">
                      <input 
                        type="checkbox" 
                        aria-label={`Select ${c.name}`}
                        checked={selectedItems.has(c._id)}
                        onChange={() => toggleItemSelection(c._id)}
                        className="rounded border-[var(--border)] text-[var(--brand-600)] focus:ring-[var(--brand-500)]"
                      />
                    </td>
                  )}
                  <td className="px-5 py-4 font-medium" style={{ color: "var(--text-primary)" }}>
                    <button onClick={() => navigate(`/items/${c._id}`)} className="text-[var(--text-primary)] font-medium hover:underline">{c.name}</button>
                  </td>
                  <td className="px-5 py-4 tabular-nums" style={{ color: (c.quantity ?? 0) <= 0 ? "var(--status-danger-text)" : "var(--text-secondary)", fontWeight: (c.quantity ?? 0) <= 0 ? 500 : undefined }}>{t("listCommon.units", { count: c.quantity ?? 0, n: (c.quantity ?? 0).toLocaleString() })}</td>
                  <td className="px-5 py-4">
                    <div className="group relative inline-block">
                      <select aria-label={`Status for ${c.name}`} value={displayStatus} onChange={(e) => handleStatusChange(c._id, e.target.value as ItemStatus)}
                        style={{
                          backgroundColor: (STATUS_STYLE[displayStatus] ?? STATUS_STYLE.PLANTED).bg,
                          color: (STATUS_STYLE[displayStatus] ?? STATUS_STYLE.PLANTED).text,
                        }}
                        className={`appearance-none pr-5 pl-2.5 py-1 rounded-full text-xs font-medium border border-transparent cursor-pointer hover:border-current focus:border-current ${
 optimisticUpdate ? 'ring-2 ring-[var(--accent)]' : ''
                        }`}>
                        {domain.statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                        {!domain.statuses.some((s) => s.value === displayStatus) && (
                          <option value={displayStatus}>{getStatusMeta(displayStatus, selectedOrganization?.industry).label}</option>
                        )}
                      </select>
                      <ChevronDown size={11} className="absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" />
                      {optimisticUpdate && <Check size={12} className="absolute -right-2 -top-2 text-[var(--brand-600)]" />}
                    </div>
                  </td>
                  <td className="px-5 py-4">
                    <button
                      onClick={() => setResourcesTarget(c)}
                      className={`text-xs hover:underline ${
 linkedCount > 0
                          ? "text-[var(--accent-text)] font-medium"
                          : "text-[var(--text-muted)]"
                      }`}
                    >
                      {t("listCommon.linked", { count: linkedCount })}
                    </button>
                  </td>
                  {listCustomFields.map((f) => (
                    <td key={f._id} className="px-5 py-4 text-xs text-[var(--text-secondary)]">
                      {formatCustomFieldValue(c.customFields?.[f.key])}
                    </td>
                  ))}
                  <td className="px-5 py-4" style={{ color: "var(--text-muted)" }}>{new Date(c.createdAt).toLocaleDateString()}</td>
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-1 justify-end">
                      <button onClick={() => navigate(`/items/${c._id}`)} className="btn-ghost p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-success-text)] hover:bg-[var(--status-success-bg)] transition-colors" title={t("items.viewDetails")} aria-label={`View ${c.name}`}><Eye size={15} aria-hidden="true" /></button>
                      {canManage && <button onClick={() => setEditTarget(c)} className="btn-ghost p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-info-text)] hover:bg-[var(--status-info-bg)] transition-colors" aria-label={`Edit ${c.name}`}><Pencil size={15} aria-hidden="true" /></button>}
                      {canManage && <button onClick={() => setDeleteTarget(c)} className="btn-ghost p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-danger-text)] hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors" aria-label={`Delete ${c.name}`}><Trash2 size={15} aria-hidden="true" /></button>}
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

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={`Add ${domain.terms.item}`}>
        <ItemForm itemLabel={domain.terms.item} customFieldDefs={customFieldDefs} categories={categories} units={units} parentItems={items} onSubmit={handleCreate} onClose={() => setCreateOpen(false)} />
      </Modal>

      <Modal open={!!editTarget} onClose={() => setEditTarget(null)} title={`Edit ${domain.terms.item}`}>
        {editTarget && (
          <ItemForm
            itemLabel={domain.terms.item}
            customFieldDefs={customFieldDefs}
            categories={categories}
            units={units}
            parentItems={items}
            editingItemId={editTarget._id}
            initial={{
              name: editTarget.name,
              quantity: String(editTarget.quantity),
              sku: editTarget.sku ?? "",
              barcode: editTarget.barcode ?? "",
              category: editTarget.category ?? "",
              categoryId: editTarget.categoryId ?? "",
              parentItemId: editTarget.parentItemId ?? "",
              variantSize: editTarget.variantAttributes?.size ?? "",
              variantColour: editTarget.variantAttributes?.colour ?? "",
              unit: editTarget.unit ?? "",
              baseUnitId: editTarget.baseUnitId ?? "",
              purchaseUnitId: editTarget.purchaseUnitId ?? "",
              salesUnitId: editTarget.salesUnitId ?? "",
              unitCost: editTarget.unitCost !== undefined ? String(editTarget.unitCost) : "",
              customFields: editTarget.customFields,
            }}
            onSubmit={handleEdit}
            onClose={() => setEditTarget(null)}
          />
        )}
      </Modal>

      <Modal open={!!resourcesTarget} onClose={() => setResourcesTarget(null)} title={t("items.manageResources")}>
        {resourcesTarget && (
          <ResourceLinkPanel
            item={resourcesTarget}
            resources={resources}
            itemResources={itemResources}
            onLink={(resourceId, qty) => handleLink(resourcesTarget._id, resourceId, qty)}
            onUnlink={(resourceId) => handleUnlink(resourcesTarget._id, resourceId)}
            canManage={canManage}
          />
        )}
      </Modal>

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={`Import ${domain.terms.items} from CSV`}
        templateFilename="items_template.csv"
        templateCsv={`name,quantity,status,sku,unit\nSample Item A,250,${domain.statuses[0]?.value ?? "PLANTED"},SKU-001,units`}
        expectedColumns={["name", "quantity", "status (optional)", "sku (optional)", "unit (optional)"]}
        parseRow={(cells, headers) => {
          const idx = (k: string) => headers.indexOf(k);
          const name = (idx("name") >= 0 ? cells[idx("name")] : cells[0]) ?? "";
          const qtyRaw = (idx("quantity") >= 0 ? cells[idx("quantity")] : cells[1]) ?? "";
          const statusRaw = (idx("status") >= 0 ? cells[idx("status")] : cells[2])?.toUpperCase();
          const sku = (idx("sku") >= 0 ? cells[idx("sku")] : cells[3]) || undefined;
          const unit = (idx("unit") >= 0 ? cells[idx("unit")] : cells[4]) || undefined;
          const quantity = Number(qtyRaw);
          if (!name.trim()) return { error: "Missing name" };
          if (!Number.isFinite(quantity) || quantity < 0) return { error: "Quantity must be >= 0" };
          const validStatus = domain.statuses.find((s) => s.value === statusRaw)?.value ?? domain.statuses[0]?.value;
          const customFields: Record<string, string | number | boolean | string[]> = {};
          for (const def of customFieldDefs ?? []) {
            const colIdx = headers.indexOf(def.key) >= 0 ? headers.indexOf(def.key) : headers.indexOf(`cf_${def.key}`);
            if (colIdx < 0 || cells[colIdx] === undefined || cells[colIdx] === "") continue;
            const raw = cells[colIdx];
            if (def.fieldType === "number" || def.fieldType === "currency") customFields[def.key] = Number(raw);
            else if (def.fieldType === "boolean") customFields[def.key] = raw.toLowerCase() === "true" || raw.toLowerCase() === "yes" || raw === "1";
            else if (def.fieldType === "multiselect") customFields[def.key] = raw.split(";").map((s) => s.trim()).filter(Boolean);
            else customFields[def.key] = raw;
          }
          return {
            row: {
              name: name.trim(),
              quantity,
              status: validStatus,
              sku,
              unit,
              customFields: Object.keys(customFields).length > 0 ? customFields : undefined,
            },
          };
        }}
        onImport={async (rows) => {
          if (!currentOrgId) throw new Error("No organization selected");
          const res = await bulkImportItems({ organizationId: currentOrgId, rows });
          addToast(t("common.importedCount", { count: res.imported, what: domain.terms.items.toLowerCase() }), "success");
          return res;
        }}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t("items.deleteItem")}
        message={`Delete "${deleteTarget?.name}"? You can undo this for a few seconds afterwards.`}
      />

      <BarcodeScannerModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onSelect={(res) => {
          if (res.kind === "item") navigate(`/items/${res.item._id}`);
          else if (res.kind === "lot" && res.item) navigate(`/items/${res.item._id}`);
          else if (res.kind === "resource") navigate("/resources");
        }}
      />
    </div>
  );
}
