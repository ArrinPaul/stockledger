import { Link } from "react-router-dom";
import legal from "../legal/documents.json";

/** Footer links to every legal document. */
export default function LegalLinks() {
  return (
    <span className="flex flex-wrap gap-x-5 gap-y-2">
      {legal.documents.map((d) => (
        <Link key={d.slug} to={`/${d.slug}`} className="hover:underline">{d.short}</Link>
      ))}
    </span>
  );
}
