import { Trans, useTranslation } from "react-i18next";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AuthShell, FormMessage, PasswordInput } from "../components/auth/AuthShell";
import { LegalLink } from "../components/LegalLinks";
import { Button, Input } from "../components/ui";
import { errorMessage, signUp } from "../auth/authClient";
import { useAuth } from "../auth/authContext";
import { TERMS_VERSION } from "../../../convex/lib/legal";

const MIN_LENGTH = 10;

export default function SignUpPage() {
  const { t } = useTranslation();
  const { signIn } = useAuth();
  const [name, setName] = useState("");
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [agreed, setAgreed] = useState(false);

  const weak = password.length > 0 && (password.length < MIN_LENGTH || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await signUp(name, email, password, TERMS_VERSION);
      if (res.status === "ready") {
        await signIn(email, password); // verification is switched off for this deployment
      } else {
        setSent(true);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      eyebrow={t("auth.signup.eyebrow")}
      headline={t("auth.signup.headline")}
      description={t("auth.signup.description")}
      title={sent ? t("auth.signup.titleSent") : t("auth.signup.title")}
      subtitle={sent ? undefined : t("auth.signup.subtitle")}
      footer={
        <>
          {t("auth.signup.have")}{" "}
          <Link to="/login" className="text-[var(--accent-text)] font-semibold hover:underline">
            {t("auth.signup.signIn")}
          </Link>
        </>
      }
    >
      {sent ? (
        <FormMessage kind="success">
          {t("auth.signup.sent", { email })}
        </FormMessage>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Input label={t("auth.fields.fullName")} autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
          <Input label={t("auth.fields.email")} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <PasswordInput
            label={t("auth.fields.password")}
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={t("auth.signup.hint", { min: MIN_LENGTH })}
            error={weak ? t("auth.signup.weak") : undefined}
          />
          <label className="flex items-start gap-2.5 text-sm text-[var(--text-secondary)]">
            <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ink)]" />
            <span>
              <Trans
                i18nKey="auth.signup.agree"
                components={{
                  terms: <LegalLink slug="terms-of-service" className="text-[var(--accent-text)] underline" />,
                  privacy: <LegalLink slug="privacy-policy" className="text-[var(--accent-text)] underline" />,
                }}
              />
            </span>
          </label>
          {error && <FormMessage kind="error">{error}</FormMessage>}
          <Button type="submit" variant="primary" loading={busy} className="w-full" disabled={!name || !email || !password || weak || !agreed}>
            {t("auth.signup.submit")}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
