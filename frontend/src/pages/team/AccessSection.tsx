import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Trash2, Lock } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useData } from "../../contexts/DataContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useToast } from "../../components/Toast";
import { getFriendlyErrorMessage } from "../../utils/errors";
import ConfirmDialog from "../../components/ConfirmDialog";
import { Button } from "../../components/ui";

export default function AccessSection() {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const { warehouses } = useData();
  const { isAdmin } = usePermissions();
  const members = useQuery(
    api.users.listUsers,
    currentOrgId ? { organizationId: currentOrgId } : "skip",
  );
  const warehousePerms = useQuery(
    api.permissions.listWarehousePermissions,
    currentOrgId && isAdmin ? { organizationId: currentOrgId } : "skip",
  );
  const setWarehousePerm = useMutation(api.permissions.setWarehousePermission);
  const removeWarehousePerm = useMutation(
    api.permissions.removeWarehousePermission,
  );
  const { addToast } = useToast();
  const [wpUserId, setWpUserId] = useState("");
  const [wpWarehouseId, setWpWarehouseId] = useState("");
  const [wpCanRead, setWpCanRead] = useState(true);
  const [wpCanWrite, setWpCanWrite] = useState(true);
  const [savingWp, setSavingWp] = useState(false);
  const [lastLimit, setLastLimit] = useState<NonNullable<typeof warehousePerms>[number] | null>(null);
  const nameOf = (userId: string) => {
    const u = members?.find((m) => m._id === userId);
    return u?.name || u?.email || t("team.formerMember");
  };

  async function removeLimit(wp: NonNullable<typeof warehousePerms>[number], openAll = false) {
    if (!currentOrgId) return;
    if (!openAll && warehousePerms?.filter((x) => x.userId === wp.userId).length === 1) {
      setLastLimit(wp);
      return;
    }
    setLastLimit(null);
    try {
      await removeWarehousePerm({ organizationId: currentOrgId, userId: wp.userId, warehouseId: wp.warehouseId, openAll });
      addToast(t("team.overrideRemoved"), "info");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  return (
    <div className="space-y-5">
      {isAdmin && (
        <div className="grid grid-cols-1 gap-4">
          {/* Per-Warehouse Permissions */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock
                  size={14}
                  style={{ color: "var(--accent)" }}
                  aria-hidden="true"
                />
                <h2 className="text-xs font-semibold text-[var(--text-muted)]">
                  {t("team.warehousePermissions")}
                </h2>
              </div>
              <span className="text-xs text-[var(--text-muted)]">
                {t("team.limitCount", { count: warehousePerms?.length ?? 0 })}
              </span>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!currentOrgId || !wpUserId || !wpWarehouseId) return;
                setSavingWp(true);
                try {
                  await setWarehousePerm({
                    organizationId: currentOrgId,
                    userId: wpUserId as Id<"users">,
                    warehouseId: wpWarehouseId as Id<"warehouses">,
                    canRead: wpCanRead,
                    canWrite: wpCanWrite,
                  });
                  addToast(t("team.warehousePermissionSaved"), "success");
                } catch (err) {
                  addToast(getFriendlyErrorMessage(err), "error");
                } finally {
                  setSavingWp(false);
                }
              }}
              className="p-4 border-b border-[var(--border)] flex flex-wrap items-center gap-2"
            >
              <select
                required
                value={wpUserId}
                onChange={(e) => setWpUserId(e.target.value)}
                className="input text-xs flex-1 min-w-[130px]"
                aria-label={t("team.userForWarehousePermission")}
              >
                <option value="">{t("team.selectTeammate")}</option>
                {(members ?? []).filter((m) => m.role !== "ADMIN").map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.name || m.email}
                  </option>
                ))}
              </select>
              <select
                required
                value={wpWarehouseId}
                onChange={(e) => setWpWarehouseId(e.target.value)}
                className="input text-xs flex-1 min-w-[130px]"
                aria-label={t("team.warehouseForPermission")}
              >
                <option value="">{t("team.selectWarehouse")}</option>
                {warehouses.map((w) => (
                  <option key={w._id} value={w._id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={wpCanRead || wpCanWrite}
                  disabled={wpCanWrite}
                  onChange={(e) => setWpCanRead(e.target.checked)}
                />{" "}
                {t("team.read")}
              </label>
              <label className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={wpCanWrite}
                  onChange={(e) => setWpCanWrite(e.target.checked)}
                />{" "}
                {t("team.write")}
              </label>
              <Button type="submit" variant="secondary" loading={savingWp}>
                {t("common.save")}
              </Button>
            </form>
            <p className="px-5 py-2.5 text-xs text-[var(--text-muted)]">{t("team.accessHelp")}</p>
            {warehousePerms && warehousePerms.length > 0 && (
              <div className="divide-y divide-[var(--border)]">
                {warehousePerms.map((wp) => {
                  const w = warehouses.find((wh) => wh._id === wp.warehouseId);
                  return (
                    <div
                      key={wp._id}
                      className="px-5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 break-words">
                        <span className="font-medium text-[var(--text-primary)]">
                          {nameOf(wp.userId)}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {" "}
                          → {w?.name || t("team.deletedWarehouse")}{" "}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          ({wp.canRead ? "R" : "-"}
                          {wp.canWrite ? "W" : "-"})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeLimit(wp)}
                        className="text-[var(--status-danger-text)] hover:underline flex items-center gap-1"
                      >
                        <Trash2 size={12} /> {t("warehouses.remove")}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
      <ConfirmDialog
        open={lastLimit !== null}
        onClose={() => setLastLimit(null)}
        onConfirm={() => lastLimit && void removeLimit(lastLimit, true)}
        title={t("team.lastLimitTitle", { name: lastLimit ? nameOf(lastLimit.userId) : "" })}
        message={t("team.lastLimitMessage")}
        confirmLabel={t("team.lastLimitConfirm")}
      />
    </div>
  );
}
