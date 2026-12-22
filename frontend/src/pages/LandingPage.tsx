import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Moon, Sun } from "lucide-react";
import BrandMark from "../components/BrandMark";
import { useTheme } from "../contexts/ThemeContext";
import { BRAND } from "../config/brand";

/* Public landing page in the Ledger Paper language. Mirrors marketing-site/. */

const INK = "var(--ink)";

function Sheet({ title, children, tilt, stamp }: { title: string; children: ReactNode; tilt?: boolean; stamp?: string }) {
  return (
    <div
      className="relative p-6"
      style={{
        background: "var(--surface)",
        border: "2px solid var(--edge)",
        boxShadow: "6px 6px 0 var(--edge-shadow)",
        transform: tilt ? "rotate(-1.2deg)" : undefined,
      }}
    >
      <h4 className="font-mono text-[11px] font-bold tracking-normal pb-3 mb-2" style={{ borderBottom: "2px solid var(--edge)" }}>
        {title}
      </h4>
      {children}
      {stamp && (
        <span
          aria-hidden="true"
          className="absolute -bottom-6 right-2 font-mono font-bold text-sm tracking-normal px-4 py-2"
          style={{ color: "#C8442B", border: "3px solid #C8442B", background: "var(--bg-primary)", transform: "rotate(-3deg)" }}
        >
          {stamp}
        </span>
      )}
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "neg" }) {
  return (
    <div className="flex justify-between py-2.5 font-mono text-[13px]" style={{ borderBottom: "1px dashed var(--border)" }}>
      <span>{label}</span>
      <b style={{ color: tone === "neg" ? "#C8442B" : undefined }}>{value}</b>
    </div>
  );
}

function Meter({ label, text, pct, full }: { label: string; text: string; pct: number; full?: boolean }) {
  return (
    <div className="py-1.5">
      <div className="flex justify-between font-mono text-xs" style={{ color: "var(--text-secondary)" }}>
        <span>{label}</span>
        <span>{text}</span>
      </div>
      <div className="h-4 mt-1" style={{ border: "2px solid var(--edge)", background: "var(--surface)" }}>
        <div
          className="h-full"
          style={{
            width: `${pct}%`,
            background: `repeating-linear-gradient(135deg, ${full ? "#C8442B" : INK} 0 6px, ${full ? "#A5321D" : "#3A3528"} 6px 12px)`,
          }}
        />
      </div>
    </div>
  );
}

function Eyebrow({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <p className="font-mono text-xs font-bold tracking-normal" style={{ color: dark ? "#F2B84B" : "#C8442B" }}>
      {children}
    </p>
  );
}

const btnBase = "inline-flex items-center px-6 py-3.5 font-mono text-sm font-bold transition-colors";

