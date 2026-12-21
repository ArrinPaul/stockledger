import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { BRAND_BACKGROUNDS, buttonShade, contrastRatio, isHexColor, mix, readableOn, shadeFor } from "./lib/branding";
import { expectConvexError, seedWorld } from "./test.setup";

describe("brand colour maths", () => {
  it("matches known contrast ratios", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 0);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
  });
  it("accepts only six-digit hex", () => {
    expect(isHexColor("#C8442B")).toBe(true);
    for (const bad of ["C8442B", "#C84", "#GGGGGG", "red", ""]) expect(isHexColor(bad)).toBe(false);
  });
  it("keeps a colour that already shows and nudges one that does not, per theme", () => {
    expect(shadeFor("#C8442B", "light")).toBe("#C8442B");
    expect(shadeFor("#C8442B", "dark")).toBe("#C8442B");
    for (const hex of ["#F5EFDD", "#1D1A14", "#8A8A80", "#FFFF00", "#000080"]) {
      for (const theme of ["light", "dark"] as const) {
        expect(contrastRatio(shadeFor(hex, theme), BRAND_BACKGROUNDS[theme]), `${hex} on ${theme}`).toBeGreaterThanOrEqual(3);
      }
    }
    expect(shadeFor("#000080", "dark")).not.toBe("#000080"); // dark navy is lifted on the dark page
    expect(shadeFor("#FFFF00", "light")).not.toBe("#FFFF00"); // yellow is darkened on the light page
  });
  it("a filled button is visible on the page and its label is readable, for any colour", () => {
    for (const hex of ["#FFFF00", "#00FF00", "#FF00FF", "#808080", "#C8442B", "#000080", "#123456"]) {
      for (const theme of ["light", "dark"] as const) {
        const shade = buttonShade(hex, theme);
        expect(contrastRatio(shade, BRAND_BACKGROUNDS[theme]), `${hex} ${theme} page`).toBeGreaterThanOrEqual(3);
        expect(contrastRatio(shade, readableOn(shade)), `${hex} ${theme} label`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  it("picks readable text for a button colour", () => {
    expect(readableOn("#FFFF00")).toBe("#1D1A14");
    expect(readableOn("#000080")).toBe("#FFFFFF");
  });
  it("mixes between two colours", () => {
    expect(mix("#000000", "#FFFFFF", 0.5)).toBe("#808080");
  });
});

const png = (bytes = 100, type = "image/png") => new Blob([new Uint8Array(bytes)], { type });

describe("branding settings", () => {
  it("saves a colour and theme, and clears them again", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.branding.setBranding, { organizationId: a.orgId, brandColor: "#c8442b", defaultTheme: "dark" });
    expect(await a.as.OPERATOR.query(api.branding.getBranding, { organizationId: a.orgId })).toEqual({ brandColor: "#C8442B", defaultTheme: "dark", logoUrl: null });
    await a.as.ADMIN.mutation(api.branding.setBranding, { organizationId: a.orgId, brandColor: null, defaultTheme: null });
    const org = await t.run((ctx) => ctx.db.get(a.orgId));
    expect(org?.brandColor).toBeUndefined();
    expect(org?.defaultTheme).toBeUndefined();
  });

  it("refuses bad colours, and non-admins", async () => {
    const { a } = await seedWorld();
    await expectConvexError(a.as.ADMIN.mutation(api.branding.setBranding, { organizationId: a.orgId, brandColor: "red" }), /look like/);
    await expectConvexError(a.as.MANAGER.mutation(api.branding.setBranding, { organizationId: a.orgId, brandColor: "#C8442B" }), /Permission denied/);
    await expectConvexError(a.as.MANAGER.mutation(api.branding.generateLogoUploadUrl, { organizationId: a.orgId }), /Permission denied/);
  });

  it("attaches a good logo and deletes the old file when it is replaced or removed", async () => {
    const { t, a } = await seedWorld();
    const first = await t.run((ctx) => ctx.storage.store(png()));
    await a.as.ADMIN.mutation(api.branding.setBranding, { organizationId: a.orgId, logoStorageId: first });
    expect((await a.as.OPERATOR.query(api.branding.getBranding, { organizationId: a.orgId }))?.logoUrl).toBeTruthy();

    const second = await t.run((ctx) => ctx.storage.store(png(200, "image/webp")));
    await a.as.ADMIN.mutation(api.branding.setBranding, { organizationId: a.orgId, logoStorageId: second });
    expect(await t.run((ctx) => ctx.storage.getUrl(first))).toBeNull();

    await a.as.ADMIN.mutation(api.branding.setBranding, { organizationId: a.orgId, logoStorageId: null });
    expect(await t.run((ctx) => ctx.storage.getUrl(second))).toBeNull();
  });

  it("rejects and deletes a logo of the wrong type or too big", async () => {
    const { t, a } = await seedWorld();
    const svg = await t.run((ctx) => ctx.storage.store(png(50, "image/svg+xml")));
    expect(await a.as.ADMIN.mutation(api.branding.setBranding, { organizationId: a.orgId, logoStorageId: svg })).toEqual({ ok: false, error: "bad_type" });
    expect(await t.run((ctx) => ctx.storage.getUrl(svg))).toBeNull();

    const big = await t.run((ctx) => ctx.storage.store(png(600 * 1024)));
    expect(await a.as.ADMIN.mutation(api.branding.setBranding, { organizationId: a.orgId, logoStorageId: big })).toEqual({ ok: false, error: "too_big" });
    expect(await t.run((ctx) => ctx.storage.getUrl(big))).toBeNull();
  });

  it("never touches another organization", async () => {
    const { t, a, b } = await seedWorld();
    await a.as.ADMIN.mutation(api.branding.setBranding, { organizationId: a.orgId, brandColor: "#C8442B" });
    expect((await t.run((ctx) => ctx.db.get(b.orgId)))?.brandColor).toBeUndefined();
    await expectConvexError(b.as.ADMIN.mutation(api.branding.setBranding, { organizationId: a.orgId, brandColor: "#000000" }), /./);
    await expectConvexError(b.as.OPERATOR.query(api.branding.getBranding, { organizationId: a.orgId }), /./);
  });
});
