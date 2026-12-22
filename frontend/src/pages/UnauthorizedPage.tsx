import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ShieldOff, ArrowLeft, Home } from "lucide-react";
import BrandMark from "../components/BrandMark";
import { Button } from "../components/ui";
import { BRAND } from "../config/brand";

export default function UnauthorizedPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "var(--bg-primary)" }}>
      <header className="h-[60px] px-6 flex items-center gap-3" style={{ background: "var(--rail-bg)", borderBottom: "1px solid var(--rail-border)" }}>
        <div className="w-8 h-8 rounded-md flex items-center justify-center text-white" style={{ background: "var(--rail-active-bg)" }}>
          <BrandMark size={17} />
        </div>
        <span className="font-display font-bold text-sm" style={{ color: "var(--rail-text)" }}>{BRAND.name}</span>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="card max-w-lg w-full p-8 space-y-6">
          <div className="flex items-start gap-4">
            <div
              className="w-11 h-11 rounded-md border flex items-center justify-center flex-shrink-0"
              style={{
                background: "var(--status-danger-bg)",
                borderColor: "var(--status-danger-border)",
                color: "var(--status-danger-text)",
              }}
            >
              <ShieldOff size={20} aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-mono font-semibold " style={{ color: "var(--status-danger-text)" }}>
                Error 403 · Restricted Access
              </p>
              <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] mt-1">
                {t("unauthorized.accessDenied")}
              </h1>
              <p className="text-sm text-[var(--text-secondary)] mt-2 leading-relaxed">
                {t("unauthorized.thisWorkspaceActionRequires")} <strong className="font-semibold text-[var(--text-primary)]">{t("unauthorized.manager")}</strong> or <strong className="font-semibold text-[var(--text-primary)]">{t("unauthorized.admin")}</strong> permissions. Contact your organization administrator to update your role.
              </p>
            </div>
          </div>

          <div className="flex gap-2.5 pt-2 border-t border-[var(--border)]">
            <Button variant="secondary" onClick={() => navigate(-1)}>
              <ArrowLeft size={14} aria-hidden="true" />
              {t("notFound.goBack")}
            </Button>
            <Button variant="primary" onClick={() => navigate("/")}>
              <Home size={14} aria-hidden="true" />
              {t("notFound.returnToDashboard")}
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
