import { useCallback, useEffect, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Modal from "./Modal";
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
    <section className="mt-8">
      <h3 className="font-display text-xl font-medium">{s.h}</h3>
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

/**
 * One legal document over whatever page is open. App.tsx shows it when the address is the document's slug, so a
 * policy can still be linked to and shared; opened that way it sits over the landing page.
 */
export default function LegalPopup({ slug }: { slug: string }) {
  const navigate = useNavigate();
  const opened = !!(useLocation().state as { background?: unknown } | null)?.background;
  const doc = DOCS.find((d) => d.slug === slug) ?? DOCS[0];
  useEffect(() => {
    const before = document.title;
    document.title = `${doc.title} · ${BRAND.name}`;
    return () => { document.title = before; };
  }, [doc.title]);
  // Back to the page underneath, or to the landing page when the address was opened directly.
  const close = useCallback(() => (opened ? navigate(-1) : navigate("/home", { replace: true })), [opened, navigate]);

  return (
    <Modal open onClose={close} title={doc.title} wide>
      <p className="text-[var(--text-secondary)]">{doc.summary}</p>
      <p className="mt-2 text-sm text-[var(--text-muted)]">Last updated {legal.updated}</p>
      {!legal.reviewed && (
        <p className="mt-5 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-3 text-sm text-[var(--status-warning-text)]">
          Draft. This text has not yet been reviewed by a lawyer, and details in brackets still need to be filled in.
        </p>
      )}
      {doc.sections.map((s) => <Block key={s.h} s={s} />)}
    </Modal>
  );
}
