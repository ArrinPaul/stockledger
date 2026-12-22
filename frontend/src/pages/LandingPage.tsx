import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Moon, Sun } from "lucide-react";
import BrandMark from "../components/BrandMark";
import { useTheme } from "../contexts/ThemeContext";
import { BRAND } from "../config/brand";
import { WORKSPACE_TEMPLATES, type TemplateAlertRule } from "../../../convex/lib/templates";
import { en } from "../i18n/locales/en";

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

function alertText(r: TemplateAlertRule) {
  const n = r.thresholdValue;
  if (r.ruleType === "LOW_STOCK") return `low stock under ${n}`;
  if (r.ruleType === "EXPIRY_WINDOW") return `expiry within ${n} days`;
  if (r.ruleType === "CAPACITY") return `bay over ${n}% full`;
  return `order ${n} days late`;
}

const Chip = ({ children, mono }: { children: ReactNode; mono?: boolean }) => (
  <span className={`inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[13px] text-[var(--text-primary)] ${mono ? "font-mono" : ""}`}>{children}</span>
);

/** The setup list: point at one (or focus it) to see exactly what applying it changes, read from the real template data. */
function Setups() {
  const [id, setId] = useState(WORKSPACE_TEMPLATES[0].id);
  const index = Math.max(0, WORKSPACE_TEMPLATES.findIndex((x) => x.id === id));
  const t = WORKSPACE_TEMPLATES[index];
  const renames = [
    ["Items", t.terms?.items],
    ["Warehouses", t.terms?.warehouses],
    ["Supplies", t.terms?.resources],
  ].filter(([from, to]) => to && to !== from) as [string, string][];
  const modules = t.modules.map((m) => en.modules.items[m as keyof typeof en.modules.items]?.name ?? m);
  const groups: [string, ReactNode][] = [
    ["Starter categories", t.categories.map((c) => <Chip key={c}>{c}</Chip>)],
    ["Item fields", t.customFields.length ? t.customFields.map((f) => <Chip key={f.key}>{f.name}</Chip>) : <span className="text-sm text-[var(--text-muted)]">None, add your own</span>],
    ["Units", t.units.map((u) => <Chip key={u.symbol} mono>{u.symbol}</Chip>)],
    ["Modules on", modules.length ? modules.map((m) => <Chip key={m}>{m}</Chip>) : <span className="text-sm text-[var(--text-muted)]">Core only</span>],
  ];
  return (
    <div className="mt-12 grid gap-6 lg:grid-cols-[minmax(0,340px)_1fr] lg:gap-10">
      <ul className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0" aria-label="Setups">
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
        <div key={t.id} className="animate-fade-in">
          <p className="font-mono text-xs text-[var(--text-muted)]">Setup {String(index + 1).padStart(2, "0")} of {WORKSPACE_TEMPLATES.length}</p>
          <h3 className="mt-2 font-display text-3xl font-medium leading-tight">{t.name}</h3>
          <p className="mt-2 max-w-xl text-[var(--text-secondary)]">{t.description}</p>

          <div className="mt-6 rounded-xl bg-[var(--surface-subtle)] p-4">
            <p className="text-sm text-[var(--text-muted)]">The app speaks your language</p>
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
              <p className="mt-1 text-[15px]">Keeps the standard words: items, warehouses, supplies</p>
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
              <dt className="text-sm text-[var(--text-muted)]">Alerts switched on</dt>
              <dd className="mt-2 flex flex-wrap gap-1.5">
                {t.alertRules.length ? t.alertRules.map((r) => <Chip key={r.ruleType}>{alertText(r)}</Chip>) : <span className="text-sm text-[var(--text-muted)]">None</span>}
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
    name: "Dashboard",
    line: "Capacity, what is on hand and what is running low, on one screen you arrange yourself.",
    points: ["Drag, resize and colour widgets, with undo", "An organization default, and your own on top", "Updates the moment stock moves"],
    img: "/landing/dashboard.jpg",
    imgDark: "/landing/dashboard-dark.jpg",
    alt: "The Stockwell dashboard with warehouse capacity, item status and stock charts",
  },
  {
    id: "templates",
    name: "Ready setups",
    line: "Eleven setups, from a general warehouse to a pharmacy. See what each changes, apply it, undo it.",
    points: ["Words, dashboard, categories, units and item fields", "A suggested brand colour for each", "Share your own setup as a file"],
    img: "/landing/templates.jpg",
    imgDark: "/landing/templates-dark.jpg",
    alt: "The Templates screen with ready setups for different kinds of stockroom",
  },
  {
    id: "expiry",
    name: "Expiry and first out",
    line: "Active lots soonest first, with the lot to pick next marked for every item.",
    points: ["Expired lots flagged for removal", "Held and recalled lots kept out", "An optional Monday summary email"],
    img: "/landing/expiry.jpg",
    imgDark: "/landing/expiry-dark.jpg",
    alt: "The Expiry page with lots grouped by how soon they expire",
  },
  {
    id: "count",
    name: "Counting on a phone",
    line: "One line at a time with big buttons. The expected quantity stays hidden, so the count is honest.",
    points: ["Saved as you go, so a locked screen loses nothing", "A manager approves before stock changes", "Every approval lands in the audit log"],
    img: "/landing/stock-take.jpg",
    imgDark: "/landing/stock-take-dark.jpg",
    alt: "The stock-take screen on a phone, counting one item",
    phone: true,
  },
  {
    id: "branding",
    name: "Your look and language",
    line: "Your logo and colour on buttons and highlights. Light or dark, English or Hindi, chosen by each person.",
    points: ["Eight ready colours or any hex", "Announcements to the whole team", "Admin, Manager and Operator roles"],
    img: "/landing/branding.jpg",
    imgDark: "/landing/branding-dark.jpg",
    alt: "The Branding screen with a logo slot, ready colours and a default theme",
  },
] as const;

