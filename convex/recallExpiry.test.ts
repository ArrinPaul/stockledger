import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { daysLeft, todayIn } from "./lib/expiry";
import { expectConvexError, insertItem, insertWarehouse, seedWorld } from "./test.setup";

const DAY = 86_400_000;
const day = (offset: number) => Math.floor(Date.now() / DAY) * DAY + offset * DAY;

async function world() {
  const w = await seedWorld();
  await w.t.run((ctx) => ctx.db.patch(w.a.orgId, { enabledModules: undefined }));
  const [a, b] = [await insertWarehouse(w.t, w.a.orgId, { name: "Bay A", totalCapacity: 500 }), await insertWarehouse(w.t, w.a.orgId, { name: "Bay B", totalCapacity: 500 })];
  const itemId = await insertItem(w.t, w.a.orgId, { quantity: 50 });
  const org = { organizationId: w.a.orgId };
  const m = w.a.as.MANAGER;
  const lot = (lotNumber: string, quantity: number, x: { expiresAt?: number; serialNumbers?: string[]; warehouseId?: typeof a } = {}) => m.mutation(api.lots.createLot, { ...org, itemId, lotNumber, quantity, ...x });
  const put = (lotId: Awaited<ReturnType<typeof lot>>, quantity: number, warehouseId = a) => m.mutation(api.allocations.allocateItemToWarehouse, { ...org, itemId, lotId, warehouseId, quantity });
  return { ...w, bayA: a, bayB: b, itemId, org, m, lot, put };
}

describe("recall", () => {
  it("finds stock on its way and the customers it was shipped to, and the lot follows what left", async () => {
    const w = await world();
    const lotId = await w.lot("L-1", 10);
    await w.put(lotId, 10);
    await w.m.mutation(api.transfers.createTransfer, { ...w.org, itemId: w.itemId, fromWarehouseId: w.bayA, toWarehouseId: w.bayB, quantity: 4 });
    const id = await w.m.mutation(api.salesOrders.createSalesOrder, { ...w.org, orderNumber: "SO-1", customerName: "Mehta Stores", lines: [{ itemId: w.itemId, warehouseId: w.bayA, quantity: 3 }] });
    await w.m.mutation(api.salesOrders.reserveSalesOrder, { id });
    await w.m.mutation(api.salesOrders.shipSalesOrder, { id });

    const [hit] = await w.m.query(api.lots.recallLookup, { ...w.org, lotNumber: "l-1" });
    expect(hit.locations.map((l) => [l.warehouseName, l.quantity])).toEqual([["Bay A", 3]]);
    expect(hit.inTransit).toMatchObject([{ from: "Bay A", to: "Bay B", quantity: 4 }]);
    expect(hit.shipped).toMatchObject([{ orderNumber: "SO-1", customerName: "Mehta Stores", quantity: 3 }]);
    expect(hit.lot.quantity).toBe(7);

    // Someone limited to Bay B learns that there is more, not where or who.
    await w.t.run((ctx) => ctx.db.insert("warehousePermissions", { organizationId: w.a.orgId, userId: w.a.userIds.OPERATOR, warehouseId: w.bayB, canRead: true, canWrite: true, createdAt: Date.now(), updatedAt: Date.now() }));
    const [limited] = await w.a.as.OPERATOR.query(api.lots.recallLookup, { ...w.org, lotNumber: "L-1" });
    expect(limited).toMatchObject({ locations: [], inTransit: [], shipped: [], hiddenLocations: 3 });
    const seen = await w.a.as.OPERATOR.query(api.transfers.listTransfers, w.org);
    expect(JSON.stringify(seen)).not.toContain("Bay A");
  });

  it("an order whose lot was recalled after it was reserved cannot be picked", async () => {
    const w = await world();
    const lotId = await w.lot("L-1", 5);
    await w.put(lotId, 5);
    const id = await w.m.mutation(api.salesOrders.createSalesOrder, { ...w.org, orderNumber: "SO-1", customerName: "B", lines: [{ itemId: w.itemId, warehouseId: w.bayA, quantity: 5 }] });
    await w.m.mutation(api.salesOrders.reserveSalesOrder, { id });
    await w.m.mutation(api.lots.updateLotStatus, { id: lotId, status: "RECALLED" });
    await expectConvexError(w.m.mutation(api.salesOrders.pickSalesOrder, { id }), /Only 0 of 5/);
  });
});

