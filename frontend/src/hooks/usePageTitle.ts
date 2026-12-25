import { useEffect } from "react";
import { BRAND } from "../config/brand";

/** The browser tab's title while a page or pop-up is open. */
export function usePageTitle(title: string) {
  useEffect(() => {
    const before = document.title;
    document.title = `${title} · ${BRAND.name}`;
    return () => { document.title = before; };
  }, [title]);
}
