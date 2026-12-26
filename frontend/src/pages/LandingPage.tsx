import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Languages, Moon, Sun } from "lucide-react";
import BrandMark from "../components/BrandMark";
import LegalLinks from "../components/LegalLinks";
import { useTheme } from "../contexts/ThemeContext";
import { BRAND } from "../config/brand";
import { WORKSPACE_TEMPLATES, type TemplateAlertRule } from "../../../convex/lib/templates";
import { usePageTitle } from "../hooks/usePageTitle";
import { setAppLocale } from "../i18n";

/* Public landing page. Mirrors marketing-site/. Every screen shown is the real app in demo mode. */

const WRAP = "max-w-[1240px] mx-auto px-6 md:px-8";

/** A small sheet from the stock book: hairline rows, figures in mono. */
function Ledger({ title, rows, note, className = "" }: { title: string; rows: [string, string, "neg"?][]; note?: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_12px_32px_rgba(28,27,24,0.08)] ${className}`}>
      <p className="font-mono text-xs text-[var(--text-muted)]">{title}</p>
      <dl className="mt-3 font-mono text-[13px]">
        {rows.map(([label, value, tone]) => (
          <div key={label} className="flex items-baseline justify-between gap-6 border-t border-[var(--border-light)] py-2">
            <dt className="text-[var(--text-secondary)]">{label}</dt>
            <dd className="tabular-nums font-semibold" style={{ color: tone === "neg" ? "var(--brand-600)" : "var(--text-primary)" }}>{value}</dd>
          </div>
        ))}
      </dl>
      {note}
    </div>
  );
}

function alertText(t: TFunction, r: TemplateAlertRule) {
  const n = r.thresholdValue;
  if (r.ruleType === "LOW_STOCK") return t("landing.alertLow", { n });
  if (r.ruleType === "EXPIRY_WINDOW") return t("landing.alertExpiry", { n });
  if (r.ruleType === "CAPACITY") return t("landing.alertCapacity", { n });
  return t("landing.alertOrder", { n });
}

const Chip = ({ children, mono }: { children: ReactNode; mono?: boolean }) => (
  <span className={`inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[13px] text-[var(--text-primary)] ${mono ? "font-mono" : ""}`}>{children}</span>
);

/** The setup list: point at one (or focus it) to see exactly what applying it changes, read from the real template data. */
function Setups() {
  const { t } = useTranslation();
  const [id, setId] = useState(WORKSPACE_TEMPLATES[0].id);
  const index = Math.max(0, WORKSPACE_TEMPLATES.findIndex((x) => x.id === id));
  const tpl = WORKSPACE_TEMPLATES[index];
  const renames = [
    [t("landing.items"), tpl.terms?.items],
    [t("landing.warehouses"), tpl.terms?.warehouses],
    [t("landing.supplies"), tpl.terms?.resources],
  ].filter(([from, to]) => to && to !== from) as [string, string][];
  const modules = tpl.modules.map((m) => t(`modules.items.${m}.name`));
  const groups: [string, ReactNode][] = [
    [t("landing.categories"), tpl.categories.map((c) => <Chip key={c}>{c}</Chip>)],
    [t("landing.fields"), tpl.customFields.length ? tpl.customFields.map((f) => <Chip key={f.key}>{f.name}</Chip>) : <span className="text-sm text-[var(--text-muted)]">{t("landing.noFields")}</span>],
    [t("landing.units"), tpl.units.map((u) => <Chip key={u.symbol} mono>{u.symbol}</Chip>)],
    [t("landing.modulesOn"), modules.length ? modules.map((m) => <Chip key={m}>{m}</Chip>) : <span className="text-sm text-[var(--text-muted)]">{t("landing.coreOnly")}</span>],
  ];
  return (
    <div className="mt-12 grid gap-6 lg:grid-cols-[minmax(0,340px)_1fr] lg:gap-10">
      <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0" aria-label={t("landing.setups")}>
        {WORKSPACE_TEMPLATES.map((x, i) => {
          const on = x.id === id;
          return (
            <li key={x.id} className="shrink-0">
              <button
                type="button"
                aria-pressed={on}
                onMouseEnter={() => setId(x.id)}
                onFocus={() => setId(x.id)}
                onClick={() => setId(x.id)}
                className={`relative flex w-full items-center gap-3 whitespace-nowrap rounded-lg border px-3 py-2 text-left text-[15px] transition-colors lg:whitespace-normal ${
                  on
                    ? "border-[var(--border-strong)] bg-[var(--surface)] font-medium text-[var(--text-primary)] shadow-[var(--shadow-sm)]"
                    : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{String(i + 1).padStart(2, "0")}</span>
                {x.name}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)] md:p-8 lg:min-h-[520px]" aria-live="polite">
        <div key={tpl.id} className="animate-fade-in">
          <p className="font-mono text-xs text-[var(--text-muted)]">{t("landing.setupOf", { n: String(index + 1).padStart(2, "0"), total: WORKSPACE_TEMPLATES.length })}</p>
          <h3 className="mt-2 font-display text-3xl font-medium leading-tight">{tpl.name}</h3>
          <p className="mt-2 max-w-xl text-[var(--text-secondary)]">{tpl.description}</p>

          <div className="mt-6 rounded-xl bg-[var(--surface-subtle)] p-4">
            <p className="text-sm text-[var(--text-muted)]">{t("landing.speaks")}</p>
            {renames.length ? (
              <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-1.5 text-[15px]">
                {renames.map(([from, to]) => (
                  <li key={from} className="flex items-center gap-2">
                    <span className="text-[var(--text-muted)] line-through decoration-[var(--border-strong)]">{from}</span>
                    <ArrowRight size={14} className="text-[var(--text-muted)]" aria-hidden="true" />
                    <span className="font-medium">{to}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[15px]">{t("landing.keepsWords")}</p>
            )}
          </div>

          <dl className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {groups.map(([k, v]) => (
              <div key={k}>
                <dt className="text-sm text-[var(--text-muted)]">{k}</dt>
                <dd className="mt-2 flex flex-wrap gap-1.5">{v}</dd>
              </div>
            ))}
            <div className="sm:col-span-2">
              <dt className="text-sm text-[var(--text-muted)]">{t("landing.alertsOn")}</dt>
              <dd className="mt-2 flex flex-wrap gap-1.5">
                {tpl.alertRules.length ? tpl.alertRules.map((r) => <Chip key={r.ruleType}>{alertText(t, r)}</Chip>) : <span className="text-sm text-[var(--text-muted)]">{t("landing.none")}</span>}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}

function Frame({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  return (
    <div className={`rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-[0_24px_60px_rgba(28,27,24,0.10)] ${className}`}>
      <div className="flex h-6 items-center gap-1.5 pl-2" aria-hidden="true">
        <i className="h-2 w-2 rounded-full bg-[var(--border-strong)]" />
        <i className="h-2 w-2 rounded-full bg-[var(--border-strong)]" />
        <i className="h-2 w-2 rounded-full bg-[var(--border-strong)]" />
      </div>
      <img src={src} alt={alt} width={1180} height={760} className="block w-full rounded-[10px]" />
    </div>
  );
}

const TOUR = [
  {
    id: "dashboard",
    img: "/landing/dashboard.jpg",
    imgDark: "/landing/dashboard-dark.jpg",
  },
  {
    id: "templates",
    img: "/landing/templates.jpg",
    imgDark: "/landing/templates-dark.jpg",
  },
  {
    id: "expiry",
    img: "/landing/expiry.jpg",
    imgDark: "/landing/expiry-dark.jpg",
  },
  {
    id: "count",
    img: "/landing/stock-take.jpg",
    imgDark: "/landing/stock-take-dark.jpg",
    phone: true,
  },
  {
    id: "branding",
    img: "/landing/branding.jpg",
    imgDark: "/landing/branding-dark.jpg",
  },
] as const;

function Tour() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const item = TOUR[active];
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const d = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = (active + d + TOUR.length) % TOUR.length;
    setActive(next);
    tabs.current[next]?.focus();
  }
  return (
    <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
      <div role="tablist" aria-label={t("landing.tourLabel")} aria-orientation="vertical" onKeyDown={onKey} className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible">
        {TOUR.map((x, i) => (
          <button
            key={x.id}
            ref={(el) => { tabs.current[i] = el; }}
            role="tab"
            id={`tab-${x.id}`}
            aria-selected={i === active}
            aria-controls={`panel-${x.id}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onMouseEnter={() => setActive(i)}
            className={`shrink-0 rounded-xl border px-4 py-3 text-left transition-colors lg:w-full ${i === active ? "border-[var(--border-strong)] bg-[var(--surface)] shadow-[var(--shadow-sm)]" : "border-transparent hover:bg-[var(--surface-subtle)]"}`}
          >
            <span className="flex items-center gap-3">
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{String(i + 1).padStart(2, "0")}</span>
              <span className="text-[15px] font-medium text-[var(--text-primary)]">{t(`landing.tour.${x.id}.name`)}</span>
            </span>
            {i === active && <span className="mt-1.5 hidden pl-8 text-sm leading-relaxed text-[var(--text-secondary)] lg:block">{t(`landing.tour.${x.id}.line`)}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${item.id}`} aria-labelledby={`tab-${item.id}`} className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 md:p-6">
        <div key={item.id} className="animate-fade-in">
          <ul className="mb-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[var(--text-secondary)]">
            {(["one", "two", "three"] as const).map((p) => (
              <li key={p} className="flex items-center gap-2"><Check size={14} className="text-[var(--status-success-text)]" aria-hidden="true" />{t(`landing.tour.${item.id}.${p}`)}</li>
            ))}
          </ul>
          {"phone" in item ? (
            <div className="flex justify-center py-2">
              <img src={theme === "dark" ? item.imgDark : item.img} alt={t(`landing.tour.${item.id}.alt`)} width={390} height={780} className="w-[260px] rounded-[28px] border-[6px] border-[var(--ink)] shadow-[0_24px_60px_rgba(28,27,24,0.18)]" />
            </div>
          ) : (
            <img src={theme === "dark" ? item.imgDark : item.img} alt={t(`landing.tour.${item.id}.alt`)} width={1360} height={820} className="block w-full rounded-xl border border-[var(--border)]" />
          )}
        </div>
      </div>
    </div>
  );
}

function Refusal({ title, body, sheet, flip }: { title: string; body: string; sheet: ReactNode; flip?: boolean }) {
  return (
    <div className="grid items-center gap-10 md:grid-cols-2 md:gap-16">
      <div className={flip ? "md:order-2" : ""}>
        <h3 className="font-display text-3xl font-medium leading-tight">{title}</h3>
        <p className="mt-3 text-[17px] leading-relaxed text-[var(--text-secondary)]">{body}</p>
      </div>
      <div className={flip ? "md:order-1" : ""}>{sheet}</div>
    </div>
  );
}

export default function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const { t, i18n } = useTranslation();
  const hindi = i18n.language.startsWith("hi");
  usePageTitle(t("landing.tagline"));
  return (
    <div className="min-h-screen overflow-x-hidden" style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}>
      <header className={`${WRAP} flex h-[72px] items-center justify-between`}>
        <Link to="/" className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-strong)]" style={{ background: "#1C1B18", color: "#F2B84B" }} aria-hidden="true">
            <BrandMark size={17} />
          </span>
          <span className="text-lg font-semibold">{BRAND.name}</span>
        </Link>
        <nav aria-label={t("landing.primary")} className="flex items-center gap-0.5 sm:gap-2 text-sm md:gap-7">
          <a href="#product" className="hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:inline">{t("landing.product")}</a>
          <a href="#counts" className="hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:inline">{t("landing.howItCounts")}</a>
          <a href="#setups" className="hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:inline">{t("landing.setups")}</a>
          <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]" onClick={() => setAppLocale(hindi ? "en" : "hi")} aria-label={t("auth.shell.language")}>
            <Languages size={15} aria-hidden="true" className="max-sm:hidden" /> {hindi ? "English" : "हिन्दी"}
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={t("auth.shell.theme")}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            {theme === "dark" ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </button>
          <Link to="/login" className="whitespace-nowrap px-2 hover:underline">{t("landing.signIn")}</Link>
          {/* On phones the hero button right below does this job; both do not fit beside the name. */}
          <Link to="/sign-up" className="btn btn-primary max-sm:hidden">{t("landing.create")}</Link>
        </nav>
      </header>

      <main id="main-content">

      <section className={`${WRAP} grid items-center gap-12 pb-20 pt-10 lg:pb-32 lg:pt-16 lg:grid-cols-[minmax(0,500px)_1fr] lg:gap-8 lg:pt-14`}>
        <div className="lg:pt-6">
          <p className="text-sm text-[var(--text-muted)]">{t("landing.tagline")}</p>
          <h1 className={`mt-4 font-display text-5xl font-medium md:text-[68px] ${hindi ? "leading-[1.25] md:leading-[1.2]" : "leading-[1.02] tracking-[-0.02em]"}`}>
            {t("landing.h1")}
          </h1>
          <p className="mt-6 text-lg leading-relaxed text-[var(--text-secondary)]">
            {t("landing.intro", { brand: BRAND.name })}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link to="/sign-up" className="btn btn-primary px-5 py-3 text-[15px]">{t("landing.create")}</Link>
            <a href="#counts" className="inline-flex items-center gap-1.5 text-[15px] font-medium hover:underline">
              {t("landing.howItCounts")} <ArrowRight size={16} aria-hidden="true" />
            </a>
          </div>
          <p className="mt-6 text-[13px] text-[var(--text-muted)]">{t("landing.facts")}</p>
        </div>
        <div className="relative lg:pl-6">
          <Ledger
            title={t("landing.sheetToday")}
            rows={[[t("landing.receive"), "+240"], [t("landing.pick"), "−60", "neg"], [t("landing.onHand"), "180"]]}
            className="relative z-10 w-[280px] lg:absolute lg:-bottom-24 lg:-left-10"
          />
          <Frame
            src={theme === "dark" ? "/landing/hero-dark.jpg" : "/landing/hero.jpg"}
            alt={t("landing.tour.dashboard.alt")}
            className="mt-6 lg:mt-0"
          />
        </div>
      </section>

      <section id="product" className="border-t border-[var(--border)] py-20 md:py-24">
        <div className={WRAP}>
          <div className="mb-10 max-w-2xl">
            <h2 className="font-display text-4xl font-medium leading-tight md:text-5xl">{t("landing.bookTitle")}</h2>
            <p className="mt-4 text-lg text-[var(--text-secondary)]">{t("landing.bookText")}</p>
          </div>
          <Tour />
        </div>
      </section>

      <section id="counts" className="bg-[var(--surface)] py-20 md:py-24">
        <div className={`${WRAP} grid items-center gap-12 md:grid-cols-[1fr_440px]`}>
          <div>
            <h2 className="font-display text-4xl font-medium leading-tight md:text-5xl">{t("landing.onceTitle")}</h2>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-[var(--text-secondary)]">
              {t("landing.onceText", { brand: BRAND.name })}
            </p>
            <ol className="mt-8 space-y-5">
              {[
                [t("landing.line1"), t("landing.line1Text")],
                [t("landing.line2"), t("landing.line2Text")],
                [t("landing.line3"), t("landing.line3Text")],
              ].map(([h, d], i) => (
                <li key={h} className="grid grid-cols-[36px_1fr] gap-2">
                  <span className="font-mono text-sm tabular-nums text-[var(--text-muted)]">{`0${i + 1}`}</span>
                  <div>
                    <h3 className="text-[17px] font-semibold">{h}</h3>
                    <p className="mt-1 text-[var(--text-secondary)]">{d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <Ledger
            title={t("landing.sheetBearing")}
            rows={[[t("landing.mv1"), "+500"], [t("landing.mv2"), "−80", "neg"], [t("landing.mv3"), "±0"], [t("landing.mv4"), "−3", "neg"], [t("landing.onHand"), "417"]]}
          />
        </div>
      </section>

      <section className={`${WRAP} space-y-16 py-20 md:py-24`}>
        <h2 className="max-w-2xl font-display text-4xl font-medium leading-tight md:text-5xl">{t("landing.refuses")}</h2>
        <Refusal
          title={t("landing.r1")}
          body={t("landing.r1Text")}
          sheet={<Ledger title={t("landing.sheetAllocate")} rows={[[t("landing.capacity"), "240"], [t("landing.used"), "240"], [t("landing.free"), "0", "neg"]]} note={<p className="mt-3 font-mono text-xs font-semibold text-[var(--brand-600)]">{t("landing.refused")}</p>} />}
        />
        <Refusal
          flip
          title={t("landing.r2")}
          body={t("landing.r2Text")}
          sheet={<Ledger title={t("landing.sheetLot")} rows={[[t("landing.bayB"), "120"], [t("landing.bayC"), "48"], [t("landing.cold"), "12"], [t("landing.openOrders"), "2", "neg"]]} />}
        />
        <Refusal
          title={t("landing.r3")}
          body={t("landing.r3Text")}
          sheet={<Ledger title={t("landing.sheetCount")} rows={[[t("landing.expected"), "51"], [t("landing.counted"), "48"], [t("landing.variance"), "−3", "neg"], [t("landing.status"), t("landing.waiting")]]} />}
        />
      </section>

      <section id="setups" className="border-t border-[var(--border)] py-20 md:py-24">
        <div className={WRAP}>
          <h2 className="max-w-2xl font-display text-4xl font-medium leading-tight md:text-5xl">{t("landing.setupsTitle")}</h2>
          <p className="mt-4 max-w-2xl text-lg text-[var(--text-secondary)]">{t("landing.setupsText")}</p>
          <Setups />
        </div>
      </section>

      <section className={theme === "dark" ? "border-y border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)]" : "bg-[#1C1B18] text-[#F4F2EC]"}>
        <div className={`${WRAP} flex flex-col items-start justify-between gap-8 py-16 md:flex-row md:items-center`}>
          <div>
            <h2 className="font-display text-4xl font-medium">{t("landing.startTitle")}</h2>
            <p className={`mt-3 ${theme === "dark" ? "text-[var(--text-secondary)]" : "text-[#BDB9AE]"}`}>{t("landing.startText")}</p>
          </div>
          <Link to="/sign-up" className="btn px-5 py-3 text-[15px]" style={{ background: "#F2B84B", color: "#1C1B18" }}>{t("landing.create")}</Link>
        </div>
      </section>

      </main>

      <footer className={`${WRAP} flex flex-wrap justify-between gap-3 py-8 text-sm text-[var(--text-muted)]`}>
        <span>{t("landing.footer", { brand: BRAND.name })}</span>
        <LegalLinks />
        <p className="w-full">{t("landing.cookies")}</p>
      </footer>
    </div>
  );
}
