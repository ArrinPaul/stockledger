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
import AdminOnlyNote from "./AdminOnlyNote";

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
  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState("items:read,movements:read");
  const [creatingKey, setCreatingKey] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [whUrl, setWhUrl] = useState("");
  const [whEvents, setWhEvents] = useState(
    "stock.low,allocation.created,po.received",
  );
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
                {apiKeys?.length ?? 0} keys
              </span>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!currentOrgId || !keyName.trim()) return;
                const scopes = keyScopes
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean);
                setCreatingKey(true);
                try {
                  const res = await createApiKey({
                    organizationId: currentOrgId,
                    name: keyName.trim(),
                    scopes: scopes.length > 0 ? scopes : ["items:read"],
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
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder={t("team.keyNameEGErp")}
                className="input text-xs flex-1 min-w-[140px]"
                aria-label={t("team.apiKeyName")}
              />
              <input
                type="text"
                value={keyScopes}
                onChange={(e) => setKeyScopes(e.target.value)}
                placeholder={t("team.scopesCommaSeparated")}
                className="input text-xs flex-1 min-w-[160px]"
                aria-label={t("team.apiKeyScopes")}
              />
              <Button type="submit" variant="secondary" loading={creatingKey}>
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
                    <div>
                      <p className="font-medium text-[var(--text-primary)]">
                        {k.name}{" "}
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          ({k.keyPrefix}...)
                        </span>
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {k.scopes.join(", ")}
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
                          revokeApiKey({ id: k._id })
                            .then(() =>
                              addToast(t("team.apiKeyRevoked"), "info"),
                            )
                            .catch((err) =>
                              addToast(getFriendlyErrorMessage(err), "error"),
                            )
                        }
                        className="text-[var(--status-danger-text)] hover:underline"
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
                {webhooks?.length ?? 0} endpoints
              </span>
            </div>
            {moduleOn("webhooks") ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!currentOrgId || !whUrl.trim()) return;
                const events = whEvents
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean);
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
              <input
                type="text"
                required
                value={whEvents}
                onChange={(e) => setWhEvents(e.target.value)}
                placeholder={t("team.eventsCommaSeparated")}
                className="input text-xs flex-1 min-w-[160px]"
                aria-label={t("team.webhookEvents")}
              />
              <Button type="submit" variant="secondary" loading={creatingWh}>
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
                        {w.url}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        {w.events.join(", ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          toggleWebhook({ id: w._id, enabled: !w.enabled })
                            .then(() =>
                              addToast(
                                w.enabled
                                  ? "Webhook paused"
                                  : "Webhook enabled",
                                "info",
                              ),
                            )
                            .catch((err) =>
                              addToast(getFriendlyErrorMessage(err), "error"),
                            )
                        }
                        className="text-[var(--accent)] hover:underline"
                      >
                        {w.enabled ? "Enabled" : "Paused"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          deleteWebhook({ id: w._id })
                            .then(() =>
                              addToast(t("team.webhookDeleted"), "info"),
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
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
