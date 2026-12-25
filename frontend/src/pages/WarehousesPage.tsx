import i18n from "../i18n";
import type { CsvColumn } from "../utils/csv";
import { csvValue } from "../utils/exportUtils";
import { formatDate } from "../utils/formatDate";
import { useTranslation } from "react-i18next";
import { useState, useMemo, lazy, Suspense, useId } from "react";
import { Plus, Pencil, Trash2, MapPin, Package, Download, Upload, CheckSquare, BarChart3, List, Warehouse as WarehouseIcon, Gauge, Layers } from "lucide-react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { changedFields } from "../utils/changes";
import { getFriendlyErrorMessage } from "../utils/errors";
import { exportToExcel, exportToCsv } from "../utils/exportUtils";
import { useData } from "../contexts/DataContext";
import { useOrganization } from "../contexts/OrganizationContext";
import { getDomainConfig } from "../config/domain";
import { useToast } from "../components/Toast";
import { validateStringLength, validateNumberRange } from "../utils/security";
import Modal from "../components/Modal";
import CsvImportModal from "../components/CsvImportModal";
import { usePageShortcut } from "../hooks/useAccessibility";
import { useDeferredDelete } from "../hooks/useDeferredDelete";
import ConfirmDialog from "../components/ConfirmDialog";
import { SavedViewsBar } from "../components/SavedViewsBar";
import SearchBar from "../components/SearchBar";
import Pagination from "../components/Pagination";
import EmptyState from "../components/EmptyState";
import { SkeletonTable, SkeletonBlock } from "../components/Skeleton";
import { PageHeader, Button, ProgressMeter, Input, Tabs, KPI, ActionMenu, ActionMenuItem } from "../components/ui";
import { usePagination } from "../hooks/usePagination";
import { usePermissions } from "../hooks/usePermissions";
import { CustomFieldsInput } from "../components/CustomFieldsInput";
import { formatCustomFieldValue, useCustomFieldsForEntity } from "../hooks/useCustomFields";
import type { Warehouse, CustomFieldDef, CustomFieldValue } from "../types";

const WarehouseHeatmap = lazy(() => import("../components/WarehouseHeatmap"));

type FormData = { name: string; location: string; totalCapacity: string; customFields?: Record<string, CustomFieldValue> };

