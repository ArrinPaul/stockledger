import { useTranslation } from "react-i18next";
import { formatDate } from "../../utils/formatDate";
import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { Users, UserPlus, Shield } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useToast } from "../../components/Toast";
import ConfirmDialog from "../../components/ConfirmDialog";
import EmptyState from "../../components/EmptyState";
import { SkeletonTable } from "../../components/Skeleton";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { Button } from "../../components/ui";
import type { Role } from "../../types";
import { ROLES, ROLE_HELP } from "./shared";

export default function MembersSection() {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const { isAdmin } = usePermissions();
  const me = useQuery(api.auth.getCurrentUser);
  const members = useQuery(
    api.users.listUsers,
    currentOrgId ? { organizationId: currentOrgId } : "skip",
  );
  const updateRole = useMutation(api.users.updateUserRole);
  const removeUser = useMutation(api.users.deleteUser);
  const sendInvite = useAction(api.invites.sendInvite);
  const invites = useQuery(
    api.invites.listInvites,
    currentOrgId && isAdmin ? { organizationId: currentOrgId } : "skip",
  );
  const revokeInvite = useMutation(api.invites.revokeInvite);
  const { addToast } = useToast();
  const [email, setEmail] = useState("");
  const [newRole, setNewRole] = useState<Role>("OPERATOR");
  const [adding, setAdding] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{
    _id: Id<"users">;
    name?: string;
    email: string;
  } | null>(null);
  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setAdding(true);
    try {
      if (!currentOrgId) return;
      await sendInvite({ organizationId: currentOrgId, email, role: newRole });
      addToast(t("team.invite.sent", { email: email.trim() }), "success");
      setEmail("");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setAdding(false);
    }
  }
  async function handleRoleChange(userId: Id<"users">, role: Role) {
    const wasAdmin = members?.find((u) => u._id === userId)?.role === "ADMIN";
    try {
      await updateRole({ userId, role });
      addToast(t(wasAdmin && role !== "ADMIN" ? "team.roleUpdatedKeysEnded" : "team.roleUpdated"), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }
  async function handleRemove() {
    if (!removeTarget) return;
    try {
      await removeUser({ userId: removeTarget._id });
      addToast(t("team.memberRemoved"), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="card overflow-hidden order-last">
        <div className="px-5 py-3 border-b border-[var(--border)] flex items-center gap-2">
          <Shield
            size={14}
            style={{ color: "var(--accent)" }}
            aria-hidden="true"
          />
          <h2 className="text-xs font-semibold text-[var(--text-muted)]">
            {t("team.rolePermissions")}
          </h2>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {ROLES.map((r) => (
            <div
              key={r}
              className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 text-xs"
            >
              <span className="font-medium text-[var(--text-primary)] w-24 flex-shrink-0">
                {t(`roles.${r}`)}
              </span>
              <span className="text-[var(--text-secondary)]">
                {ROLE_HELP[r]}
              </span>
            </div>
          ))}
        </div>
      </div>

      {isAdmin && (
        <form onSubmit={handleAdd} className="card p-5 space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-80">
              <label
                htmlFor="team-add-email"
                className="block text-[13px] font-medium mb-1.5"
                style={{ color: "var(--text-secondary)" }}
              >
                {t("team.invite.label")} *
              </label>
              <input
                id="team-add-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="input"
              />
            </div>
            <div>
              <label
                htmlFor="team-add-role"
                className="block text-[13px] font-medium mb-1.5"
                style={{ color: "var(--text-secondary)" }}
              >
                {t("team.role")}
              </label>
              <select
                id="team-add-role"
                aria-label={t("team.roleForNewTeammate")}
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as Role)}
                className="input w-40"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {t(`roles.${r}`)}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" variant="primary" loading={adding}>
              <UserPlus size={15} aria-hidden="true" />{" "}
              {t("team.invite.submit")}
            </Button>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            {t("team.invite.note")}
          </p>
          {invites && invites.length > 0 && (
            <div className="pt-3 border-t border-[var(--border)]">
              <p className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
                {t("team.invite.pending")}
              </p>
              <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-md">
                {invites.map((inv) => (
                  <li
                    key={inv._id}
                    className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <span className="font-medium text-[var(--text-primary)]">
                        {inv.email}
                      </span>
                      <span className="ml-2 font-mono text-[var(--text-muted)]">
                        {t(`roles.${inv.role}`)}
                      </span>
                      <span className="ml-2 text-[var(--text-muted)]">
                        {t("team.invite.expires", {
                          date: formatDate(inv.expiresAt),
                        })}
                      </span>
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={async () => {
                        if (!currentOrgId) return;
                        try {
                          await revokeInvite({
                            organizationId: currentOrgId,
                            inviteId: inv._id,
                          });
                          addToast(t("team.invite.revoked"), "success");
                        } catch (err) {
                          addToast(getFriendlyErrorMessage(err), "error");
                        }
                      }}
                    >
                      {t("team.invite.revoke")}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </form>
      )}

      {members === undefined ? (
        <SkeletonTable rows={4} cols={3} />
      ) : members.length === 0 ? (
        <EmptyState
          icon={<Users size={28} />}
          title={t("team.noTeamMembersYet")}
          description={t("pageText.teamEmpty")}
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr
                  style={{
                    borderBottom: "1px solid var(--border)",
                    background: "var(--surface-hover)",
                  }}
                >
                  <th
                    scope="col"
                    className="text-left px-5 py-3.5 text-[12px] font-semibold "
                    style={{ color: "var(--text-muted)" }}
                  >
                    {t("allocationDetail.name")}
                  </th>
                  <th
                    scope="col"
                    className="text-left px-5 py-3.5 text-[12px] font-semibold "
                    style={{ color: "var(--text-muted)" }}
                  >
                    {t("team.email")}
                  </th>
                  <th
                    scope="col"
                    className="text-left px-5 py-3.5 text-[12px] font-semibold "
                    style={{ color: "var(--text-muted)" }}
                  >
                    {t("team.role")}
                  </th>
                  <th scope="col" className="px-5 py-3.5">
                    <span className="sr-only">{t("common.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {members.map((u) => {
                  const isMe = u._id === me?._id;
                  return (
                    <tr
                      key={u._id}
                      className="table-row"
                      style={{ borderBottom: "1px solid var(--border-light)" }}
                    >
                      <td className="px-5 py-4 font-medium text-[var(--text-primary)] [overflow-wrap:anywhere]">
                        <span className="mr-2.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface-subtle)] align-middle text-xs font-semibold text-[var(--text-secondary)]" aria-hidden="true">
                          {((u.name || u.email).match(/\p{L}+/gu) ?? ["?"]).slice(0, 2).map((w) => Array.from(w)[0]).join("").toUpperCase()}
                        </span>
                        {u.name || "—"}{" "}
                        {isMe && (
                          <span className="text-xs text-[var(--text-muted)]">
                            {t("team.you")}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                        {u.email}
                      </td>
                      <td className="px-5 py-4">
                        {isAdmin ? (
                          <select
                            value={u.role}
                            onChange={(e) =>
                              handleRoleChange(u._id, e.target.value as Role)
                            }
                            className="input py-1 w-36"
                            aria-label={`Role for ${u.email}`}
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>
                                {t(`roles.${r}`)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs font-semibold">
                            {t(`roles.${u.role}`)}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {isAdmin && !isMe && (
                          <button
                            onClick={() => setRemoveTarget(u)}
                            aria-label={`Remove ${u.email}`}
                            className="text-xs text-[var(--status-danger-text)] hover:underline"
                          >
                            {t("warehouses.remove")}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={handleRemove}
        title={t("team.removeMember")}
        confirmLabel={t("ui.remove")}
        message={t("team.removeMemberDetail", { email: removeTarget?.email ?? "" })}
      />
    </div>
  );
}
