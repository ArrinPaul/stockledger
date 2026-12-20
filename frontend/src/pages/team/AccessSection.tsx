import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Shield, Trash2, Lock } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useData } from "../../contexts/DataContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useToast } from "../../components/Toast";
import { getFriendlyErrorMessage } from "../../utils/errors";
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
  const customRoles = useQuery(
    api.permissions.listCustomRoles,
    currentOrgId ? { organizationId: currentOrgId } : "skip",
  );
  const createCustomRole = useMutation(api.permissions.createCustomRole);
  const deleteCustomRole = useMutation(api.permissions.deleteCustomRole);
  const warehousePerms = useQuery(
    api.permissions.listWarehousePermissions,
    currentOrgId && isAdmin ? { organizationId: currentOrgId } : "skip",
  );
  const setWarehousePerm = useMutation(api.permissions.setWarehousePermission);
  const removeWarehousePerm = useMutation(
    api.permissions.removeWarehousePermission,
  );
  const { addToast } = useToast();
  const [crName, setCrName] = useState("");
  const [crPerms, setCrPerms] = useState(
    "items:write,allocations:write,reports:read",
  );
  const [creatingCr, setCreatingCr] = useState(false);
  const [wpUserId, setWpUserId] = useState("");
  const [wpWarehouseId, setWpWarehouseId] = useState("");
  const [wpCanRead, setWpCanRead] = useState(true);
  const [wpCanWrite, setWpCanWrite] = useState(true);
  const [savingWp, setSavingWp] = useState(false);

  return (
    <div className="space-y-5">
      {isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Custom Roles */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield
                  size={14}
                  style={{ color: "var(--accent)" }}
                  aria-hidden="true"
                />
                <h2 className="text-xs font-semibold text-[var(--text-muted)]">
                  {t("team.customRoles")}
                </h2>
              </div>
              <span className="text-xs text-[var(--text-muted)]">
                {customRoles?.length ?? 0} roles
              </span>
            </div>
            <p className="px-5 py-2.5 text-xs text-[var(--text-muted)] border-b border-[var(--border)]">
              {t("team.customRolesNote")}
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!currentOrgId || !crName.trim()) return;
                const perms = crPerms
                  .split(",")
                  .map((p) => p.trim())
                  .filter(Boolean);
                setCreatingCr(true);
                try {
                  await createCustomRole({
                    organizationId: currentOrgId,
                    name: crName.trim(),
                    permissions: perms,
                  });
                  setCrName("");
                  addToast(t("team.customRoleCreated"), "success");
                } catch (err) {
                  addToast(getFriendlyErrorMessage(err), "error");
                } finally {
                  setCreatingCr(false);
                }
              }}
              className="p-4 border-b border-[var(--border)] flex flex-wrap items-end gap-2"
            >
              <input
                type="text"
                required
                value={crName}
                onChange={(e) => setCrName(e.target.value)}
                placeholder={t("team.roleNameEGFloor")}
                className="input text-xs flex-1 min-w-[130px]"
                aria-label={t("team.customRoleName")}
              />
              <input
                type="text"
                value={crPerms}
                onChange={(e) => setCrPerms(e.target.value)}
                placeholder={t("team.permissionsCommaSeparated")}
                className="input text-xs flex-1 min-w-[160px]"
                aria-label={t("team.customRolePermissions")}
              />
              <Button type="submit" variant="secondary" loading={creatingCr}>
                {t("team.addRole")}
              </Button>
            </form>
            {customRoles && customRoles.length > 0 && (
              <div className="divide-y divide-[var(--border)]">
                {customRoles.map((role) => (
                  <div
                    key={role._id}
                    className="px-5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-medium text-[var(--text-primary)]">
                        {role.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {role.permissions.join(", ") || "No permissions"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        deleteCustomRole({ id: role._id })
                          .then(() =>
                            addToast(t("team.customRoleDeleted"), "info"),
                          )
                          .catch((err) =>
                            addToast(getFriendlyErrorMessage(err), "error"),
                          )
                      }
                      className="text-[var(--status-danger-text)] hover:underline flex items-center gap-1"
                    >
                      <Trash2 size={12} /> {t("warehouses.remove")}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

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
                {warehousePerms?.length ?? 0} overrides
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
                {(members ?? []).map((m) => (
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
                  checked={wpCanRead}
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
            {warehousePerms && warehousePerms.length > 0 && (
              <div className="divide-y divide-[var(--border)]">
                {warehousePerms.map((wp) => {
                  const u = members?.find((m) => m._id === wp.userId);
                  const w = warehouses.find((wh) => wh._id === wp.warehouseId);
                  return (
                    <div
                      key={wp._id}
                      className="px-5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-medium text-[var(--text-primary)]">
                          {u?.name || u?.email || "User"}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {" "}
                          → {w?.name || "Warehouse"}{" "}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          ({wp.canRead ? "R" : "-"}
                          {wp.canWrite ? "W" : "-"})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          currentOrgId &&
                          removeWarehousePerm({
                            organizationId: currentOrgId,
                            userId: wp.userId,
                            warehouseId: wp.warehouseId,
                          })
                            .then(() =>
                              addToast(t("team.overrideRemoved"), "info"),
                            )
                            .catch((err) =>
                              addToast(getFriendlyErrorMessage(err), "error"),
                            )
                        }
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
    </div>
  );
}
