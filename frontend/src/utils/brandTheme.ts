import { BRAND_SURFACES, buttonShade, mix, readableOn, shadeFor, type BrandTheme } from "../../../convex/lib/branding";

/** The CSS variables that carry an organization's brand colour, worked out for one theme. */
export function brandVars(hex: string, theme: BrandTheme): Record<string, string> {
  const accent = buttonShade(hex, theme);
  const on = readableOn(accent);
  const toward = theme === "light" ? "#000000" : "#FFFFFF";
  return {
    "--accent": accent,
    "--on-accent": on,
    "--accent-hover": mix(accent, toward, 0.15),
    "--accent-subtle": mix(BRAND_SURFACES[theme], accent, 0.15),
    "--accent-text": shadeFor(accent, theme, 4.5),
    "--brand-btn": accent,
    "--brand-btn-fg": on,
    "--border-focus": accent,
    "--rail-active-bg": accent,
    "--rail-active-text": on,
  };
}
