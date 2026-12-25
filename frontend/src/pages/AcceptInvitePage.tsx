import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AuthShell, FormMessage } from "../components/auth/AuthShell";
import { Button } from "../components/ui";
import { useAuth } from "../auth/authContext";
import { acceptInvite, errorMessage, previewInvite, setPendingInvite, type InvitePreview } from "../auth/authClient";

export default function AcceptInvitePage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { isLoaded, isSignedIn, signOut } = useAuth();
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(token ? null : t("invite.incomplete"));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    previewInvite(token)
      .then((p) => {
        if (cancelled) return;
        setInvite(p);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err));
        setPendingInvite(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Signed out: remember the link so signing in (or signing up and verifying) resumes here. Once here and signed
  // in it has done its job; keeping it would send every page back here for someone who cannot accept.
  useEffect(() => {
    if (invite && isLoaded) setPendingInvite(isSignedIn ? null : token);
  }, [invite, isLoaded, isSignedIn, token]);

  async function onAccept() {
    setBusy(true);
    setError(null);
    try {
      await acceptInvite(token);
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const signUpHref = invite ? `/sign-up?email=${encodeURIComponent(invite.email)}` : "/sign-up";

  return (
    <AuthShell
      eyebrow={t("invite.eyebrow")}
      headline={t("invite.headline")}
      description={t("invite.description")}
      title={t("invite.title")}
      footer={
        done || (invite && !isSignedIn) ? null : (
          <Link to={isSignedIn ? "/" : "/login"} className="text-[var(--accent-text)] font-semibold hover:underline">
            {isSignedIn ? t("invite.notNow") : t("auth.verify.goToSignIn")}
          </Link>
        )
      }
    >
      {error && <FormMessage kind="error">{error}</FormMessage>}
      {!error && !invite && <p className="text-sm text-[var(--text-secondary)]" role="status">{t("common.loading")}</p>}
      {invite && !done && (
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">
            {t("invite.summary", { org: invite.organizationName, role: t(`roles.${invite.role}`) })}
          </p>
          <p className="text-xs text-[var(--text-muted)]">{t("invite.forEmail", { email: invite.email })}</p>
          {!isLoaded ? null : isSignedIn ? (
            <div className="space-y-2">
              <Button type="button" variant="primary" loading={busy} onClick={onAccept} className="w-full">
                {t("invite.accept")}
              </Button>
              <Button type="button" variant="secondary" onClick={() => void signOut()} className="w-full">
                {t("invite.otherAccount")}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Link to="/login" className="btn btn-primary w-full justify-center">{t("invite.signIn")}</Link>
              <Link to={signUpHref} className="btn btn-secondary w-full justify-center">{t("invite.createAccount")}</Link>
            </div>
          )}
        </div>
      )}
      {done && (
        <div className="space-y-3">
          <FormMessage kind="success">{t("invite.accepted")}</FormMessage>
          {/* A full load so the app picks up the new organization and role. */}
          <a href="/" className="btn btn-primary w-full justify-center">{t("invite.open")}</a>
        </div>
      )}
    </AuthShell>
  );
}
