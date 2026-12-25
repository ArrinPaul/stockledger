import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Pencil, SlidersHorizontal, Trash2 } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useToast } from "../../components/Toast";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { Button } from "../../components/ui";
import ConfirmDialog from "../../components/ConfirmDialog";
import RenameForm from "./RenameForm";

export default function UnitsSection() {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const { isAdmin } = usePermissions();
  const units = useQuery(
    api.units.listUnits,
    currentOrgId ? { organizationId: currentOrgId } : "skip",
  );
  const createUnit = useMutation(api.units.createUnit);
  const deleteUnit = useMutation(api.units.deleteUnit);
  const renameUnit = useMutation(api.units.renameUnit);
  const { addToast } = useToast();
  const [editing, setEditing] = useState<Id<"unitDefinitions">>();
  const [removing, setRemoving] = useState<{ _id: Id<"unitDefinitions">; name: string }>();
  const [unitName, setUnitName] = useState("");
  const [unitSymbol, setUnitSymbol] = useState("");
  const [unitBaseSymbol, setUnitBaseSymbol] = useState("");
  const [unitFactor, setUnitFactor] = useState("1");
  const [creatingUnit, setCreatingUnit] = useState(false);

  return (
    <div className="space-y-5">
      <div className="card overflow-hidden">
        <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal
              size={14}
              style={{ color: "var(--accent)" }}
              aria-hidden="true"
            />
            <h2 className="text-xs font-semibold text-[var(--text-muted)]">
              {t("team.unitsOfMeasure")}
            </h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            {t("team.unitCount", { count: units?.length ?? 0 })}
          </span>
        </div>
        {isAdmin && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                !currentOrgId ||
                !unitName.trim() ||
                !unitSymbol.trim() ||
                !unitBaseSymbol.trim()
              )
                return;
              const factor = Number(unitFactor);
              if (!Number.isFinite(factor) || factor <= 0) {
                addToast(t("team.conversionFactorMustBeGreater"), "error");
                return;
              }
              setCreatingUnit(true);
              try {
                await createUnit({
                  organizationId: currentOrgId,
                  name: unitName.trim(),
                  symbol: unitSymbol.trim(),
                  baseUnitSymbol: unitBaseSymbol.trim(),
                  conversionFactor: factor,
                });
                setUnitName("");
                setUnitSymbol("");
                setUnitBaseSymbol("");
                setUnitFactor("1");
                addToast(t("team.unitCreated"), "success");
              } catch (err) {
                addToast(getFriendlyErrorMessage(err), "error");
              } finally {
                setCreatingUnit(false);
              }
            }}
            className="p-4 border-b border-[var(--border)] flex flex-wrap items-end gap-2.5"
          >
            <input
              type="text"
              required
              value={unitName}
              maxLength={60}
              onChange={(e) => setUnitName(e.target.value)}
              placeholder={t("team.nameEGTonne")}
              className="input text-xs w-36"
              aria-label={t("team.unitName")}
            />
            <input
              type="text"
              required
              value={unitSymbol}
              maxLength={12}
              onChange={(e) => setUnitSymbol(e.target.value)}
              placeholder={t("team.symbolEGT")}
              className="input text-xs w-28"
              aria-label={t("team.unitSymbol")}
            />
            <input
              type="text"
              required
              value={unitBaseSymbol}
              maxLength={12}
              onChange={(e) => setUnitBaseSymbol(e.target.value)}
              placeholder={t("team.baseSymbolEGKg")}
              className="input text-xs w-32"
              aria-label={t("team.baseUnitSymbol")}
            />
            <input
              type="number"
              step="any"
              min="0.000000001"
              max="1000000000"
              required
              value={unitFactor}
              onChange={(e) => setUnitFactor(e.target.value)}
              placeholder={t("team.factorEG1000")}
              className="input text-xs w-28"
              aria-label={t("team.conversionFactor")}
            />
            <Button type="submit" variant="secondary" loading={creatingUnit}>
              {t("team.addUnit")}
            </Button>
          </form>
        )}
        {units && units.length > 0 && (
          <div className="divide-y divide-[var(--border)]">
            {units.map((u) => editing === u._id ? (
              <RenameForm
                key={u._id}
                name={u.name}
                maxLength={60}
                onSave={(name) => renameUnit({ id: u._id, name })}
                onDone={() => setEditing(undefined)}
              />
            ) : (
              <div
                key={u._id}
                className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-medium text-[var(--text-primary)] [overflow-wrap:anywhere]">
                    {u.name} ({u.symbol})
                  </span>
                  <span className="text-[var(--text-muted)]">
                    1 {u.symbol} = {u.conversionFactor} {u.baseUnitSymbol}
                  </span>
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditing(u._id)}
                      aria-label={`${t("team.rename")}: ${u.name}`}
                      className="text-[var(--text-secondary)] hover:underline flex items-center gap-1"
                    >
                      <Pencil size={12} aria-hidden="true" /> {t("team.rename")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRemoving(u)}
                      aria-label={`${t("warehouses.remove")}: ${u.name}`}
                      className="text-[var(--status-danger-text)] hover:underline flex items-center gap-1"
                    >
                      <Trash2 size={12} aria-hidden="true" /> {t("warehouses.remove")}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={removing !== undefined}
        title={t("team.removeNamed", { name: removing?.name ?? "" })}
        message={t("team.removeUnitBody")}
        confirmLabel={t("warehouses.remove")}
        onClose={() => setRemoving(undefined)}
        onConfirm={() => {
          if (!removing) return;
          setRemoving(undefined);
          deleteUnit({ id: removing._id })
            .then(() => addToast(t("team.unitRemoved"), "info"))
            .catch((err) => addToast(getFriendlyErrorMessage(err), "error"));
        }}
      />
    </div>
  );
}
