import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { HOLD_LIMITS } from "./lib/usageLimits";
import { expectConvexError, seedWorld } from "./test.setup";

describe("importing files", () => {
  it("the same file twice adds nothing the second time, and says why for every row", async () => {
    const { a } = await seedWorld();
    const org = { organizationId: a.orgId };
    const m = a.as.MANAGER;
    const items = { ...org, rows: [{ name: "Bolt", quantity: 5, sku: "B-1", unitCost: 2 }, { name: "Nut", quantity: 0 }, { name: "nut", quantity: 3 }, { name: "Screw", quantity: 1, sku: "b-1" }] };
    const first = await m.mutation(api.imports.bulkImportItems, items);
    expect(first).toMatchObject({ imported: 2, skipped: 2 });
    expect(first.errors.map((e) => e.row)).toEqual([3, 4]);
    expect(await m.mutation(api.imports.bulkImportItems, items)).toMatchObject({ imported: 0, skipped: 4 });
    expect((await m.query(api.items.listItems, org)).find((i) => i.name === "Bolt")).toMatchObject({ unitCost: 2, quantity: 5 });

    const supplies = { ...org, rows: [{ name: "Tape", type: "PACKAGING" as const, stockQuantity: 5, supplier: "Acme" }] };
    expect((await m.mutation(api.imports.bulkImportResources, supplies)).errors[0].message).toMatch(/no supplier called Acme/);
    await m.mutation(api.suppliers.createSupplier, { ...org, name: "Acme" });
    expect(await m.mutation(api.imports.bulkImportResources, supplies)).toMatchObject({ imported: 1 });
    expect(await m.mutation(api.imports.bulkImportResources, supplies)).toMatchObject({ imported: 0, skipped: 1 });
  });

  it("rows that are left out do not count towards the limit", async () => {
    const { t, a } = await seedWorld();
    const org = { organizationId: a.orgId };
    await t.run((ctx) => ctx.db.insert("usageCounters", { ...org, key: "items", count: HOLD_LIMITS.items - 1 }));
    await t.run(async (ctx) => {
      for (let i = 0; i < 3; i++) await ctx.db.insert("items", { ...org, name: `Old ${i}`, quantity: 0, status: "STORED", createdAt: 1, updatedAt: 1 });
    });
    const res = await a.as.MANAGER.mutation(api.imports.bulkImportItems, { ...org, rows: [{ name: "New", quantity: 1 }, { name: "", quantity: 1 }, { name: "Old 1", quantity: 1 }] });
    expect(res).toMatchObject({ imported: 1, skipped: 2 });
    expect((await t.run((ctx) => ctx.db.query("usageCounters").first()))?.count).toBe(HOLD_LIMITS.items);
  });

  it("one SKU belongs to one item, and one name to one warehouse", async () => {
    const { a } = await seedWorld();
    const org = { organizationId: a.orgId };
    const m = a.as.MANAGER;
    await m.mutation(api.items.createItem, { ...org, name: "Bolt", quantity: 1, sku: "B-1" });
    await expectConvexError(m.mutation(api.items.createItem, { ...org, name: "Other", quantity: 1, sku: "B-1" }), /already used by Bolt/);
    const id = await m.mutation(api.items.createItem, { ...org, name: "Other", quantity: 1 });
    await expectConvexError(m.mutation(api.items.updateItem, { id, sku: "B-1" }), /already used by Bolt/);
    const wh = { ...org, location: "x", totalCapacity: 5 };
    await m.mutation(api.warehouses.createWarehouse, { ...wh, name: "Bay" });
    await expectConvexError(m.mutation(api.warehouses.createWarehouse, { ...wh, name: "bay " }), /already a warehouse/);
  });
});
