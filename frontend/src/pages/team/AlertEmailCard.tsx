import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "convex/react";
import { Mail } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useToast } from "../../components/Toast";
import { getFriendlyErrorMessage } from "../../utils/errors";
import { Button } from "../../components/ui";

/** Admin card: where alert emails go, on or off, and a test message. */
export default function AlertEmailCard() {
  const { t } = useTranslation();
  const { currentOrgId, selectedOrganization } = useOrganization();
  const updateOrganization = useMutation(api.organizations.updateOrganization);
  const sendTest = useMutation(api.notifications.sendTestNotification);
  const { addToast } = useToast();
  const [email, setEmail] = useState(selectedOrganization?.notificationEmail ?? "");
  const [enabled, setEnabled] = useState(selectedOrganization?.emailNotificationsEnabled ?? false);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!currentOrgId) return;
    setBusy("save");
    try {
      await updateOrganization({ id: currentOrgId, notificationEmail: email, emailNotificationsEnabled: enabled && email.trim() !== "" });
      if (enabled && email.trim() === "") setEnabled(false);
      addToast(t("alertEmail.saved"), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    if (!currentOrgId) return;
    setBusy("test");
    try {
      await sendTest({ organizationId: currentOrgId });
      addToast(t("alertEmail.testSent"), "success");
    } catch (err) {
      addToast(getFriendlyErrorMessage(err), "error");
    } finally {
      setBusy(null);
    }
  }

  const saved = selectedOrganization?.emailNotificationsEnabled && !!selectedOrganization.notificationEmail;

  return (
    <div className="card overflow-hidden">
      <div className="px-5 py-3 border-b border-[var(--border)] flex items-center gap-2">
        <Mail size={14} style={{ color: "var(--accent)" }} aria-hidden="true" />
        <h2 className="text-xs font-semibold text-[var(--text-muted)]">{t("alertEmail.title")}</h2>
      </div>
      <form onSubmit={save} className="p-5 space-y-4">
        <p className="text-xs text-[var(--text-secondary)]">{t("alertEmail.help")}</p>
        <label className="block text-xs text-[var(--text-secondary)]">
          {t("alertEmail.address")}
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input mt-1 w-full max-w-sm"
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          {t("alertEmail.enable")}
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="secondary" loading={busy === "save"}>
            {t("common.save")}
          </Button>
          <Button type="button" variant="secondary" loading={busy === "test"} disabled={!saved} onClick={test}>
            {t("alertEmail.sendTest")}
          </Button>
        </div>
        {!saved && <p className="text-[11px] text-[var(--text-muted)]">{t("alertEmail.testNeedsSave")}</p>}
      </form>
    </div>
  );
}