describe("lots", () => {
  it("refuses more than the lot holds, expired lots, and repeated numbers and serials", async () => {
    const w = await world();
    const small = await w.lot("L-1", 5, { serialNumbers: ["S1", "s1"] });
    await expectConvexError(w.put(small, 6), /only 5 units left/);
    await w.put(small, 5);
    await expectConvexError(w.put(small, 1), /only 0 units left/);
    const old = await w.lot("L-2", 5, { expiresAt: day(-3) });
    await expectConvexError(w.put(old, 1), /expired/);
    await expectConvexError(w.lot("l-1", 1), /already exists/);
    await expectConvexError(w.lot("L-3", 1, { serialNumbers: ["S1"] }), /already on another lot/);
    await expectConvexError(w.lot("L-4", 1, { serialNumbers: ["a", "b"] }), /2 serial numbers but only 1/);
  });
});

describe("expiry", () => {
  it("counts days in the workspace's time zone, and the last day still counts as good", () => {
    const noonUtc = Date.UTC(2026, 2, 5, 20); // already 6 March in Auckland, still 5 March in Los Angeles
    const fifth = Date.UTC(2026, 2, 5);
    expect(daysLeft(fifth, todayIn("America/Los_Angeles", noonUtc))).toBe(0);
    expect(daysLeft(fifth, todayIn("Pacific/Auckland", noonUtc))).toBe(-1);
    expect(daysLeft(fifth, todayIn("not a zone", noonUtc))).toBe(0);
  });

  it("lists held lots and dated stock without a lot, hides other warehouses, and warns about lots not put away", async () => {
    const w = await world();
    await w.lot("OLD", 5, { expiresAt: day(-3), warehouseId: w.bayA });
    const held = await w.lot("HELD", 5, { expiresAt: day(3), warehouseId: w.bayA });
    await w.m.mutation(api.lots.updateLotStatus, { id: held, status: "QA_HOLD" });
    await w.m.mutation(api.allocations.allocateItemToWarehouse, { ...w.org, itemId: w.itemId, warehouseId: w.bayB, quantity: 2, expiresAt: day(5), batchNumber: "B7" });

    const all = await w.m.query(api.lots.listByExpiry, w.org);
    expect(all.rows.map((r) => [r.lotNumber, r.band, r.status, r.useFirst])).toEqual([["OLD", "expired", "ACTIVE", false], ["HELD", "week", "QA_HOLD", false], ["B7", "week", "ACTIVE", true]]);

    await w.t.run((ctx) => ctx.db.insert("warehousePermissions", { organizationId: w.a.orgId, userId: w.a.userIds.OPERATOR, warehouseId: w.bayB, canRead: true, canWrite: true, createdAt: Date.now(), updatedAt: Date.now() }));
    expect((await w.a.as.OPERATOR.query(api.lots.listByExpiry, w.org)).rows.map((r) => r.lotNumber)).toEqual(["B7"]);
    await expectConvexError(w.a.as.OPERATOR.mutation(api.lots.createLot, { ...w.org, itemId: w.itemId, lotNumber: "X", quantity: 1, warehouseId: w.bayA }));

    await w.m.mutation(api.alerts.scanAlerts, w.org);
    const alerts = await w.t.run((ctx) => ctx.db.query("alerts").collect());
    expect(alerts.filter((a) => /Expired Batch.*OLD/.test(a.title))).toHaveLength(1);
  });
});
