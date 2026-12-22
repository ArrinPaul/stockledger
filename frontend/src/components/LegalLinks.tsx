import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import legal from "../legal/documents.json";

/** Opens a legal document as a pop-up and keeps the current page, with anything typed into it, underneath. */
export function LegalLink({ slug, className, children }: { slug: string; className?: string; children?: ReactNode }) {
  const location = useLocation();
  return <Link to={`/${slug}`} state={{ background: location }} className={className}>{children}</Link>;
}

/** Footer links to every legal document. */
export default function LegalLinks() {
  return (
    <span className="flex flex-wrap gap-x-5 gap-y-2">
      {legal.documents.map((d) => (
        <LegalLink key={d.slug} slug={d.slug} className="hover:underline">{d.short}</LegalLink>
      ))}
    </span>
  );
}
