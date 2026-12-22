import { useEffect, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import BrandMark from "../components/BrandMark";
import { BRAND } from "../config/brand";
import legal from "../legal/documents.json";

// Legal text is English only on purpose: a translation of a legal document needs a professional translator.
type Section = { h: string; p?: string[]; ul?: string[]; table?: string[][] };
type Doc = { slug: string; title: string; summary: string; sections: Section[] };
const DOCS = legal.documents as Doc[];

const entity = legal.entity as Record<string, string>;
const fill = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => entity[k] ?? `[${k}]`);

/** Text with [placeholders] marked, so an unfilled detail is impossible to miss. */
function Text({ children }: { children: string }) {
  const parts = fill(children).split(/(\[[^\]]+\])/);
  return (
    <>
      {parts.map((part, i) =>
        /^\[[^\]]+\]$/.test(part) ? (
          <mark key={i} className="rounded bg-[var(--status-warning-bg)] px-1 text-[var(--status-warning-text)]">{part}</mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

function Block({ s }: { s: Section }): ReactNode {
  const [head, ...rows] = s.table ?? [];
  return (
    <section className="mt-10">
      <h2 className="font-display text-2xl font-medium">{s.h}</h2>
      {s.table && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-[var(--surface-subtle)] text-[var(--text-muted)]">
              <tr>{head.map((c) => <th key={c} scope="col" className="px-4 py-2.5 font-medium">{c}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r[0]} className="border-t border-[var(--border-light)] align-top">
                  {r.map((c, i) => <td key={i} className={`px-4 py-2.5 ${i === 0 ? "font-medium" : "text-[var(--text-secondary)]"}`}><Text>{c}</Text></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {s.p?.map((p) => <p key={p} className="mt-4 leading-relaxed text-[var(--text-secondary)]"><Text>{p}</Text></p>)}
      {s.ul && (
        <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed text-[var(--text-secondary)] marker:text-[var(--text-muted)]">
          {s.ul.map((li) => <li key={li}><Text>{li}</Text></li>)}
        </ul>
      )}
    </section>
  );
}

export default function LegalPage({ slug }: { slug: string }) {
  const doc = DOCS.find((d) => d.slug === slug) ?? DOCS[0];
  useEffect(() => {
    document.title = `${doc.title} · ${BRAND.name}`;
    window.scrollTo(0, 0);
  }, [doc.title]);

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-primary)", color: "var(--text-primary)" }}>
      <header className="mx-auto flex h-[72px] max-w-[1120px] items-center justify-between px-6 md:px-8">
        <Link to="/home" className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: "#1C1B18", color: "#F2B84B" }} aria-hidden="true">
            <BrandMark size={17} />
          </span>
          <span className="text-lg font-semibold">{BRAND.name}</span>
        </Link>
        <Link to="/login" className="text-sm hover:underline">Sign in</Link>
      </header>
      <div className="mx-auto grid max-w-[1120px] gap-10 px-6 pb-24 pt-6 md:grid-cols-[200px_1fr] md:px-8">
        <nav aria-label="Legal" className="md:sticky md:top-6 md:self-start">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm md:flex-col md:gap-0.5">
            {DOCS.map((d) => (
              <li key={d.slug}>
                <NavLink
                  to={`/${d.slug}`}
                  className={({ isActive }) =>
                    `block rounded-md py-1.5 md:px-3 ${isActive ? "font-medium text-[var(--text-primary)] md:bg-[var(--surface)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`
                  }
                >
                  {d.title}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <main id="main-content" className="min-w-0 max-w-[720px]">
          <h1 className="font-display text-4xl font-medium md:text-5xl">{doc.title}</h1>
          <p className="mt-3 text-lg text-[var(--text-secondary)]">{doc.summary}</p>
          <p className="mt-2 text-sm text-[var(--text-muted)]">Last updated {legal.updated}</p>
          {!legal.reviewed && (
            <p className="mt-6 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-3 text-sm text-[var(--status-warning-text)]">
              Draft. This text has not yet been reviewed by a lawyer, and details in brackets still need to be filled in.
            </p>
          )}
          {doc.sections.map((s) => <Block key={s.h} s={s} />)}
        </main>
      </div>
    </div>
  );
}