function Tour() {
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
      <div role="tablist" aria-label="Product tour" aria-orientation="vertical" onKeyDown={onKey} className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible">
        {TOUR.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => { tabs.current[i] = el; }}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={i === active}
            aria-controls={`panel-${t.id}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onMouseEnter={() => setActive(i)}
            className={`shrink-0 rounded-xl border px-4 py-3 text-left transition-colors lg:w-full ${i === active ? "border-[var(--border-strong)] bg-[var(--surface)] shadow-[var(--shadow-sm)]" : "border-transparent hover:bg-[var(--surface-subtle)]"}`}
          >
            <span className="flex items-center gap-3">
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{String(i + 1).padStart(2, "0")}</span>
              <span className="text-[15px] font-medium text-[var(--text-primary)]">{t.name}</span>
            </span>
            {i === active && <span className="mt-1.5 hidden pl-8 text-sm leading-relaxed text-[var(--text-secondary)] lg:block">{t.line}</span>}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${item.id}`} aria-labelledby={`tab-${item.id}`} className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 md:p-6">
        <div key={item.id} className="animate-fade-in">
          <ul className="mb-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[var(--text-secondary)]">
            {item.points.map((p) => (
              <li key={p} className="flex items-center gap-2"><Check size={14} className="text-[var(--status-success-text)]" aria-hidden="true" />{p}</li>
            ))}
          </ul>
          {"phone" in item ? (
            <div className="flex justify-center py-2">
              <img src={theme === "dark" ? item.imgDark : item.img} alt={item.alt} width={390} height={780} className="w-[260px] rounded-[28px] border-[6px] border-[var(--ink)] shadow-[0_24px_60px_rgba(28,27,24,0.18)]" />
            </div>
          ) : (
            <img src={theme === "dark" ? item.imgDark : item.img} alt={item.alt} width={1360} height={820} className="block w-full rounded-xl border border-[var(--border)]" />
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
  return (
    <div className="min-h-screen overflow-x-hidden" style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}>
      <header className={`${WRAP} flex h-[72px] items-center justify-between`}>
        <Link to="/" className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-strong)]" style={{ background: "#1C1B18", color: "#F2B84B" }} aria-hidden="true">
            <BrandMark size={17} />
          </span>
          <span className="text-lg font-semibold">{BRAND.name}</span>
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-2 text-sm md:gap-7">
          <a href="#product" className="hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:inline">Product</a>
          <a href="#counts" className="hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:inline">How it counts</a>
          <a href="#setups" className="hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)] md:inline">Setups</a>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            {theme === "dark" ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </button>
          <Link to="/login" className="px-2 hover:underline">Sign in</Link>
          <Link to="/sign-up" className="btn btn-primary">Create workspace</Link>
        </nav>
      </header>

      <section className={`${WRAP} grid items-center gap-12 pb-20 pt-10 lg:pb-32 lg:pt-16 lg:grid-cols-[minmax(0,500px)_1fr] lg:gap-8 lg:pt-14`}>
        <div className="lg:pt-6">
          <p className="text-sm text-[var(--text-muted)]">Inventory software for small warehouses</p>
          <h1 className="mt-4 font-display text-5xl font-medium leading-[1.02] tracking-[-0.02em] md:text-[68px]">
            Know what is on every shelf, before you promise it.
          </h1>
          <p className="mt-6 text-lg leading-relaxed text-[var(--text-secondary)]">
            {BRAND.name} is for small operators with one or a few stockrooms. Every unit in, out or moved is written down once,
            and nothing leaves a bay that cannot hold it.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link to="/sign-up" className="btn btn-primary px-5 py-3 text-[15px]">Create workspace</Link>
            <a href="#counts" className="inline-flex items-center gap-1.5 text-[15px] font-medium hover:underline">
              How it counts <ArrowRight size={16} aria-hidden="true" />
            </a>
          </div>
          <p className="mt-6 text-[13px] text-[var(--text-muted)]">English and Hindi · eleven ready setups · counts on a phone</p>
        </div>
        <div className="relative lg:pl-6">
          <Ledger
            title="Bay B · today"
            rows={[["Receive · pallet 114", "+240"], ["Pick · order SO-2031", "−60", "neg"], ["On hand", "180"]]}
            className="relative z-10 w-[280px] lg:absolute lg:-bottom-24 lg:-left-10"
          />
          <Frame
            src={theme === "dark" ? "/landing/hero-dark.jpg" : "/landing/hero.jpg"}
            alt="The Stockwell dashboard with warehouse capacity, item status and stock charts"
            className="mt-6 lg:mt-0"
          />
        </div>
      </section>

      <section id="product" className="border-t border-[var(--border)] py-20 md:py-24">
        <div className={WRAP}>
          <div className="mb-10 max-w-2xl">
            <h2 className="font-display text-4xl font-medium leading-tight md:text-5xl">One stock book, and the screens around it</h2>
            <p className="mt-4 text-lg text-[var(--text-secondary)]">Switch off what you do not use. Everything here is the real app, not a mock-up.</p>
          </div>
          <Tour />
        </div>
      </section>

      <section id="counts" className="bg-[var(--surface)] py-20 md:py-24">
        <div className={`${WRAP} grid items-center gap-12 md:grid-cols-[1fr_440px]`}>
          <div>
            <h2 className="font-display text-4xl font-medium leading-tight md:text-5xl">Written down once</h2>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-[var(--text-secondary)]">
              A spreadsheet lets anyone overwrite last week. A stock book does not. {BRAND.name} keeps stock as a list of movements,
              so the number on screen can always be explained.
            </p>
            <ol className="mt-8 space-y-5">
              {[
                ["Every movement is a line", "Received, picked, moved or adjusted, with who did it and when."],
                ["Mistakes are corrected, not erased", "A fix is a new line beside the old one, so the history stays honest."],
                ["On hand is just the sum", "No hidden total to drift away from reality."],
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
            title="Bearing 6204 · all movements"
            rows={[["12 Dec · received", "+500"], ["14 Dec · picked SO-2019", "−80", "neg"], ["15 Dec · moved A-01 → B-04", "±0"], ["18 Dec · count adjust", "−3", "neg"], ["On hand", "417"]]}
          />
        </div>
      </section>

      <section className={`${WRAP} space-y-16 py-20 md:py-24`}>
        <h2 className="max-w-2xl font-display text-4xl font-medium leading-tight md:text-5xl">Three things it will not let you do</h2>
        <Refusal
          title="Overbook a bay"
          body="Capacity is checked when stock is allocated. If the bay cannot take it, the allocation is refused with the reason, before a pallet is on the forklift."
          sheet={<Ledger title="Allocate 60 units to Bay B" rows={[["Capacity", "240"], ["Used", "240"], ["Free", "0", "neg"]]} note={<p className="mt-3 font-mono text-xs font-semibold text-[var(--brand-600)]">Refused · Bay B has 0 units free</p>} />}
        />
        <Refusal
          flip
          title="Ship a lot that was recalled"
          body="Lots and serial numbers are tracked from receipt to shipment. Search one lot and see every bay it sits in and every open order that includes it."
          sheet={<Ledger title="Lot 8841 · recalled" rows={[["Bay B · bin B-02", "120"], ["Bay C · bin C-07", "48"], ["Cold room", "12"], ["Open orders", "2", "neg"]]} />}
        />
        <Refusal
          title="Fix a count without a second pair of eyes"
          body="A cycle count produces a proposed adjustment. A manager reviews it before stock changes, and the approval is recorded in the audit log."
          sheet={<Ledger title="Cycle count · bin C-07" rows={[["Expected", "51"], ["Counted", "48"], ["Variance", "−3", "neg"], ["Status", "Waiting for a manager"]]} />}
        />
      </section>

      <section id="setups" className="border-t border-[var(--border)] py-20 md:py-24">
        <div className={WRAP}>
          <h2 className="max-w-2xl font-display text-4xl font-medium leading-tight md:text-5xl">Start from a setup that fits your stockroom</h2>
          <p className="mt-4 max-w-2xl text-lg text-[var(--text-secondary)]">Each one sets the words, the dashboard, starter categories, units, item fields and alert rules. Change anything later.</p>
          <Setups />
        </div>
      </section>

      <section className={theme === "dark" ? "border-y border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)]" : "bg-[#1C1B18] text-[#F4F2EC]"}>
        <div className={`${WRAP} flex flex-col items-start justify-between gap-8 py-16 md:flex-row md:items-center`}>
          <div>
            <h2 className="font-display text-4xl font-medium">Start your own stock book</h2>
            <p className={`mt-3 ${theme === "dark" ? "text-[var(--text-secondary)]" : "text-[#BDB9AE]"}`}>Each organization sees only its own stock. Invite your team when you are ready.</p>
          </div>
          <Link to="/sign-up" className="btn px-5 py-3 text-[15px]" style={{ background: "#F2B84B", color: "#1C1B18" }}>Create workspace</Link>
        </div>
      </section>

      <footer className={`${WRAP} flex flex-wrap justify-between gap-3 py-8 text-sm text-[var(--text-muted)]`}>
        <span>{BRAND.name} · inventory and warehouse software for small operators</span>
        <span className="flex flex-wrap gap-x-5 gap-y-2">
          <Link to="/privacy" className="hover:underline">Privacy</Link>
          <Link to="/terms" className="hover:underline">Terms</Link>
          <Link to="/cookies" className="hover:underline">Cookies and storage</Link>
          <Link to="/security" className="hover:underline">Security</Link>
          <Link to="/dpa" className="hover:underline">Data processing</Link>
          <Link to="/subprocessors" className="hover:underline">Subprocessors</Link>
          <Link to="/accessibility" className="hover:underline">Accessibility</Link>
        </span>
        <p className="w-full">No tracking cookies. The app keeps only what it needs in your browser.</p>
      </footer>
    </div>
  );
}
