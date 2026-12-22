import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { useState } from "react";
import BrandMark from "../BrandMark";
import { LegalLink } from "../LegalLinks";
import { Check, Languages, Moon, Sun } from "lucide-react";
import { setAppLocale } from "../../i18n";
import { useTheme } from "../../contexts/ThemeContext";
import { Input } from "../ui";
import { BRAND } from "../../config/brand";

// Illustrative sample rows for the side panel (not real data).
const SAMPLE_LEDGER = [
  ["Bearing 6204", "Bay A", "+420"],
  ["Pallet wrap 500mm", "Bay A", "+88"],
  ["Hydraulic hose 2m", "Bay B", "-12"],
  ["Gasket kit G-12", "Cold room", "+30"],
];

interface AuthShellProps {
  eyebrow: string;
  headline: string;
  description: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

/** Shared two-panel layout for sign-in, sign-up and account-recovery screens. */
export function AuthShell({ eyebrow, headline, description, title, subtitle, children, footer }: AuthShellProps) {
  const { t } = useTranslation();
  return (
    <div className="min-h-screen flex" style={{ background: "var(--surface)" }}>
      <aside
        className="hidden lg:flex lg:w-[46%] xl:w-[44%] flex-col justify-between p-10 xl:p-14"
        style={{ background: "var(--bg-secondary)", color: "var(--rail-text)", borderRight: "1px solid var(--border)" }}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-md flex items-center justify-center"
            style={{ background: "var(--rail-active-bg)", color: "var(--rail-active-text)" }}
            aria-hidden="true"
          >
            <BrandMark size={18} />
          </div>
          <div>
            <p className="font-display font-semibold text-base leading-none" style={{ color: "var(--rail-text)" }}>
              {BRAND.name}
            </p>
            <p className="text-xs mt-1" style={{ color: "var(--rail-text-muted)" }}>{BRAND.tagline}</p>
          </div>
        </div>

        <div className="space-y-3 max-w-lg my-auto py-8">
          <p className="text-xs font-mono" style={{ color: "var(--accent-text)" }}>{eyebrow}</p>
          <h1 className="font-display text-3xl xl:text-4xl font-semibold tracking-tight leading-[1.15]" style={{ color: "var(--rail-text)" }}>
            {headline}
          </h1>
          <p className="text-sm leading-relaxed" style={{ color: "var(--rail-text-muted)" }}>{description}</p>
          <ul className="mt-6 space-y-2.5">
            {(["one", "two", "three"] as const).map((k) => (
              <li key={k} className="flex items-start gap-2.5 text-sm" style={{ color: "var(--rail-text)" }}>
                <Check size={16} className="mt-0.5 shrink-0" style={{ color: "var(--accent-text)" }} aria-hidden="true" />
                {t(`auth.shell.points.${k}`)}
              </li>
            ))}
          </ul>
          <div
            aria-hidden="true"
            className="mt-8 rounded-xl border p-4 font-mono text-xs"
            style={{ borderColor: "var(--rail-border)", background: "var(--rail-surface)", color: "var(--rail-text-muted)" }}
          >
            {SAMPLE_LEDGER.map(([name, place, qty], i) => (
              <div
                key={name}
                className="flex items-center justify-between py-2"
                style={i ? { borderTop: "1px dashed var(--rail-border)" } : undefined}
              >
                <span style={{ color: "var(--rail-text)" }}>{name}</span>
                <span className="flex items-center gap-4">
                  <span>{place}</span>
                  <span className="tabular-nums w-10 text-right" style={{ color: qty.startsWith("-") ? "var(--status-danger-text)" : "var(--status-success-text)" }}>{qty}</span>
                </span>
              </div>
            ))}
          </div>
        </div>

        <p className="text-xs" style={{ color: "var(--rail-text-muted)" }}>
          {t("auth.shell.footerNote")}
        </p>
      </aside>

      <main className="flex-1 flex flex-col p-5 sm:p-8 lg:p-10">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 lg:invisible">
            <div className="w-8 h-8 rounded-md flex items-center justify-center" style={{ background: "var(--highlight)", color: "var(--ink)" }} aria-hidden="true">
              <BrandMark size={17} />
            </div>
            <span className="font-display font-semibold text-base text-[var(--text-primary)]">{BRAND.name}</span>
          </div>
          <AuthToolbar />
        </div>
        <div className="flex-1 flex items-center justify-center py-8">
        <div className="w-full max-w-[420px] card p-6 sm:p-8 space-y-6">

          <div>
            <h2 className="text-2xl font-semibold text-[var(--text-primary)] tracking-tight">{title}</h2>
            {subtitle && <p className="text-sm text-[var(--text-secondary)] mt-1">{subtitle}</p>}
          </div>

          {children}

          {footer && <div className="text-center text-xs text-[var(--text-muted)]">{footer}</div>}

          <p className="text-center text-xs leading-relaxed text-[var(--text-muted)]">
            {t("auth.shell.storage")}{" "}
            <span className="whitespace-nowrap">
              <LegalLink slug="privacy-policy" className="underline hover:text-[var(--text-primary)]">{t("auth.shell.privacy")}</LegalLink>
              {" · "}
              <LegalLink slug="terms-of-service" className="underline hover:text-[var(--text-primary)]">{t("auth.shell.terms")}</LegalLink>
              {" · "}
              <LegalLink slug="cookie-policy" className="underline hover:text-[var(--text-primary)]">{t("auth.shell.cookies")}</LegalLink>
            </span>
          </p>
        </div>
        </div>
      </main>
    </div>
  );
}

/** Language and theme switches, so a visitor can pick both before signing in. */
function AuthToolbar() {
  const { t, i18n } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const hindi = i18n.language.startsWith("hi");
  return (
    <div className="flex items-center gap-1">
      <button type="button" className="btn btn-ghost text-xs inline-flex items-center gap-1.5" onClick={() => setAppLocale(hindi ? "en" : "hi")} aria-label={t("auth.shell.language")}>
        <Languages size={15} aria-hidden="true" /> {hindi ? "English" : "हिन्दी"}
      </button>
      <button type="button" className="btn btn-ghost" onClick={toggleTheme} aria-label={t("auth.shell.theme")}>
        {theme === "dark" ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
      </button>
    </div>
  );
}

/** Password field with a show/hide switch. */
export function PasswordInput(props: Omit<React.ComponentProps<typeof Input>, "type">) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  return (
    <div className="space-y-1.5">
      <Input {...props} type={shown ? "text" : "password"} />
      <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer w-fit">
        <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
        {t("auth.shell.showPassword")}
      </label>
    </div>
  );
}

export function FormMessage({ kind, children }: { kind: "error" | "success"; children: ReactNode }) {
  const tone = kind === "error" ? "var(--status-danger-text)" : "var(--accent-text)";
  return (
    <p role={kind === "error" ? "alert" : "status"} className="text-sm rounded-md border border-[var(--border)] p-3" style={{ color: tone }}>
      {children}
    </p>
  );
}
