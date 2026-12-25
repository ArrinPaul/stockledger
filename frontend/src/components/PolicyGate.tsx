import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { TERMS_VERSION } from "../../../convex/lib/legal";
import { useAuth } from "../auth/authContext";
import legal from "../legal/documents.json";
import { getFriendlyErrorMessage } from "../utils/errors";
import { LegalLink, type LegalSlug } from "./LegalLinks";
import Modal from "./Modal";
import { Button } from "./ui";

/**
 * Asks everyone, on first entry and again when the policies change, to tick a box for all of them. It covers setup
 * and the app alike, so invited people see it too. There is no way to close it except to accept or sign out.
 */
export default function PolicyGate({ acceptedVersion, children }: { acceptedVersion?: string; children: ReactNode }) {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const accept = useMutation(api.auth.acceptPolicies);
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onAccept() {
    setBusy(true);
    setError(null);
    try {
      await accept({ version: TERMS_VERSION });
    } catch (e) {
      setError(getFriendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {children}
      <Modal open={acceptedVersion !== TERMS_VERSION} title={t("policies.title")}>
        <p className="text-sm text-[var(--text-secondary)]">{t(acceptedVersion ? "policies.changed" : "policies.intro")}</p>
        <ul className="mt-4 divide-y divide-[var(--border-light)] rounded-xl border border-[var(--border)]">
          {legal.documents.map((d) => (
            <li key={d.slug}>
              <LegalLink slug={d.slug} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-[var(--surface-subtle)]">
                <span className="min-w-0">{t(`policies.names.${d.slug as LegalSlug}`)}</span>
                <span className="text-[var(--accent-text)] underline">{t("policies.read")}</span>
              </LegalLink>
            </li>
          ))}
        </ul>
        <label className="mt-5 flex items-start gap-2.5 text-sm">
          <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ink)]" />
          <span>{t("policies.agree")}</span>
        </label>
        {error && <p role="alert" className="mt-3 text-sm text-[var(--status-danger-text)]">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => void signOut()}>{t("policies.signOut")}</Button>
          <Button variant="primary" loading={busy} disabled={!ticked} onClick={() => void onAccept()}>{t("policies.accept")}</Button>
        </div>
      </Modal>
    </>
  );
}
