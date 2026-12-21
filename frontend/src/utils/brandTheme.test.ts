import { describe, expect, it } from "vitest";
import { BRAND_BACKGROUNDS, contrastRatio } from "../../../convex/lib/branding";
import { brandVars } from "./brandTheme";

describe("brandVars", () => {
  it("keeps button, link text and button text readable on both themes for awkward colours", () => {
    for (const hex of ["#FFFF00", "#000080", "#C8442B", "#8A8A80"]) {
      for (const theme of ["light", "dark"] as const) {
        const v = brandVars(hex, theme);
        expect(contrastRatio(v["--accent"], BRAND_BACKGROUNDS[theme]), `${hex} button on ${theme}`).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(v["--accent-text"], BRAND_BACKGROUNDS[theme]), `${hex} link on ${theme}`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(v["--on-accent"], v["--accent"]), `${hex} label on ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
