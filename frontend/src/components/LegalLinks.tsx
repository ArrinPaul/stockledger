import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";
import type { en } from "../i18n/locales/en";
import legal from "../legal/documents.json";

/** The documents that have a translated name. The texts themselves are in English only. */
export type LegalSlug = keyof typeof en.policies.names;

/** Opens a legal document as a pop-up and keeps the current page, with anything typed into it, underneath. */
export function LegalLink({ slug, className, children }: { slug: string; className?: string; children?: ReactNode }) {
  const location = useLocation();
  return <Link to={`/${slug}`} state={{ background: location }} className={className}>{children}</Link>;
}

/** Footer links to every legal document. */
export default function LegalLinks() {
  const { t } = useTranslation();
  return (
    <span className="flex flex-wrap gap-x-5 gap-y-2">
      {legal.documents.map((d) => (
        <LegalLink key={d.slug} slug={d.slug} className="hover:underline">{t(`policies.short.${d.slug as LegalSlug}`)}</LegalLink>
      ))}
    </span>
  );
}
