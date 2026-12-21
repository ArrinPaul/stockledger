import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { MODULE_IDS, isModuleEnabled, normalizeModules } from "./lib/modules";
import { WORKSPACE_TEMPLATES } from "./lib/templates";
import { expectConvexError, insertItem, insertWarehouse, seedWorld } from "./test.setup";

describe("module list helpers", () => {
  it("treats a missing list as everything on", () => {
    for (const id of MODULE_IDS) expect(isModuleEnabled(undefined, id)).toBe(true);
    expect(isModuleEnabled([], "lots")).toBe(false);
    expect(isModuleEnabled(["lots"], "lots")).toBe(true);
  });
  it("drops unknown and repeated ids and keeps the fixed order", () => {
    expect(normalizeModules(["webhooks", "bogus", "lots", "lots"])).toEqual(["lots", "webhooks"]);
  });
  it("every template starts with known modules only", () => {
    for (const t of WORKSPACE_TEMPLATES) expect(normalizeModules(t.modules)).toEqual(t.modules);
  });
});

describe("switching modules off", () => {
  const cycleArgs = async (w: Awaited<ReturnType<typeof seedWorld>>) => ({
    organizationId: w.a.orgId,
    warehouseId: await insertWarehouse(w.t, w.a.orgId, { totalCapacity: 100 }),
    targets: [{ entityType: "item" as const, entityId: await insertItem(w.t, w.a.orgId) }],
  });

  it("is admin only", async () => {
    const { a } = await seedWorld();
    await expectConvexError(a.as.MANAGER.mutation(api.modules.setEnabledModules, { organizationId: a.orgId, modules: [] }), /Permission denied/);
    expect(await a.as.ADMIN.mutation(api.modules.setEnabledModules, { organizationId: a.orgId, modules: ["lots", "nope"] })).toEqual(["lots"]);
  });

  it("blocks new writes to a switched-off module, then allows them again when switched back on", async () => {
    const w = await seedWorld();
    const { a } = w;
    const args = await cycleArgs(w);
    await a.as.ADMIN.mutation(api.modules.setEnabledModules, { organizationId: a.orgId, modules: ["lots"] });
    await expectConvexError(a.as.MANAGER.mutation(api.cycleCounts.createCycleCount, args), /cycleCounts module is switched off/);
    await expectConvexError(a.as.ADMIN.mutation(api.integrations.createWebhook, { organizationId: a.orgId, url: "https://example.com/h", events: ["*"] }), /webhooks module is switched off/);

    await a.as.ADMIN.mutation(api.modules.setEnabledModules, { organizationId: a.orgId, modules: ["lots", "cycleCounts"] });
    await expect(a.as.MANAGER.mutation(api.cycleCounts.createCycleCount, args)).resolves.toBeDefined();
  });

  it("leaves another organization alone", async () => {
    const w = await seedWorld();
    await w.a.as.ADMIN.mutation(api.modules.setEnabledModules, { organizationId: w.a.orgId, modules: [] });
    const orgB = await w.t.run((ctx) => ctx.db.get(w.b.orgId));
    expect(orgB?.enabledModules).toBeUndefined();
    await expectConvexError(w.b.as.ADMIN.mutation(api.modules.setEnabledModules, { organizationId: w.a.orgId, modules: [] }), /./);
  });
});

describe("templates and modules", () => {
  it("sets the starting modules only when asked, and undo restores the old list", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: "pharmacy", replaceDashboard: false });
    expect((await t.run((ctx) => ctx.db.get(a.orgId)))?.enabledModules).toBeUndefined();

    await a.as.ADMIN.mutation(api.templates.applyTemplate, { organizationId: a.orgId, templateId: "pharmacy", replaceDashboard: false, setModules: true });
    expect((await t.run((ctx) => ctx.db.get(a.orgId)))?.enabledModules).toEqual(["lots", "cycleCounts", "aiInsights"]);

    await a.as.ADMIN.mutation(api.templates.revertTemplate, { organizationId: a.orgId });
    expect((await t.run((ctx) => ctx.db.get(a.orgId)))?.enabledModules).toBeUndefined();
  });
});
