import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { WORKSPACE_TEMPLATES } from "./lib/templates";
import { WIDGET_REQUIRED_ROLES } from "./dashboardLayouts";
import { expectConvexError, seedWorld } from "./test.setup";

describe("template data", () => {
  it("every template only uses widgets that exist, valid sizes and unique ids", () => {
    for (const t of WORKSPACE_TEMPLATES) {
      const ids = new Set<string>();
      for (const w of t.dashboard) {
        expect(WIDGET_REQUIRED_ROLES[w.type], `${t.id}: ${w.type}`).toBeDefined();
        expect([1, 2]).toContain(w.w);
        expect(w.h).toBeGreaterThanOrEqual(1);
        expect(w.h).toBeLessThanOrEqual(4);
        expect(ids.has(w.id), `${t.id}: duplicate ${w.id}`).toBe(false);
        ids.add(w.id);
      }
      expect(t.dashboard.length).toBeLessThanOrEqual(30);
      for (const f of t.customFields) expect(f.key).toMatch(/^[a-z][a-z0-9_]*$/);
      for (const f of t.customFields.filter((x) => x.fieldType === "select")) expect(f.options?.length).toBeGreaterThan(0);
    }
    expect(new Set(WORKSPACE_TEMPLATES.map((t) => t.id)).size).toBe(WORKSPACE_TEMPLATES.length);
  });
});

describe("every template can be applied", () => {
  it("applies on a fresh organization and adds exactly what it lists", async () => {
    for (const tpl of WORKSPACE_TEMPLATES) {
      const { a } = await seedWorld();
      const res = await a.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: tpl.id, replaceDashboard: true, setModules: true });
      expect(res.added.categories, tpl.id).toBe(tpl.categories.length);
      expect(res.added.fields, tpl.id).toBe(tpl.customFields.length);
      expect(res.added.rules, tpl.id).toBe(tpl.alertRules.length);
    }
  });

  it("the new templates use their own words", () => {
    const byId = (id: string) => WORKSPACE_TEMPLATES.find((x) => x.id === id);
    expect(byId("restaurant")?.terms?.items).toBe("Ingredients");
    expect(byId("garage")?.terms?.items).toBe("Parts");
    expect(byId("construction")?.terms?.allocations).toBe("Issues");
    expect(byId("office-supplies")?.terms?.warehouses).toBe("Store rooms");
    expect(byId("ecommerce")?.industry).toBe("RETAIL");
  });
});