export default function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  return (
    <div className="min-h-screen" style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}>
      <header className="max-w-[1180px] mx-auto px-6 h-[72px] flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="w-8 h-8 flex items-center justify-center" style={{ background: "#F2B84B", color: "#1D1A14" }} aria-hidden="true">
            <BrandMark size={17} />
          </span>
          <span className="font-display font-bold text-xl">{BRAND.name}</span>
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-6 font-mono text-[13px] font-semibold">
          <a href="#idea" className="hidden md:inline hover:underline">The idea</a>
          <a href="#gates" className="hidden md:inline hover:underline">What it refuses</a>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="w-9 h-9 rounded-full flex items-center justify-center"
            style={{ border: "2px solid var(--ink)" }}
          >
            {theme === "dark" ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          </button>
          <Link to="/login" className="hover:underline">Sign in</Link>
          <Link to="/sign-up" className="px-4 py-2" style={{ background: INK, color: "var(--surface)" }}>
            Create workspace
          </Link>
        </nav>
      </header>

      <section className="max-w-[1180px] mx-auto px-6 pt-10 pb-24 grid lg:grid-cols-[1.35fr_1fr] gap-14 items-start">
        <div>
          <Eyebrow>Inventory and warehouse software</Eyebrow>
          <h1 className="font-display font-bold text-5xl md:text-7xl leading-[1.02] tracking-tight mt-4" style={{ textWrap: "balance" }}>
            Know what is on every shelf,{" "}
            <span style={{ background: "linear-gradient(transparent 62%, #F2B84B 62%)" }}>before</span> you promise it.
          </h1>
          <p className="font-display text-xl leading-relaxed mt-6 max-w-xl" style={{ color: "var(--text-secondary)" }}>
            Stockwell is for small operators with one or a few stockrooms. Every unit in, out or moved is written down once,
            and nothing leaves a bay that cannot hold it.
          </p>
          <div className="flex flex-wrap items-center gap-5 mt-9">
            <Link to="/sign-up" className={btnBase} style={{ background: INK, color: "var(--surface)" }}>
              Create workspace
            </Link>
            <Link to="/login" className="font-mono text-sm font-bold underline decoration-[#C8442B] decoration-2 underline-offset-4">
              Open your ledger
            </Link>
          </div>
        </div>
        <div className="space-y-10">
          <Sheet title="Bay B · Tuesday" tilt>
            <Row label="Receive · Pallet 114" value="+240" />
            <Row label="Pick · Order SO-2031" value="−60" tone="neg" />
            <Row label="Move · B-02 → C-07" value="±0" />
            <Row label="Count adjust · approved" value="−3" tone="neg" />
            <Row label="On hand" value="177" />
          </Sheet>
          <Sheet title="Capacity now" stamp="Bay B full · blocked">
            <Meter label="Bay A" text="148 / 240" pct={62} />
            <Meter label="Bay B" text="240 / 240" pct={100} full />
            <Meter label="Cold room" text="38 / 100" pct={38} />
          </Sheet>
        </div>
      </section>

      <section id="idea" style={{ background: "#1D1A14", color: "#F3ECD9" }}>
        <div className="max-w-[1180px] mx-auto px-6 py-20 grid md:grid-cols-2 gap-14 items-center">
          <div>
            <Eyebrow dark>The idea</Eyebrow>
            <h2 className="font-display font-bold text-5xl mt-3">Written down once.</h2>
            <p className="font-display text-xl leading-relaxed mt-5" style={{ color: "#D2C9AF" }}>
              A spreadsheet lets anyone overwrite last week. A ledger does not. Stockwell keeps stock as a list of movements,
              so the number on screen can always be explained.
            </p>
          </div>
          <ol className="space-y-6">
            {[
              ["Every movement is a line.", "Received, picked, moved or adjusted, with who did it and when."],
              ["Mistakes are corrected, not erased.", "A fix is a new line beside the old one, so the history stays honest."],
              ["On hand is just the sum.", "No hidden total to drift away from reality."],
            ].map(([h, d], i) => (
              <li key={h} className="grid grid-cols-[40px_1fr] gap-2">
                <span className="font-mono font-bold" style={{ color: "#E0644A" }}>{`0${i + 1}`}</span>
                <div>
                  <h3 className="font-display font-bold text-xl">{h}</h3>
                  <p className="mt-1" style={{ color: "#D2C9AF" }}>{d}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="gates" className="max-w-[1180px] mx-auto px-6 py-24 space-y-20">
        <div>
          <Eyebrow>Three things it will not let you do</Eyebrow>
          <h2 className="font-display font-bold text-4xl md:text-5xl mt-3">Say no early, while it is still cheap.</h2>
        </div>
        <div className="grid md:grid-cols-2 gap-14 items-center">
          <div>
            <h3 className="font-display font-bold text-3xl">Overbook a bay.</h3>
            <p className="font-display text-lg mt-3" style={{ color: "var(--text-secondary)" }}>
              Capacity is checked when stock is allocated. If the bay cannot take it, the allocation is refused with the reason,
              before a pallet is on the forklift.
            </p>
          </div>
          <Sheet title="Allocate 60 units to Bay B">
            <Meter label="240 of 240 used" text="0 free" pct={100} full />
            <p className="font-mono text-xs mt-3 font-bold" style={{ color: "#C8442B" }}>Refused · Bay B has 0 units free</p>
          </Sheet>
        </div>
        <div className="grid md:grid-cols-2 gap-14 items-center">
          <Sheet title="Trace · Lot 8841 · Recalled">
            <Row label="Bay B · bin B-02" value="120" />
            <Row label="Bay C · bin C-07" value="48" />
            <Row label="Cold room" value="12" />
            <Row label="Open orders" value="2" tone="neg" />
          </Sheet>
          <div>
            <h3 className="font-display font-bold text-3xl">Ship a lot that was recalled.</h3>
            <p className="font-display text-lg mt-3" style={{ color: "var(--text-secondary)" }}>
              Lots and serial numbers are tracked from receipt to shipment. Search one lot and see every bay it sits in and every
              open order that includes it.
            </p>
          </div>
        </div>
        <div className="grid md:grid-cols-2 gap-14 items-center">
          <div>
            <h3 className="font-display font-bold text-3xl">Fix a count without a second pair of eyes.</h3>
            <p className="font-display text-lg mt-3" style={{ color: "var(--text-secondary)" }}>
              A cycle count produces a proposed adjustment. A manager reviews it before stock changes, and the approval is
              recorded in the audit log.
            </p>
          </div>
          <Sheet title="Cycle count · Bin C-07">
            <Row label="Expected" value="51" />
            <Row label="Counted" value="48" />
            <Row label="Variance" value="−3" tone="neg" />
            <Row label="Status" value="Waiting for a manager" />
          </Sheet>
        </div>
      </section>

      <section style={{ background: "#1D1A14", color: "#F3ECD9" }}>
        <div className="max-w-[1180px] mx-auto px-6 py-20">
          <Eyebrow dark>Early access</Eyebrow>
          <h2 className="font-display font-bold text-5xl mt-3 max-w-2xl">Start your own ledger.</h2>
          <p className="font-display text-xl mt-4 max-w-xl" style={{ color: "#D2C9AF" }}>
            Admin, Manager and Operator roles. Each organization sees only its own stock.
          </p>
          <Link to="/sign-up" className={`${btnBase} mt-8`} style={{ background: "#F2B84B", color: "#1D1A14" }}>
            Create workspace
          </Link>
        </div>
      </section>

      <footer className="max-w-[1180px] mx-auto px-6 py-8 font-mono text-xs flex flex-wrap justify-between gap-3" style={{ color: "var(--text-muted)" }}>
        <span>{BRAND.name} · inventory and warehouse software for small operators</span>
        <span className="flex gap-5">
          <Link to="/login" className="underline">Sign in</Link>
          <Link to="/sign-up" className="underline">Create workspace</Link>
        </span>
      </footer>
    </div>
  );
}
