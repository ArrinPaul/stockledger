import { useTranslation } from "react-i18next";
import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, type Location } from "react-router-dom";
import { AuthShell, FormMessage, PasswordInput } from "../components/auth/AuthShell";
import { Button, Input } from "../components/ui";
import { useAuth } from "../auth/authContext";
import { errorCode, errorMessage, resendVerification } from "../auth/authClient";

export default function LoginPage() {
  const { t } = useTranslation();
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: Location } | null)?.from; // the page they were sent here from
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError(t("auth.login.missing"));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    setNeedsVerification(false);
    try {
      await signIn(email, password);
      navigate(from ?? "/", { replace: true });
    } catch (err) {
      setNeedsVerification(errorCode(err) === "EMAIL_NOT_VERIFIED");
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onResend() {
    try {
      await resendVerification(email);
      setNotice(t("auth.login.resendNotice"));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <AuthShell
      eyebrow={t("auth.login.eyebrow")}
      headline={t("auth.login.headline")}
      description={t("auth.login.description")}
      title={t("auth.login.title")}
      subtitle={t("auth.login.subtitle")}
      footer={
        <>
          {t("auth.login.newHere")}{" "}
          <Link to="/sign-up" className="text-[var(--accent-text)] font-semibold hover:underline">
            {t("auth.login.createAccount")}
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Input label={t("auth.fields.email")} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <PasswordInput
          label={t("auth.fields.password")}
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <FormMessage kind="error">{error}</FormMessage>}
        {notice && <FormMessage kind="success">{notice}</FormMessage>}
        {needsVerification && (
          <Button variant="secondary" onClick={onResend} className="w-full">
            {t("auth.login.resend")}
          </Button>
        )}
        <Button type="submit" variant="primary" loading={busy} className="w-full">
          {t("auth.login.submit")}
        </Button>
        <p className="text-center text-xs">
          <Link to="/forgot-password" className="text-[var(--accent-text)] font-semibold hover:underline">
            {t("auth.login.forgot")}
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
