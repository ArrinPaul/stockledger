import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AuthShell, FormMessage } from "../components/auth/AuthShell";
import { errorMessage, verifyEmail } from "../auth/authClient";

export default function VerifyEmailPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [state, setState] = useState<"working" | "ok" | "error">(token ? "working" : "error");
  const [message, setMessage] = useState(token ? "" : t("auth.verify.incomplete"));
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true; // links are single-use; never submit twice (StrictMode)
    verifyEmail(token)
      .then(() => setState("ok"))
      .catch((err) => {
        setMessage(errorMessage(err));
        setState("error");
      });
  }, [token]);

  return (
    <AuthShell
      eyebrow={t("auth.verify.eyebrow")}
      headline={t(state === "ok" ? "auth.verify.headlineDone" : "auth.verify.headline")}
      description={t("auth.verify.description")}
      title={t("auth.verify.title")}
      footer={
        <Link to="/login" className="text-[var(--accent-text)] font-semibold hover:underline">
          {t("auth.verify.goToSignIn")}
        </Link>
      }
    >
      {state === "working" && <p className="text-sm text-[var(--text-secondary)]" role="status">{t("auth.verify.working")}</p>}
      {state === "ok" && <FormMessage kind="success">{t("auth.verify.ok")}</FormMessage>}
      {state === "error" && <FormMessage kind="error">{message} {t("auth.verify.errorSuffix")}</FormMessage>}
    </AuthShell>
  );
}
