import { useTranslation } from "react-i18next";
import { useModules } from "../../hooks/useModules";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Trash2, Key, Webhook } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { useOrganization } from "../../contexts/OrganizationContext";
import { usePermissions } from "../../hooks/usePermissions";
import { useToast } from "../../components/Toast";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { Button } from "../../components/ui";
import ConfirmDialog from "../../components/ConfirmDialog";
import { formatDate } from "../../utils/formatDate";
import { ALL_EVENTS, WEBHOOK_EVENTS } from "../../../../convex/lib/webhookEvents";
import AdminOnlyNote from "./AdminOnlyNote";

const SCOPES = ["items:read", "movements:read"] as const;
const KEY_DAYS = [30, 90, 365, 730];

export default function IntegrationsSection() {
  const { t } = useTranslation();
  const { currentOrgId } = useOrganization();
  const { isEnabled: moduleOn } = useModules();
  const { isAdmin } = usePermissions();
  const apiKeys = useQuery(
    api.integrations.listApiKeys,
    currentOrgId && isAdmin ? { organizationId: currentOrgId } : "skip",
  );
  const createApiKey = useMutation(api.integrations.createApiKey);
  const revokeApiKey = useMutation(api.integrations.revokeApiKey);
  const webhooks = useQuery(
    api.integrations.listWebhooks,
    currentOrgId && isAdmin ? { organizationId: currentOrgId } : "skip",
  );
  const createWebhook = useMutation(api.integrations.createWebhook);
  const toggleWebhook = useMutation(api.integrations.toggleWebhook);
  const deleteWebhook = useMutation(api.integrations.deleteWebhook);
  const { addToast } = useToast();
  const [openedAt] = useState(() => Date.now());
  const expired = (at: number | undefined) => at !== undefined && at < openedAt;
  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<string[]>([...SCOPES]);
  const [keyDays, setKeyDays] = useState(365);
  const [asking, setAsking] = useState<{ title: string; message: string; label: string; run: () => Promise<unknown>; done: string }>();
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [whUrl, setWhUrl] = useState("");
  // Empty means every event
  const [whEvents, setWhEvents] = useState<string[]>([]);
  const [allEvents, setAllEvents] = useState(true);
  const [creatingWh, setCreatingWh] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  return (
    <div className="space-y-5">
      {!isAdmin && <AdminOnlyNote />}
      {isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* API Keys */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Key
                  size={14}
                  style={{ color: "var(--accent)" }}
                  aria-hidden="true"
                />
                <h2 className="text-xs font-semibold text-[var(--text-muted)]">
                  {t("team.apiKeys")}
                </h2>
              </div>
              <span className="text-xs text-[var(--text-muted)]">
                {t("team.activeKeys", { count: apiKeys?.filter((k) => !k.revokedAt && !expired(k.expiresAt)).length ?? 0 })}
              </span>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!currentOrgId || !keyName.trim()) return;
                setCreatingKey(true);
                try {
                  const res = await createApiKey({
                    organizationId: currentOrgId,
                    name: keyName.trim(),
                    scopes: keyScopes,
                    expiresInDays: keyDays,
                  });
                  setRevealedKey(res.rawKey);
                  setKeyName("");
                  addToast(t("team.apiKeyCreated"), "success");
                } catch (err) {
                  addToast(getFriendlyErrorMessage(err), "error");
                } finally {
                  setCreatingKey(false);
                }
              }}
              className="p-4 border-b border-[var(--border)] flex flex-wrap items-end gap-2"
            >
              <input
                type="text"
                required
                maxLength={80}
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder={t("team.keyNameEGErp")}
                className="input text-xs flex-1 min-w-[140px]"
                aria-label={t("team.apiKeyName")}
              />
              <select value={keyDays} onChange={(e) => setKeyDays(Number(e.target.value))} className="input text-xs w-auto" aria-label={t("team.keyLifetime")}>
                {KEY_DAYS.map((d) => (
                  <option key={d} value={d}>
                    {t("team.keyDays", { count: d })}
                  </option>
                ))}
              </select>
              <fieldset className="flex flex-wrap gap-x-4 gap-y-1 w-full text-xs text-[var(--text-secondary)]">
                <legend className="sr-only">{t("team.apiKeyScopes")}</legend>
                {SCOPES.map((scope) => (
                  <label key={scope} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={keyScopes.includes(scope)} onChange={(e) => setKeyScopes((all) => (e.target.checked ? [...all, scope] : all.filter((x) => x !== scope)))} />
                    {t(scope === "items:read" ? "team.scopeItems" : "team.scopeMovements")}
                  </label>
                ))}
              </fieldset>
              <Button type="submit" variant="secondary" loading={creatingKey} disabled={keyScopes.length === 0}>
                {t("team.createKey")}
              </Button>
            </form>
            {revealedKey && (
              <div className="px-4 py-2.5 bg-[var(--status-success-bg)] border-b border-[var(--border)] text-xs space-y-1">
                <p className="font-medium text-[var(--status-success-text)] ">
                  {t("team.copyYourNewApiKey")}
                </p>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-[11px] break-all text-[var(--text-primary)]">
                    {revealedKey}
                  </code>
                  <button
                    type="button"
                    onClick={() => setRevealedKey(null)}
                    className="text-[11px] underline text-[var(--text-muted)]"
                  >
                    {t("notifications.dismiss")}
                  </button>
                </div>
              </div>
            )}
            {apiKeys && apiKeys.length > 0 && (
              <div className="divide-y divide-[var(--border)]">
                {apiKeys.map((k) => (
                  <div
                    key={k._id}
                    className="px-5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <p className="font-medium text-[var(--text-primary)]">
                        {k.name}{" "}
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          ({k.keyPrefix}...)
                        </span>
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {k.scopes.join(", ")}
                        {k.expiresAt !== undefined && ` · ${t(expired(k.expiresAt) ? "team.keyExpired" : "team.keyExpires", { date: formatDate(k.expiresAt) })}`}
                      </p>
                    </div>
                    {k.revokedAt ? (
                      <span className="text-[11px] text-[var(--status-danger-text)] font-medium">
                        {t("team.revoked")}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setAsking({
                            title: t("team.revokeNamed", { name: k.name }),
                            message: t("team.revokeBody"),
                            label: t("team.revoke"),
                            run: () => revokeApiKey({ id: k._id }),
                            done: t("team.apiKeyRevoked"),
                          })
                        }
                        aria-label={`${t("team.revoke")}: ${k.name}`}
                        className="shrink-0 text-[var(--status-danger-text)] hover:underline"
                      >
                        {t("team.revoke")}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Outgoing Webhooks */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Webhook
                  size={14}
                  style={{ color: "var(--accent)" }}
                  aria-hidden="true"
                />
                <h2 className="text-xs font-semibold text-[var(--text-muted)]">
                  {t("team.outgoingWebhooks")}
                </h2>
              </div>
              <span className="text-xs text-[var(--text-muted)]">
                {t("team.webhookCount", { count: webhooks?.length ?? 0 })}
              </span>
            </div>
            {moduleOn("webhooks") ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!currentOrgId || !whUrl.trim()) return;
                const events = allEvents ? [ALL_EVENTS] : whEvents;
                setCreatingWh(true);
                try {
                  const res = await createWebhook({
                    organizationId: currentOrgId,
                    url: whUrl.trim(),
                    events,
                  });
                  setRevealedSecret(res.secret);
                  setWhUrl("");
                  addToast(t("team.webhookCreated"), "success");
                } catch (err) {
                  addToast(getFriendlyErrorMessage(err), "error");
                } finally {
                  setCreatingWh(false);
                }
              }}
              className="p-4 border-b border-[var(--border)] flex flex-wrap items-end gap-2"
            >
              <input
                type="url"
                required
                value={whUrl}
                onChange={(e) => setWhUrl(e.target.value)}
                placeholder="https://example.com/webhook"
                className="input text-xs flex-1 min-w-[180px]"
                aria-label={t("team.webhookUrl")}
              />
              <label className="flex items-center gap-1.5 w-full text-xs text-[var(--text-secondary)]">
                <input type="checkbox" checked={allEvents} onChange={(e) => setAllEvents(e.target.checked)} />
                {t("team.allEvents")}
              </label>
              {!allEvents && (
                <fieldset className="w-full max-h-44 overflow-y-auto rounded-md border border-[var(--border)] p-3 grid sm:grid-cols-2 gap-1.5 text-[11px] font-mono text-[var(--text-secondary)]">
                  <legend className="sr-only">{t("team.webhookEvents")}</legend>
                  {WEBHOOK_EVENTS.map((name) => (
                    <label key={name} className="flex items-center gap-1.5 min-w-0 break-all">
                      <input type="checkbox" checked={whEvents.includes(name)} onChange={(e) => setWhEvents((all) => (e.target.checked ? [...all, name] : all.filter((x) => x !== name)))} />
                      {name}
                    </label>
                  ))}
                </fieldset>
              )}
              <Button type="submit" variant="secondary" loading={creatingWh} disabled={!allEvents && whEvents.length === 0}>
                {t("team.addWebhook")}
              </Button>
            </form>
            ) : (
              <p className="px-4 py-3 text-xs text-[var(--text-muted)]">{t("modules.webhooksOff")}</p>
            )}
            {revealedSecret && (
              <div className="px-4 py-2.5 bg-[var(--status-success-bg)] border-b border-[var(--border)] text-xs space-y-1">
                <p className="font-medium text-[var(--status-success-text)] ">
                  {t("team.signingSecretShownOnce")}
                </p>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-[11px] break-all text-[var(--text-primary)]">
                    {revealedSecret}
                  </code>
                  <button
                    type="button"
                    onClick={() => setRevealedSecret(null)}
                    className="text-[11px] underline text-[var(--text-muted)]"
                  >
                    {t("notifications.dismiss")}
                  </button>
                </div>
              </div>
            )}
            {webhooks && webhooks.length > 0 && (
              <div className="divide-y divide-[var(--border)]">
                {webhooks.map((w) => (
                  <div
                    key={w._id}
                    className="px-5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] truncate text-[var(--text-primary)]">
                        <span title={w.url}>{w.url}</span>
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {w.enabled ? t("team.webhookOn") : t("team.webhookOff")} · {w.events.includes(ALL_EVENTS) ? t("team.allEvents") : w.events.join(", ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          toggleWebhook({ id: w._id, enabled: !w.enabled })
                            .then(() =>
                              addToast(
                                t(w.enabled ? "team.webhookPaused" : "team.webhookResumed"),
                                "info",
                              ),
                            )
                            .catch((err) =>
                              addToast(getFriendlyErrorMessage(err), "error"),
                            )
                        }
                        aria-label={`${t(w.enabled ? "team.pause" : "team.resume")}: ${w.url}`}
                        className="text-[var(--accent-text)] hover:underline"
                      >
                        {t(w.enabled ? "team.pause" : "team.resume")}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAsking({
                            title: t("team.removeWebhookTitle"),
                            message: t("team.removeWebhookBody", { url: w.url }),
                            label: t("warehouses.remove"),
                            run: () => deleteWebhook({ id: w._id }),
                            done: t("team.webhookDeleted"),
                          })
                        }
                        aria-label={`${t("warehouses.remove")}: ${w.url}`}
                        className="text-[var(--status-danger-text)] hover:underline flex items-center gap-1"
                      >
                        <Trash2 size={12} /> {t("warehouses.remove")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <ConfirmDialog
        open={asking !== undefined}
        title={asking?.title ?? ""}
        message={asking?.message ?? ""}
        confirmLabel={asking?.label}
        onClose={() => setAsking(undefined)}
        onConfirm={() => {
          if (!asking) return;
          setAsking(undefined);
          asking
            .run()
            .then(() => addToast(asking.done, "info"))
            .catch((err) => addToast(getFriendlyErrorMessage(err), "error"));
        }}
      />
    </div>
  );
}
