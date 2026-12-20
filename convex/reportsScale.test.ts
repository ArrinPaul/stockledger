import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { REPORT_ROW_CAP, capped } from "./lib/reportRead";
import { insertItem, insertWarehouse, seedWorld } from "./test.setup";

describe("capped read", () => {
  it("returns every row and no flag when the table fits", async () => {
    const state = { truncated: false };
    const rows = await capped({ take: async (n: number) => [1, 2, 3].slice(0, n) }, state);
    expect(rows).toEqual([1, 2, 3]);
    expect(state.truncated).toBe(false);
  });

  it("returns the cap and sets the flag when there is more", async () => {
    const state = { truncated: false };
    const rows = await capped({ take: async (n: number) => Array.from({ length: n }, (_, i) => i) }, state);
    expect(rows).toHaveLength(REPORT_ROW_CAP);
    expect(state.truncated).toBe(true);
  });
});

describe("reports on a big organization", () => {
  it("returns a flagged partial report instead of failing when there are more allocations than the cap", async () => {
    const { t, a } = await seedWorld();
    const warehouseId = await insertWarehouse(t, a.orgId, { totalCapacity: 1_000_000 });
    const itemId = await insertItem(t, a.orgId, { quantity: 10 });
    await t.run(async (ctx) => {
      for (let i = 0; i < REPORT_ROW_CAP + 5; i++) {
        await ctx.db.insert("allocations", {
          itemId, warehouseId, allocatedQuantity: 1, createdBy: a.userIds.ADMIN, organizationId: a.orgId, createdAt: 1000 + i,
        });
      }
    });
    const r = await a.as.OPERATOR.query(api.reports.getAllocationReport, { organizationId: a.orgId });
    expect(r.truncated).toBe(true);
    expect(r.summary.totalAllocations).toBe(REPORT_ROW_CAP);
  }, 60_000);

  it("a date range is applied by the database: only that range is read, and it is not flagged", async () => {
    const { t, a } = await seedWorld();
    const warehouseId = await insertWarehouse(t, a.orgId, { totalCapacity: 1_000_000 });
    const itemId = await insertItem(t, a.orgId, { quantity: 10 });
    await t.run(async (ctx) => {
      for (let i = 0; i < 20; i++) {
        await ctx.db.insert("allocations", {
          itemId, warehouseId, allocatedQuantity: 2, createdBy: a.userIds.ADMIN, organizationId: a.orgId, createdAt: 1000 * (i + 1),
        });
      }
    });
    const r = await a.as.OPERATOR.query(api.reports.getAllocationReport, { organizationId: a.orgId, startDate: 5000, endDate: 9000 });
    expect(r.summary.totalAllocations).toBe(5); // created at 5000, 6000, 7000, 8000, 9000
    expect(r.truncated).toBe(false);
  });

  it("every report says whether it was cut short", async () => {
    const { a } = await seedWorld();
    const base = { organizationId: a.orgId };
    for (const r of [
      await a.as.OPERATOR.query(api.reports.getWarehouseReport, base),
      await a.as.OPERATOR.query(api.reports.getAllocationReport, base),
      await a.as.OPERATOR.query(api.reports.getResourceUsageReport, base),
      await a.as.OPERATOR.query(api.reports.getItemReport, base),
      await a.as.OPERATOR.query(api.reports.getDashboardSummary, base),
      await a.as.OPERATOR.query(api.reports.getValuationReport, base),
    ]) {
      expect(r.truncated).toBe(false);
    }
  });
});