function WarehouseForm({ initial, customFieldDefs, onSubmit, onClose }: {
  initial?: Partial<FormData>;
  customFieldDefs?: CustomFieldDef[];
  onSubmit: (d: FormData) => Promise<void> | void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const uid = useId();
  const [form, setForm] = useState<FormData>({
    name: initial?.name ?? "",
    location: initial?.location ?? "",
    totalCapacity: initial?.totalCapacity ?? "",
    customFields: initial?.customFields ?? {},
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const set = (k: keyof FormData, v: string) => {
    setForm((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors(prev => ({ ...prev, [k]: "" }));
  };

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};
    const nameValid = validateStringLength(form.name, 1, 100, "Warehouse name");
    if (!nameValid.valid) newErrors.name = nameValid.error!;
    const locValid = validateStringLength(form.location, 1, 200, "Location");
    if (!locValid.valid) newErrors.location = locValid.error!;
    const capValid = validateNumberRange(Number(form.totalCapacity), 1, 1_000_000_000, "Total capacity");
    if (!capValid.valid) newErrors.totalCapacity = capValid.error!;
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    setIsSubmitting(true);
    try { await onSubmit(form); } finally { setIsSubmitting(false); }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Input
        id={`${uid}-f1`}
        label={t("allocationDetail.name")}
        required
        value={form.name}
        onChange={(e) => set("name", e.target.value)}
        error={errors.name}
        placeholder={t("warehouses.eGNorthGrainSilo")}
      />
      <Input
        id={`${uid}-f2`}
        label={t("allocationDetail.location")}
        required
        value={form.location}
        onChange={(e) => set("location", e.target.value)}
        error={errors.location}
        placeholder={t("warehouses.eGSector4North")}
      />
      <Input
        id={`${uid}-f3`}
        label={t("warehouses.totalCapacityUnits")}
        required
        type="number"
        min={1}
        value={form.totalCapacity}
        onChange={(e) => set("totalCapacity", e.target.value)}
        error={errors.totalCapacity}
        placeholder={t("warehouses.eG1200")}
      />
      <CustomFieldsInput
        defs={customFieldDefs ?? []}
        values={form.customFields ?? {}}
        onChange={(next) => setForm((p) => ({ ...p, customFields: next }))}
      />
      <div className="flex justify-end gap-2 pt-3">
        <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
        <Button type="submit" variant="primary" loading={isSubmitting}>{t("warehouses.saveWarehouse")}</Button>
      </div>
    </form>
  );
}

function WarehouseBinsModal({
  warehouse,
  canManage,
  onClose,
}: {
  warehouse: Warehouse;
  canManage: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { addToast } = useToast();
  const bins = useQuery(api.storageBins.listBinsByWarehouse, {
    warehouseId: warehouse._id as Id<"warehouses">,
  });
  const createBin = useMutation(api.storageBins.createBin);
  const deleteBin = useMutation(api.storageBins.deleteBin);
  const [code, setCode] = useState("");
  const [zone, setZone] = useState("");
  const [capacity, setCapacity] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setSaving(true);
    try {
      await createBin({
        warehouseId: warehouse._id as Id<"warehouses">,
        code: code.trim(),
        zone: zone.trim() || undefined,
        capacity: capacity.trim() ? Number(capacity) : undefined,
      });
      addToast(t("warehouses.storageBinAdded"), "success");
      setCode("");
      setZone("");
      setCapacity("");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input required maxLength={40} aria-label={t("warehouses.binCodeEGA")} value={code} onChange={(e) => setCode(e.target.value)} className="input" placeholder={t("warehouses.binCodeEGA")} />
          <input maxLength={80} aria-label={t("warehouses.zoneEGCold")} value={zone} onChange={(e) => setZone(e.target.value)} className="input" placeholder={t("warehouses.zoneEGCold")} />
          <div className="flex gap-2">
            <input type="number" min={1} aria-label={t("warehouses.cap")} value={capacity} onChange={(e) => setCapacity(e.target.value)} className="input" placeholder={t("warehouses.cap")} />
            <Button type="submit" variant="primary" disabled={saving || !code.trim()}>{t("resources.add")}</Button>
          </div>
        </form>
      )}
      <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-md max-h-64 overflow-y-auto">
        {!bins ? (
          <p className="p-4 text-xs text-[var(--text-muted)]">{t("warehouses.loadingBins")}</p>
        ) : bins.length === 0 ? (
          <p className="p-4 text-xs text-[var(--text-muted)]">{t("warehouses.noBinsZonesDefinedFor")} {warehouse.name}.</p>
        ) : (
          bins.map((b) => (
            <div key={b._id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <span className="font-mono font-semibold text-[var(--text-primary)]">{b.code}</span>
                {b.zone && <span className="ml-2 text-[var(--text-secondary)]">· {b.zone}</span>}
                {b.capacity !== undefined && <span className="ml-2 text-[var(--text-muted)]">({t("warehouses.binCapacity", { count: b.capacity })})</span>}
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => deleteBin({ id: b._id }).then(() => addToast(t("warehouses.binDeleted"), "info")).catch((e) => addToast(getFriendlyErrorMessage(e), "error"))}
                  aria-label={`${t("warehouses.remove")}: ${b.code}`}
                  className="shrink-0 text-[var(--status-danger-text)] hover:underline"
                >
                  {t("warehouses.remove")}
                </button>
              )}
            </div>
          ))
        )}
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className="btn btn-secondary">{t("common.close")}</button>
      </div>
    </div>
  );
}

