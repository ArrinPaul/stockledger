import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { parseSetup } from "./lib/setupFile";
import { WIDGET_REQUIRED_ROLES } from "./dashboardLayouts";
import { expectConvexError, seedWorld } from "./test.setup";

describe("custom field rules", () => {
  const base = { entityType: "item" as const, required: false };

  it("refuses a field whose own rules would refuse every item", async () => {
    const { a } = await seedWorld();
    const make = (extra: object) =>
      a.as.ADMIN.mutation(api.customFields.createCustomField, { organizationId: a.orgId, ...base, name: "Weight", fieldType: "number", ...extra });
    await expectConvexError(make({ defaultValue: "heavy" }), /default value does not fit/);
    await expectConvexError(make({ min: 10, max: 5 }), /minimum cannot be above/);
    await expectConvexError(make({ min: 1, max: 5, defaultValue: 9 }), /default value does not fit/);
    const id = await make({ min: 1, max: 5, defaultValue: 2 });
    await expectConvexError(a.as.ADMIN.mutation(api.customFields.updateCustomField, { id, min: 6 }), /minimum cannot be above/);
    await expectConvexError(a.as.ADMIN.mutation(api.customFields.updateCustomField, { id, min: 3 }), /default value does not fit/);
  });

  it("compares unique values without capitals, and refuses unique while values repeat", async () => {
    const { a } = await seedWorld();
    const id = await a.as.ADMIN.mutation(api.customFields.createCustomField, { organizationId: a.orgId, ...base, name: "Tag", fieldType: "text" });
    const item = (name: string, tag: string) =>
      a.as.ADMIN.mutation(api.items.createItem, { organizationId: a.orgId, name, quantity: 1, status: "STORED", customFields: { tag } });
    await item("One", "dup");
    await item("Two", "DUP");
    await expectConvexError(a.as.ADMIN.mutation(api.customFields.updateCustomField, { id, unique: true }), /cannot be unique yet/);
    const other = await a.as.ADMIN.mutation(api.customFields.createCustomField, { organizationId: a.orgId, ...base, name: "Code", fieldType: "text", unique: true });
    expect(other).toBeTruthy();
    const coded = (name: string, code: string) =>
      a.as.ADMIN.mutation(api.items.createItem, { organizationId: a.orgId, name, quantity: 1, status: "STORED", customFields: { code } });
    await coded("Three", "x1");
    await expectConvexError(coded("Four", "X1"), /must be unique/);
  });

  it("refuses a day that does not exist", async () => {
    const { a } = await seedWorld();
    await a.as.ADMIN.mutation(api.customFields.createCustomField, { organizationId: a.orgId, ...base, name: "Checked", fieldType: "date" });
    const item = (name: string, checked: string) =>
      a.as.ADMIN.mutation(api.items.createItem, { organizationId: a.orgId, name, quantity: 1, customFields: { checked } });
    await expectConvexError(item("Bad", "2027-02-31"), /must be a date/);
    await item("Good", "2028-02-29");
  });

  it("brings a removed field back, and gives a different kind of field its own key", async () => {
    const { t, a } = await seedWorld();
    const make = (fieldType: "text" | "number") =>
      a.as.ADMIN.mutation(api.customFields.createCustomField, { organizationId: a.orgId, ...base, name: "Grade", fieldType });
    const first = await make("text");
    await expectConvexError(make("text"), /already exists/);
    await a.as.ADMIN.mutation(api.customFields.deleteCustomField, { id: first });
    expect(await make("text")).toBe(first);
    await a.as.ADMIN.mutation(api.customFields.deleteCustomField, { id: first });
    const number = await make("number");
    expect((await t.run((ctx) => ctx.db.get(number)))?.key).toBe("grade_2");
  });
});

