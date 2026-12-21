import { useEffect } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useOrganization } from "../contexts/OrganizationContext";
import { useTheme } from "../contexts/ThemeContext";
import { brandVars } from "../utils/brandTheme";

/** The organization's logo, brand colour and default theme. */
export function useBranding() {
  const { currentOrgId } = useOrganization();
  return useQuery(api.branding.getBranding, currentOrgId ? { organizationId: currentOrgId } : "skip") ?? null;
}

/** Paints the brand colour into the page's colour variables, and applies the default theme. Mount once, in the app layout. */
export function useApplyBranding() {
  const branding = useBranding();
  const { theme, applyDefaultTheme } = useTheme();
  const color = branding?.brandColor ?? null;
  const defaultTheme = branding?.defaultTheme ?? null;

  useEffect(() => {
    if (!color) return;
    const root = document.documentElement;
    const vars = brandVars(color, theme);
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    return () => {
      for (const name of Object.keys(vars)) root.style.removeProperty(name);
    };
  }, [color, theme]);

  useEffect(() => {
    if (defaultTheme) applyDefaultTheme(defaultTheme);
    // applyDefaultTheme is recreated every render; only the stored default matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultTheme]);

  return branding;
}
