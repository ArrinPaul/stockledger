import i18n from "../i18n";
import { useTranslation } from "react-i18next";
import { useAuth } from "../auth/authContext";
import { usePageTitle } from "../hooks/usePageTitle";
import { useNavigate, Link } from "react-router-dom";
import { Compass, ArrowLeft, Home } from "lucide-react";
import BrandMark from "../components/BrandMark";
import { Button } from "../components/ui";
import { BRAND } from "../config/brand";

const QUICK_LINKS = [
  { to: "/", get label() { return i18n.t("notFound.operationsDashboard"); } },
  { to: "/warehouses", get label() { return i18n.t("notFound.warehouseCapacity"); } },
  { to: "/items", get label() { return i18n.t("notFound.inventoryItems"); } },
  { to: "/allocations", get label() { return i18n.t("notFound.stockAllocations"); } },
];

export default function NotFoundPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isSignedIn } = useAuth();
  usePageTitle(t("notFound.pageNotFound"));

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
            <div className="w-11 h-11 rounded-md border border-[var(--border)] bg-[var(--accent-subtle)] flex items-center justify-center flex-shrink-0 text-[var(--accent-text)]">
              <Compass size={20} aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-mono font-semibold text-[var(--text-muted)]">
                404
              </p>
              <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] mt-1">
                {t("notFound.pageNotFound")}
              </h1>
              <p className="text-sm text-[var(--text-secondary)] mt-2 leading-relaxed">
                {t(isSignedIn ? "notFound.thisUrlDoesNotMatch" : "notFound.visitorBody")}
              </p>
            </div>
          </div>

          {isSignedIn && <div className="grid grid-cols-2 gap-2">
            {QUICK_LINKS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors"
              >
                {item.label}
              </Link>
            ))}
          </div>}

          <div className="flex gap-2.5 pt-2 border-t border-[var(--border)]">
            <Button variant="secondary" onClick={() => navigate(-1)}>
              <ArrowLeft size={14} aria-hidden="true" />
              {t("notFound.goBack")}
            </Button>
            <Button variant="primary" onClick={() => navigate("/")}>
              <Home size={14} aria-hidden="true" />
              {t(isSignedIn ? "notFound.returnToDashboard" : "notFound.homePage")}
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
