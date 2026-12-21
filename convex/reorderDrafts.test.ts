import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertResource, seedWorld } from "./test.setup";

async function lowStockWorld() {
  const w = await seedWorld();
  const { t, a } = w;
  const supplierA = await t.run((ctx) => ctx.db.insert("suppliers", { name: "Acme", organizationId: a.orgId, createdAt: Date.now(), updatedAt: Date.now() } as never));
  const low1 = await insertResource(t, a.orgId, { name: "Urea", stockQuantity: 5 });
  const low2 = await insertResource(t, a.orgId, { name: "Zinc", stockQuantity: 0 });
  const fine = await insertResource(t, a.orgId, { name: "Lime", stockQuantity: 900 });
  await t.run(async (ctx) => {
    await ctx.db.patch(low1, { supplierId: supplierA, reorderQuantity: 200, unitCost: 2 });
    await ctx.db.patch(low2, { minStockThreshold: 40 });
  });
  return { ...w, supplierA, low1, low2, fine };
}

describe("createReorderDrafts", () => {
  it("drafts one order per low resource and summarises by supplier", async () => {
    const { t, a, low1, low2, fine, supplierA } = await lowStockWorld();
    const r = await a.as.MANAGER.mutation(api.purchaseOrders.createReorderDrafts, { organizationId: a.orgId });
    expect(r.created).toBe(2);
    expect(r.remaining).toBe(0);
    expect(r.bySupplier).toEqual(expect.arrayContaining([
      { supplierId: supplierA, supplierName: "Acme", count: 1 },
      { supplierId: null, supplierName: null, count: 1 },
    ]));
    const pos = await t.run((ctx) => ctx.db.query("purchaseOrders").collect());
    expect(pos.every((p) => p.status === "DRAFT")).toBe(true);
    expect(pos.map((p) => p.resourceId).sort()).toEqual([low1, low2].sort());
    expect(pos.some((p) => p.resourceId === fine)).toBe(false);
    expect(pos.find((p) => p.resourceId === low1)).toMatchObject({ quantity: 200, unitCost: 2, supplierId: supplierA });
    expect(pos.find((p) => p.resourceId === low2)?.quantity).toBe(40); // threshold 40, stock 0, no reorder quantity
  });

  it("pressing it twice does not double up, and open orders are left alone", async () => {
    const { t, a } = await lowStockWorld();
    await a.as.MANAGER.mutation(api.purchaseOrders.createReorderDrafts, { organizationId: a.orgId });
    const again = await a.as.MANAGER.mutation(api.purchaseOrders.createReorderDrafts, { organizationId: a.orgId });
    expect(again.created).toBe(0);
    expect(await t.run((ctx) => ctx.db.query("purchaseOrders").collect())).toHaveLength(2);
  });

  it("does nothing when nothing is low, and writes an audit entry only when it drafted", async () => {
    const { t, a } = await seedWorld();
    await insertResource(t, a.orgId, { name: "Plenty", stockQuantity: 5000 });
    const r = await a.as.ADMIN.mutation(api.purchaseOrders.createReorderDrafts, { organizationId: a.orgId });
    expect(r).toEqual({ created: 0, remaining: 0, bySupplier: [] });
    expect((await t.run((ctx) => ctx.db.query("auditLogs").collect())).filter((l) => l.entityId === "bulk")).toHaveLength(0);
  });

  it("operators cannot, and another organization is rejected", async () => {
    const { a, b } = await lowStockWorld();
    await expectConvexError(a.as.OPERATOR.mutation(api.purchaseOrders.createReorderDrafts, { organizationId: a.orgId }), /Permission denied/);
    await expectConvexError(b.as.ADMIN.mutation(api.purchaseOrders.createReorderDrafts, { organizationId: a.orgId }));
  });
});