export default function WarehousesPage() {
  const { t } = useTranslation();
  const { warehouses: allWarehouses, createWarehouse, updateWarehouse, deleteWarehouse, isLoading } = useData();
  const { hidden, deleteWithUndo } = useDeferredDelete();
  const warehouses = useMemo(() => allWarehouses.filter((w) => !hidden.has(w._id)), [allWarehouses, hidden]);
  const { currentOrgId, selectedOrganization } = useOrganization();
  const domain = getDomainConfig(selectedOrganization?.industry, selectedOrganization?.customDomainConfig);
  const bulkImportWarehouses = useMutation(api.imports.bulkImportWarehouses);
  const { canManage } = usePermissions();
  const { addToast } = useToast();
  const [searchQuery, setSearchQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  usePageShortcut("n", () => setCreateOpen(true), canManage);
  const [importOpen, setImportOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Warehouse | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Warehouse | null>(null);
  const [binsTarget, setBinsTarget] = useState<Warehouse | null>(null);
  const [bulkSelectMode, setBulkSelectMode] = useState(false);
  const [selectedWarehouses, setSelectedWarehouses] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"list" | "heatmap">("list");
  const customFieldDefs = useCustomFieldsForEntity("warehouse");
  const listCustomFields = useMemo(() => customFieldDefs.filter((f) => f.showInList), [customFieldDefs]);

  // Memoize filtered data to avoid recalculation on every render
  const filtered = useMemo(() => {
    if (!searchQuery) return warehouses;
    const query = searchQuery.toLowerCase();
    return warehouses.filter((w) =>
      (w.name ?? "").toLowerCase().includes(query) ||
      (w.location ?? "").toLowerCase().includes(query)
    );
  }, [warehouses, searchQuery]);

  // Pagination
  const {
    paginatedData,
    currentPage,
    itemsPerPage,
    setPage,
    setItemsPerPage,
  } = usePagination(filtered, { initialPage: 1, itemsPerPage: 10, resetKey: searchQuery });

  async function handleCreate(form: FormData) {
    const cap = Number(form.totalCapacity);
    if (cap <= 0) { addToast(t("warehouses.capacityMustBe0"), "error"); return; }
    const err = await createWarehouse({
      name: form.name.trim(),
      location: form.location.trim(),
      totalCapacity: cap,
      customFields: form.customFields && Object.keys(form.customFields).length > 0 ? form.customFields : undefined,
    });
    if (err) { addToast(err, "error"); return; }
    addToast(t("warehouses.warehouseCreated"), "success");
    setCreateOpen(false);
  }

  async function handleEdit(form: FormData) {
    if (!editTarget) return;
    const cap = Number(form.totalCapacity);
    if (cap <= 0) { addToast(t("warehouses.capacityMustBe0"), "error"); return; }
    if (cap < editTarget.usedCapacity) { addToast(t("warehouses.capacityBelowUsage", { used: editTarget.usedCapacity }), "error"); return; }
    const err = await updateWarehouse(editTarget._id, changedFields({ ...editTarget, customFields: editTarget.customFields ?? {} }, {
      name: form.name.trim(),
      location: form.location.trim(),
      totalCapacity: cap,
      customFields: form.customFields ?? {},
    }) as Parameters<typeof updateWarehouse>[1]);
    if (err) { addToast(err, "error"); return; }
    addToast(t("warehouses.warehouseUpdated"), "success");
    setEditTarget(null);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    deleteWithUndo({ ids: [deleteTarget._id], run: deleteWarehouse, check: (id) => deleteWarehouse(id, true) });
  }

  // Bulk operations
  function toggleSelection(id: string) {
    setSelectedWarehouses(prev => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id); else s.add(id);
      return s;
    });
  }

  function toggleSelectAll() {
    if (selectedWarehouses.size === paginatedData.items.length) {
      setSelectedWarehouses(new Set());
    } else {
      setSelectedWarehouses(new Set(paginatedData.items.map(w => w._id)));
    }
  }

  async function handleBulkDelete() {
    deleteWithUndo({ ids: [...selectedWarehouses], run: deleteWarehouse, check: (id) => deleteWarehouse(id, true) });
    setSelectedWarehouses(new Set());
    setBulkSelectMode(false);
  }

  // CSV Export
  const importColumns: CsvColumn[] = [
    { key: "name", label: t("csv.name"), required: true },
    { key: "location", label: t("csv.location"), required: true },
    { key: "totalCapacity", label: t("csv.capacity"), aliases: ["capacity"], required: true },
  ];

  /** Headings and values the import on this page can read back. */
  function exportTable() {
    return {
      headers: [...importColumns.map((c) => c.label), t("csv.used"), t("csv.utilization"), t("csv.created"), ...listCustomFields.map((f) => f.name)],
      rows: filtered.map((w) => [
        w.name,
        w.location,
        w.totalCapacity,
        w.usedCapacity,
        w.totalCapacity > 0 ? Math.round((w.usedCapacity / w.totalCapacity) * 100) : 0,
        formatDate(w.createdAt),
        ...listCustomFields.map((f) => csvValue(w.customFields?.[f.key])),
      ]),
    };
  }

  function handleExport() {
    const { headers, rows } = exportTable();
    exportToCsv(headers, rows, `warehouses_${new Date().toISOString().split("T")[0]}.csv`);
    addToast(t("warehouses.warehousesExportedToCsv"), "success");
  }

  function handleExportExcel() {
    const { headers, rows } = exportTable();
    exportToExcel(headers, rows, `warehouses_${new Date().toISOString().split("T")[0]}`);
    addToast(t("warehouses.warehousesExportedToExcel"), "success");
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("nav.warehouses")}
        description={`${t("listCommon.shownOf", { shown: filtered.length, total: warehouses.length, name: domain.terms.warehouses.toLowerCase() })}${bulkSelectMode && selectedWarehouses.size > 0 ? ` — ${t("listCommon.selected", { count: selectedWarehouses.size })}` : ""}`}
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
                  onClick={() => { setBulkSelectMode(!bulkSelectMode); setSelectedWarehouses(new Set()); }}
                >
                  <CheckSquare size={14} aria-hidden="true" />
                  {bulkSelectMode ? t("listCommon.cancelSelection") : t("listCommon.bulkSelect")}
                </Button>
                <Button variant="primary" onClick={() => setCreateOpen(true)}>
                  <Plus size={14} aria-hidden="true" />
                  {t("warehouses.addWarehouse")}
                </Button>
              </>
            )}
          </>
        }
      />

      {/* Summary Strip */}
      {warehouses.length > 0 && (() => {
        const totalCap = warehouses.reduce((s, w) => s + w.totalCapacity, 0);
        const totalUsed = warehouses.reduce((s, w) => s + w.usedCapacity, 0);
        const utilPct = totalCap > 0 ? Math.round((totalUsed / totalCap) * 100) : 0;
        const nearFull = warehouses.filter((w) => w.totalCapacity > 0 && (w.usedCapacity / w.totalCapacity) >= 0.85).length;
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1">
            <KPI label={t("warehouses.activeFacilities")} value={warehouses.length} meta={t("listCommon.aboveLoad", { count: nearFull })} icon={<WarehouseIcon size={17} />} />
            <KPI label={t("warehouses.combinedCapacity")} value={t("listCommon.units", { n: totalCap.toLocaleString() })} meta={t("listCommon.unitsFree", { n: (totalCap - totalUsed).toLocaleString() })} icon={<Package size={17} />} />
            <KPI label={t("warehouses.networkUtilization")} value={`${utilPct}%`} meta={t("listCommon.unitsStored", { n: totalUsed.toLocaleString() })} icon={<Gauge size={17} />} />
          </div>
        );
      })()}

      {/* Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <SearchBar
            placeholder={t("warehouses.searchWarehousesByNameOr")}
            onSearch={setSearchQuery}
            value={searchQuery}
            delay={300}
          />
        </div>
          <Tabs
            ariaLabel={t("ui.warehouseView")}
            value={viewMode}
            onChange={setViewMode}
            items={[
              { id: "list", get label() { return i18n.t("warehouses.list"); }, icon: <List size={14} aria-hidden="true" /> },
              { id: "heatmap", get label() { return i18n.t("warehouses.heatmap"); }, icon: <BarChart3 size={14} aria-hidden="true" /> },
            ]}
          />
      </div>

      <SavedViewsBar
        entity="warehouses"
        currentView={{ filters: { searchQuery } }}
        onApplyView={(v) => {
          const f = v.filters ?? {};
          setSearchQuery(typeof f.searchQuery === "string" ? f.searchQuery : "");
        }}
      />

      {bulkSelectMode && selectedWarehouses.size > 0 && (
        <div className="card px-4 py-3 flex items-center justify-between" style={{ background: "var(--accent-subtle)" }}>
          <span className="text-xs font-medium" style={{ color: "var(--accent-text)" }}>
            {t("listCommon.selected", { count: selectedWarehouses.size })}
          </span>
          <Button variant="danger" size="sm" onClick={handleBulkDelete}>
            {t("warehouses.deleteSelected")}
          </Button>
        </div>
      )}

      {/* Table */}
      {/* Heatmap View */}
      {viewMode === "heatmap" && (
        <div className="card p-6">
          <Suspense fallback={<SkeletonBlock height={220} label={t("warehouses.loadingHeatmap")} />}>
            <WarehouseHeatmap onWarehouseClick={(id) => {
              const wh = warehouses.find(w => w._id === id);
              if (wh && canManage) setEditTarget(wh);
            }} />
          </Suspense>
        </div>
      )}

      {/* Table View */}
      {viewMode === "list" && isLoading && warehouses.length === 0 && <SkeletonTable rows={5} cols={4} />}
      {viewMode === "list" && !isLoading && warehouses.length === 0 && (
        <EmptyState
          icon={<Package size={28} />}
          title={t("warehouses.noWarehousesYet")}
          description={canManage ? "Add your first warehouse to start tracking capacity." : "Ask an Admin or Manager to add a warehouse."}
          action={canManage ? <button onClick={() => setCreateOpen(true)} className="btn btn-primary"><Plus size={15} /> {t("warehouses.addWarehouse")}</button> : undefined}
        />
      )}
      {viewMode === "list" && warehouses.length > 0 && (
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--surface-hover)" }}>
              {bulkSelectMode && (
                <th scope="col" className="px-5 py-3.5">
                  <input type="checkbox" aria-label={t("warehouses.selectAllWarehousesOnThis")}
                    checked={selectedWarehouses.size === paginatedData.items.length && paginatedData.items.length > 0}
                    onChange={toggleSelectAll}
                    className="rounded" style={{ accentColor: "var(--brand-600)" }} />
                </th>
              )}
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.name")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold " style={{ color: "var(--text-muted)" }}>{t("allocationDetail.location")}</th>
              <th scope="col" className="text-left px-5 py-3.5 text-[12px] font-semibold w-64" style={{ color: "var(--text-muted)" }}>{t("warehouses.capacity")}</th>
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
              <tr><td colSpan={bulkSelectMode ? 6 : 5} className="text-center py-12 text-sm" style={{ color: "var(--text-muted)" }}>{t("warehouses.noWarehousesMatchYourSearch")}</td></tr>
            )}
            {paginatedData.items.map((w) => (
              <tr key={w._id} className="table-row" style={{ borderBottom: "1px solid var(--border-light)" }}>
                {bulkSelectMode && (
                  <td className="px-5 py-4">
                    <input type="checkbox" aria-label={t("listCommon.selectName", { name: w.name })} checked={selectedWarehouses.has(w._id)} onChange={() => toggleSelection(w._id)}
                      className="rounded" style={{ accentColor: "var(--brand-600)" }} />
                  </td>
                )}
                <td className="px-5 py-4 font-medium flex items-center gap-2.5" style={{ color: "var(--text-primary)" }}>
                  {w.name}
                </td>
                <td className="px-5 py-4 text-[13px]" style={{ color: "var(--text-secondary)" }}>
                  <span className="flex items-center gap-1.5"><MapPin size={13} style={{ color: "var(--text-muted)" }} />{w.location ?? "—"}</span>
                </td>
                <td className="px-5 py-4 w-64">
                  <ProgressMeter value={w.usedCapacity} max={w.totalCapacity} />
                </td>
                {listCustomFields.map((f) => (
                  <td key={f._id} className="px-5 py-4 text-[13px] text-[var(--text-secondary)]">
                    {formatCustomFieldValue(w.customFields?.[f.key])}
                  </td>
                ))}
                <td className="px-5 py-4 text-[13px]" style={{ color: "var(--text-muted)" }}>{formatDate(w.createdAt)}</td>
                <td className="px-5 py-4">
                  <div className="flex items-center gap-0.5 justify-end">
                    <button onClick={() => setBinsTarget(w)} className="btn-ghost p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-success-text)] hover:bg-[var(--status-success-bg)] transition-colors" aria-label={t("warehouses.binsFor", { name: w.name })} title={t("warehouses.zonesBins")}><Layers size={15} aria-hidden="true" /></button>
                    {canManage && <button onClick={() => setEditTarget(w)} className="btn-ghost p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-info-text)] hover:bg-[var(--status-info-bg)] transition-colors" aria-label={t("listCommon.editName", { name: w.name })}><Pencil size={15} aria-hidden="true" /></button>}
                    {canManage && <button onClick={() => setDeleteTarget(w)} className="btn-ghost p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-danger-text)] hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors" aria-label={t("listCommon.deleteName", { name: w.name })}><Trash2 size={15} aria-hidden="true" /></button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>

        {/* Pagination */}
        {paginatedData.totalPages > 0 && (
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

      {/* Modals */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t("warehouses.addWarehouse")}>
        <WarehouseForm customFieldDefs={customFieldDefs} onSubmit={handleCreate} onClose={() => setCreateOpen(false)} />
      </Modal>

      <Modal open={!!editTarget} onClose={() => setEditTarget(null)} title={t("warehouses.editWarehouse")}>
        {editTarget && (
          <WarehouseForm
            initial={{ name: editTarget.name, location: editTarget.location, totalCapacity: String(editTarget.totalCapacity), customFields: editTarget.customFields }}
            customFieldDefs={customFieldDefs}
            onSubmit={handleEdit}
            onClose={() => setEditTarget(null)}
          />
        )}
      </Modal>

      <CsvImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={t("warehouses.importWarehousesFromCsv")}
        templateFilename="warehouses_template.csv"
        templateCsv={`${importColumns.map((c) => c.label).join(",")}\nCentral Hub,Zone A,1500\nNorth Depot,Highway 4,800`}
        columns={importColumns}
        parseRow={(get, num) => {
          const name = get("name");
          if (!name) return t("csv.nameMissing");
          if (!get("location")) return t("csv.locationMissing");
          const totalCapacity = num("totalCapacity");
          if (!(totalCapacity > 0)) return t("csv.notNumber", { name: t("csv.capacity") });
          return { name, location: get("location"), totalCapacity };
        }}
        onImport={async (rows) => {
          if (!currentOrgId) throw new Error("No organization selected");
          const res = await bulkImportWarehouses({ organizationId: currentOrgId, rows });
          addToast(t("warehouses.importedCount", { count: res.imported }), "success");
          return res;
        }}
      />

      <Modal open={!!binsTarget} onClose={() => setBinsTarget(null)} title={t("warehouses.binsOf", { name: binsTarget?.name ?? "" })}>
        {binsTarget && (
          <WarehouseBinsModal warehouse={binsTarget} canManage={canManage} onClose={() => setBinsTarget(null)} />
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t("warehouses.deleteWarehouse")}
        message={`Delete "${deleteTarget?.name}"? You can undo this for a few seconds afterwards.`}
      />
    </div>
  );
}
