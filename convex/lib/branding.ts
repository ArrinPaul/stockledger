// Brand colour rules and contrast maths. Pure (no Convex imports) so the backend and the Settings page agree.

export const BRAND_BACKGROUNDS = { light: "#F3ECD9", dark: "#131312" } as const;
export const MIN_BUTTON_CONTRAST = 3; // WCAG minimum for interface shapes such as a button against the page
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const LOGO_MAX_BYTES = 512 * 1024;

export const isHexColor = (s: string): boolean => /^#[0-9a-fA-F]{6}$/.test(s);

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: [number, number, number]): string {
  const h = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Mix `a` toward `b`: amount 0 gives a, 1 gives b. */
export function mix(a: string, b: string, amount: number): string {
  const ra = hexToRgb(a);
  const rb = hexToRgb(b);
  return rgbToHex([0, 1, 2].map((i) => ra[i] + (rb[i] - ra[i]) * amount) as [number, number, number]);
}

export const BRAND_SURFACES = { light: "#FFFDF6", dark: "#1A1A19" } as const;
export type BrandTheme = "light" | "dark";

/** Contrast of the colour itself against each theme's page background (shown to the admin). */
export function brandContrast(hex: string): { light: number; dark: number } {
  return {
    light: contrastRatio(hex, BRAND_BACKGROUNDS.light),
    dark: contrastRatio(hex, BRAND_BACKGROUNDS.dark),
  };
}

/**
 * The shade of a brand colour to use in one theme: the colour itself when it already reaches `min` against
 * that page, otherwise nudged toward black (light page) or white (dark page) until it does. So any colour
 * an admin picks stays visible, and the hue stays recognisable.
 */
export function shadeFor(hex: string, theme: BrandTheme, min = MIN_BUTTON_CONTRAST): string {
  const bg = BRAND_BACKGROUNDS[theme];
  const target = theme === "light" ? "#000000" : "#FFFFFF";
  for (let step = 0; step <= 25; step++) {
    const candidate = step === 0 ? hex : mix(hex, target, step * 0.04);
    if (contrastRatio(candidate, bg) >= min) return candidate;
  }
  return target;
}

/**
 * The shade to use for a filled button: visible against the page (3:1) and with a readable label on top (4.5:1).
 * Both only improve as the colour moves toward black (light page) or white (dark page), so one loop settles both.
 */
export function buttonShade(hex: string, theme: BrandTheme): string {
  const bg = BRAND_BACKGROUNDS[theme];
  const target = theme === "light" ? "#000000" : "#FFFFFF";
  for (let step = 0; step <= 25; step++) {
    const candidate = step === 0 ? hex : mix(hex, target, step * 0.04);
    if (contrastRatio(candidate, bg) >= MIN_BUTTON_CONTRAST && contrastRatio(candidate, readableOn(candidate)) >= 4.5) return candidate;
  }
  return target;
}

/** Black or white, whichever is easier to read on top of this colour. */
export function readableOn(hex: string): "#FFFFFF" | "#1D1A14" {
  return contrastRatio(hex, "#FFFFFF") >= contrastRatio(hex, "#1D1A14") ? "#FFFFFF" : "#1D1A14";
}
