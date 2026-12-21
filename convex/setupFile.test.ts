import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { WIDGET_REQUIRED_ROLES } from "./dashboardLayouts";
import { parseSetup, SETUP_MAX_BYTES } from "./lib/setupFile";
import { WORKSPACE_TEMPLATES } from "./lib/templates";
import { expectConvexError, seedWorld } from "./test.setup";

const WIDGETS = Object.keys(WIDGET_REQUIRED_ROLES);
const file = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ format: "stockledger-setup", version: 1, industry: "RETAIL", ...over });
const bad = (raw: string) => {
  const r = parseSetup(raw, WIDGETS);
  expect(r.ok).toBe(false);
  return r.ok ? "" : r.error;
};

describe("reading a setup file", () => {
  it("accepts a minimal file and every built-in template written out as a file", () => {
    expect(parseSetup(file(), WIDGETS).ok).toBe(true);
    for (const t of WORKSPACE_TEMPLATES) {
      const r = parseSetup(JSON.stringify({ format: "stockledger-setup", version: 1, ...t, id: undefined }), WIDGETS);
      expect(r.ok, `${t.id}: ${r.ok ? "" : r.error}`).toBe(true);
    }
  });

  it("a file without modules means all modules, not none", () => {
    const r = parseSetup(file(), WIDGETS);
    expect(r.ok && r.template.modules.length).toBe(6);
  });

  it("refuses anything that is not plain, known data", () => {
    expect(bad("not json")).toMatch(/valid JSON/);
    expect(bad("[]")).toMatch(/one JSON object/);
    expect(bad(JSON.stringify({ format: "other", version: 1, industry: "RETAIL" }))).toMatch(/not a StockLedger/);
    expect(bad(file({ version: 2 }))).toMatch(/version/);
    expect(bad(file({ industry: "SPACE" }))).toMatch(/industry/);
    // things a setup file must never carry
    for (const key of ["users", "apiKeys", "webhooks", "secret", "script", "organizationId"]) {
      expect(bad(file({ [key]: [] }))).toMatch(new RegExp(`"${key}" is not allowed`));
    }
    expect(bad(file({ dashboard: [{ id: "a", type: "run_code", x: 0, y: 0, w: 1, h: 1 }] }))).toMatch(/unknown widget/);
    expect(bad(file({ dashboard: [{ id: "a", type: "kpi_strip", x: 0, y: 0, w: 1, h: 1, config: { url: "http://x" } }] }))).toMatch(/not allowed/);
    expect(bad(file({ customFields: [{ name: "X", key: "Bad Key", fieldType: "text" }] }))).toMatch(/key must be/);
    expect(bad(file({ customFields: [{ name: "X", key: "x", fieldType: "reference" }] }))).toMatch(/not supported/);
    expect(bad(file({ customFields: [{ name: "X", key: "x", fieldType: "select" }] }))).toMatch(/at least one option/);
    expect(bad(file({ modules: ["lots", "magic"] }))).toMatch(/not a known module/);
    expect(bad(file({ categories: ["ok", "bad\u0000name"] }))).toMatch(/hidden characters/);
    expect(bad(file({ categories: Array.from({ length: 101 }, (_, i) => `c${i}`) }))).toMatch(/at most 100/);
    expect(bad(file({ units: [{ name: "x", symbol: "x", baseUnitSymbol: "x", conversionFactor: 0 }] }))).toMatch(/positive/);
    expect(bad("x".repeat(SETUP_MAX_BYTES + 1))).toMatch(/too large/);
  });
});

describe("sharing a setup between organizations", () => {
  it("exports the look and starter content and imports it elsewhere, without people, keys or hooks", async () => {
    const { t, a, b } = await seedWorld();
    await a.as.ADMIN.mutation(api.integrations.createWebhook, { organizationId: a.orgId, url: "https://example.com/hook", events: ["*"] });
    await a.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: "pharmacy", replaceDashboard: true, setModules: true });

    const out = await a.as.ADMIN.query(api.templates.exportSetup, { organizationId: a.orgId });
    const text = JSON.stringify(out);
    expect(Object.keys(out).sort()).toEqual(["alertRules", "categories", "customFields", "dashboard", "format", "industry", "modules", "name", "terms", "units", "version"]);
    expect(text).not.toMatch(/example\.com|secret|passwordHash|email/i);
    expect(out.categories).toContain("Syrups");

    const res = await b.as.ADMIN.mutation(api.templates.importSetup, { organizationId: b.orgId, setup: text, replaceDashboard: true, setModules: true });
    expect(res.added.categories).toBe(6);
    const orgB = await t.run((ctx) => ctx.db.get(b.orgId));
    expect(orgB?.customDomainConfig?.terms?.items).toBe("Medicines");
    expect(orgB?.enabledModules).toEqual(["lots", "cycleCounts", "aiInsights"]);
    expect(await t.run((ctx) => ctx.db.query("webhooks").collect())).toHaveLength(1); // still only A's

    // importing the same file again changes nothing
    const again = await b.as.ADMIN.mutation(api.templates.importSetup, { organizationId: b.orgId, setup: text, replaceDashboard: true, setModules: true });
    expect(again.added).toEqual({ categories: 0, units: 0, fields: 0, rules: 0 });
    // and it can be undone like any template
    await b.as.ADMIN.mutation(api.templates.revertTemplate, { organizationId: b.orgId });
    expect((await t.run((ctx) => ctx.db.get(b.orgId)))?.customDomainConfig?.terms?.items).toBe("Medicines"); // undo restores the state before the second import, which was already applied
  });

  it("is admin only and rejects bad files with a clear message", async () => {
    const { a } = await seedWorld();
    const args = { organizationId: a.orgId, setup: file(), replaceDashboard: false };
    await expectConvexError(a.as.MANAGER.mutation(api.templates.importSetup, args), /Permission denied/);
    await expectConvexError(a.as.MANAGER.query(api.templates.exportSetup, { organizationId: a.orgId }), /Permission denied/);
    await expectConvexError(a.as.ADMIN.mutation(api.templates.importSetup, { ...args, setup: file({ users: [] }) }), /not allowed in a setup file/);
    await expectConvexError(a.as.ADMIN.mutation(api.templates.importSetup, { ...args, setup: "x".repeat(SETUP_MAX_BYTES + 1) }), /too large/);
  });

  it("never changes another organization", async () => {
    const { t, a, b } = await seedWorld();
    await a.as.ADMIN.mutation(api.templates.importSetup, { organizationId: a.orgId, setup: file({ categories: ["Only A"] }), replaceDashboard: false });
    expect((await t.run((ctx) => ctx.db.query("itemCategories").collect())).every((c) => c.organizationId === a.orgId)).toBe(true);
    await expectConvexError(b.as.ADMIN.mutation(api.templates.importSetup, { organizationId: a.orgId, setup: file(), replaceDashboard: false }), /./);
  });
});