describe("applying a template", () => {
  it("sets the look and adds the starter content", async () => {
    const { t, a } = await seedWorld();
    const res = await a.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: "pharmacy", replaceDashboard: true });
    expect(res.added).toMatchObject({ categories: 6, units: 4, fields: 3, rules: 2 });

    const org = await t.run((ctx) => ctx.db.get(a.orgId));
    expect(org?.industry).toBe("GENERAL");
    expect(org?.customDomainConfig?.terms?.items).toBe("Medicines");
    const layout = await t.run((ctx) => ctx.db.query("dashboardLayouts").collect());
    expect(layout).toHaveLength(1);
    expect(layout[0].templateId).toBe("pharmacy");
    const fields = await t.run((ctx) => ctx.db.query("customFieldDefinitions").collect());
    expect(fields.every((f) => f.required === false && f.organizationId === a.orgId)).toBe(true);
  });

  it("applying twice adds nothing the second time", async () => {
    const { a } = await seedWorld();
    const args = { organizationId: a.orgId, templateId: "agriculture", replaceDashboard: true };
    await a.as.ADMIN.mutation(api.templates.applyTemplate, args);
    const again = await a.as.ADMIN.mutation(api.templates.applyTemplate, args);
    expect(again.added).toEqual({ categories: 0, units: 0, fields: 0, rules: 0 });
  });

  it("does not duplicate or delete what the organization already has", async () => {
    const { t, a } = await seedWorld();
    await t.run(async (ctx) => {
      await ctx.db.insert("itemCategories", { organizationId: a.orgId, name: "grains", createdAt: 1, updatedAt: 1 });
      await ctx.db.insert("itemCategories", { organizationId: a.orgId, name: "My own category", createdAt: 1, updatedAt: 1 });
    });
    const res = await a.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: "agriculture", replaceDashboard: false });
    expect(res.added.categories).toBe(6); // "Grains" matched the existing "grains"
    const names = (await t.run((ctx) => ctx.db.query("itemCategories").collect())).map((c) => c.name);
    expect(names).toContain("My own category");
    expect(names.filter((n) => n.toLowerCase() === "grains")).toHaveLength(1);
  });

  it("leaves the dashboard alone when asked not to replace it", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: "retail", replaceDashboard: false });
    expect(await t.run((ctx) => ctx.db.query("dashboardLayouts").collect())).toHaveLength(0);
  });

  it("is admin only, and refuses an unknown template", async () => {
    const { a } = await seedWorld();
    const args = { organizationId: a.orgId, templateId: "retail", replaceDashboard: true };
    await expectConvexError(a.as.MANAGER.mutation(api.templates.applyTemplate, args), /Permission denied/);
    await expectConvexError(a.as.OPERATOR.mutation(api.templates.applyTemplate, args), /Permission denied/);
    await expectConvexError(a.as.ADMIN.mutation(api.templates.applyTemplate, { ...args, templateId: "nope" }), /Unknown template/);
  });

  it("never touches another organization", async () => {
    const { t, a, b } = await seedWorld();
    await a.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: "cold-chain", replaceDashboard: true });
    const orgB = await t.run((ctx) => ctx.db.get(b.orgId));
    expect(orgB?.industry).not.toBe("COLD_CHAIN");
    const rows = await t.run(async (ctx) => ({
      cats: await ctx.db.query("itemCategories").collect(),
      layouts: await ctx.db.query("dashboardLayouts").collect(),
      apps: await ctx.db.query("templateApplications").collect(),
    }));
    expect(rows.cats.every((c) => c.organizationId === a.orgId)).toBe(true);
    expect(rows.layouts.every((l) => l.organizationId === a.orgId)).toBe(true);
    expect(rows.apps.every((x) => x.organizationId === a.orgId)).toBe(true);
    // an admin of B cannot apply to A
    await expectConvexError(b.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: "retail", replaceDashboard: true }), /./);
  });
});

describe("undoing a template", () => {
  it("puts back the industry, terms and dashboard, and keeps the added content", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.organizations.updateOrganization, {
      id: a.orgId, industry: "RETAIL", customDomainConfig: { terms: { item: "Gadget", items: "Gadgets" } },
    });
    await t.run((ctx) =>
      ctx.db.insert("dashboardLayouts", {
        organizationId: a.orgId, scope: "org", scopeId: "default", widgets: [{ id: "old", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1 }],
        version: 1, createdAt: 1, updatedAt: 1,
      }),
    );

    await a.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: "pharmacy", replaceDashboard: true });
    const state = await a.as.ADMIN.query(api.templates.getTemplateState, { organizationId: a.orgId });
    expect(state).toMatchObject({ templateId: "pharmacy", reverted: false });

    await a.as.ADMIN.mutation(api.templates.revertTemplate, { organizationId: a.orgId });

    const org = await t.run((ctx) => ctx.db.get(a.orgId));
    expect(org?.industry).toBe("RETAIL");
    expect(org?.customDomainConfig?.terms?.items).toBe("Gadgets");
    const layout = await t.run((ctx) => ctx.db.query("dashboardLayouts").collect());
    expect(layout[0].widgets.map((w) => w.id)).toEqual(["old"]);
    expect((await t.run((ctx) => ctx.db.query("itemCategories").collect())).length).toBe(6); // kept
    expect(await a.as.ADMIN.query(api.templates.getTemplateState, { organizationId: a.orgId })).toMatchObject({ reverted: true });
    await expectConvexError(a.as.ADMIN.mutation(api.templates.revertTemplate, { organizationId: a.orgId }), /Nothing to undo/);
  });

  it("removes the dashboard again when there was none before", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: "general", replaceDashboard: true });
    await a.as.ADMIN.mutation(api.templates.revertTemplate, { organizationId: a.orgId });
    expect(await t.run((ctx) => ctx.db.query("dashboardLayouts").collect())).toHaveLength(0);
  });
});
