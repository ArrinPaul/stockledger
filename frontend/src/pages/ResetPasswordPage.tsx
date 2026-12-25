import { useTranslation } from "react-i18next";
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AuthShell, FormMessage } from "../components/auth/AuthShell";
import { Button, Input } from "../components/ui";
import { errorMessage, resetPassword } from "../auth/authClient";

export default function ResetPasswordPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const mismatch = confirm.length > 0 && confirm !== password;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await resetPassword(token, password);
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      eyebrow={t("auth.reset.eyebrow")}
      headline={t("auth.reset.headline")}
      description={t("auth.reset.description")}
      title={t("auth.reset.title")}
      footer={
        <Link to="/login" className="text-[var(--accent-text)] font-semibold hover:underline">
          {t("auth.forgot.back")}
        </Link>
      }
    >
      {!token ? (
        <FormMessage kind="error">{t("auth.reset.incomplete")}</FormMessage>
      ) : done ? (
        <FormMessage kind="success">{t("auth.reset.done")}</FormMessage>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Input
            label={t("auth.fields.newPassword")}
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => { setPassword(e.target.value); setError(null); }}
            hint={t("auth.reset.hint")}
          />
          <Input
            label={t("auth.fields.confirmPassword")}
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => { setConfirm(e.target.value); setError(null); }}
            error={mismatch ? t("auth.reset.mismatch") : undefined}
          />
          {error && <FormMessage kind="error">{error}</FormMessage>}
          <Button type="submit" variant="primary" loading={busy} className="w-full" disabled={!password || mismatch || !confirm}>
            {t("auth.reset.submit")}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