describe("categories and units", () => {
  it("refuses the same name twice, also in other capitals, and renames", async () => {
    const { t, a } = await seedWorld();
    const org = { organizationId: a.orgId };
    const tools = await a.as.ADMIN.mutation(api.itemCategories.createCategory, { ...org, name: "Tools" });
    await expectConvexError(a.as.ADMIN.mutation(api.itemCategories.createCategory, { ...org, name: "TOOLS" }), /already a category/);
    await a.as.ADMIN.mutation(api.itemCategories.createCategory, { ...org, name: "Tools", parentId: tools });
    await a.as.ADMIN.mutation(api.itemCategories.updateCategory, { id: tools, name: "tools" });

    const unit = { ...org, name: "Crate", symbol: "crt", baseUnitSymbol: "pcs", conversionFactor: 12 };
    const id = await a.as.ADMIN.mutation(api.units.createUnit, unit);
    await expectConvexError(a.as.ADMIN.mutation(api.units.createUnit, { ...unit, symbol: "CRT" }), /already exists/);
    await expectConvexError(a.as.ADMIN.mutation(api.units.createUnit, { ...unit, symbol: "big", conversionFactor: 1e308 }), /Conversion factor/);
    await a.as.ADMIN.mutation(api.units.renameUnit, { id, name: "Big crate" });
    expect((await t.run((ctx) => ctx.db.get(id)))?.name).toBe("Big crate");
    await expectConvexError(a.as.OPERATOR.mutation(api.units.renameUnit, { id, name: "Mine" }), /permission|role|allowed/i);
  });
});

describe("templates and setup files", () => {
  it("undo keeps what was changed after the template", async () => {
    const { t, a } = await seedWorld();
    const org = { organizationId: a.orgId };
    const set = (patch: object) => a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, ...patch });
    await set({ industry: "GENERAL", customDomainConfig: { terms: { item: "Thing", warehouse: "Shed" } } });
    await a.as.ADMIN.mutation(api.templates.applyTemplate, { ...org, templateId: "construction", replaceDashboard: true });
    const applied = await t.run((ctx) => ctx.db.get(a.orgId));
    // After the template: a new word for a warehouse and a status label
    await set({ customDomainConfig: { terms: { ...applied?.customDomainConfig?.terms, warehouse: "Yard" }, statusLabels: { AVAILABLE: "Ready" } } });
    await a.as.ADMIN.mutation(api.templates.revertTemplate, org);
    const after = await t.run((ctx) => ctx.db.get(a.orgId));
    expect(after?.industry).toBe("GENERAL");
    expect(after?.customDomainConfig).toEqual({ terms: { item: "Thing", warehouse: "Yard" }, statusLabels: { AVAILABLE: "Ready" } });
  });

  it("a workspace's own export can be imported, and one that is too big says so", async () => {
    const { t, a } = await seedWorld();
    await t.run(async (ctx) => {
      await ctx.db.patch(a.orgId, { customDomainConfig: { terms: { item: "x".repeat(60) } } });
      for (let i = 0; i < 150; i++) await ctx.db.insert("itemCategories", { organizationId: a.orgId, name: `Category ${i}`, createdAt: 0, updatedAt: 0 });
      await ctx.db.insert("unitDefinitions", { organizationId: a.orgId, name: "u".repeat(90), symbol: "averylongsymbol", baseUnitSymbol: "pcs", conversionFactor: 1, createdAt: 0, updatedAt: 0 });
      await ctx.db.insert("customFieldDefinitions", { organizationId: a.orgId, entityType: "item", name: "2nd name", key: "2nd_name", fieldType: "text", required: false, archived: false, version: 1, createdAt: 0, updatedAt: 0 });
    });
    const file = await a.as.ADMIN.query(api.templates.exportSetup, { organizationId: a.orgId });
    expect(file.categories.length).toBeGreaterThanOrEqual(150);
    expect(parseSetup(JSON.stringify(file), Object.keys(WIDGET_REQUIRED_ROLES))).toMatchObject({ ok: true });
    await t.run(async (ctx) => {
      for (let i = 0; i < 400; i++) await ctx.db.insert("itemCategories", { organizationId: a.orgId, name: `More ${i}`, createdAt: 0, updatedAt: 0 });
    });
    await expectConvexError(a.as.ADMIN.query(api.templates.exportSetup, { organizationId: a.orgId }), /at most 500 categories/);
  });
});

it("refuses a time zone, currency or language that does not exist, and very long names", async () => {
  const { a } = await seedWorld();
  const set = (patch: object) => a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, ...patch });
  await expectConvexError(set({ timezone: "Mars/Phobos" }), /Unknown time zone/);
  await expectConvexError(set({ timezone: "" }), /Unknown time zone/);
  await expectConvexError(set({ currency: "ZZZ" }), /Currency/);
  await expectConvexError(set({ locale: "xx" }), /language/);
  await expectConvexError(set({ customDomainConfig: { terms: { item: "x".repeat(41) } } }), /at most 40/);
  await set({ timezone: "Asia/Kolkata", currency: "inr", locale: "hi" });
});
