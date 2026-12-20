import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { insertWarehouse, seedWorld } from "./test.setup";

// The daily jobs used to read a whole table in one run, which stops working at about 16,000 documents.
// They now take a small page and schedule themselves for the next one.

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("reconcileWarehouseCapacity", () => {
  it("repairs drift in warehouses beyond the first page (25 warehouses, page of 10)", async () => {
    const { t, a } = await seedWorld();
    const ids: Id<"warehouses">[] = [];
    for (let i = 0; i < 25; i++) {
      const id = await insertWarehouse(t, a.orgId, { name: `W${i}`, totalCapacity: 100 });
      ids.push(id);
    }
    // every warehouse claims 40 used while holding no allocations: all 25 have drifted
    await t.run(async (ctx) => {
      for (const id of ids) await ctx.db.patch(id, { usedCapacity: 40 });
    });

    const first = await t.mutation(internal.warehouses.reconcileWarehouseCapacity, {});
    expect(first.checked).toBe(10); // one page only, the rest is scheduled
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const rows = await t.run((ctx) => ctx.db.query("warehouses").collect());
    expect(rows.filter((w) => w.usedCapacity === 0)).toHaveLength(25);
  });
});

describe("scanExpiringAllocations", () => {
  it("visits every organization, five at a time", async () => {
    const { t } = await seedWorld();
    await t.run(async (ctx) => {
      for (let i = 0; i < 12; i++) await ctx.db.insert("organizations", { name: `Org ${i}`, createdAt: Date.now(), updatedAt: Date.now() } as never);
    });
    await t.mutation(internal.alerts.scanExpiringAllocations, {});
    // 13 organizations, 5 per page: the first run must have queued the next page rather than read them all
    const queued = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(queued).toHaveLength(1);
    await expect(t.finishAllScheduledFunctions(vi.runAllTimers)).resolves.toBeUndefined();
  });
});

describe("cleanupExpiredCache", () => {
  it("removes only expired rows, and keeps going past one batch of 500", async () => {
    const { t, a } = await seedWorld();
    const now = Date.now();
    await t.run(async (ctx) => {
      for (let i = 0; i < 620; i++) {
        await ctx.db.insert("aiCache", {
          organizationId: a.orgId, cacheKey: `old-${i}`, result: {}, computedAt: now - 10_000, expiresAt: now - 1000 - i,
        } as never);
      }
      await ctx.db.insert("aiCache", { organizationId: a.orgId, cacheKey: "fresh", result: {}, computedAt: now, expiresAt: now + 60_000 } as never);
    });
    const deleted = await t.mutation(internal.aiCache.cleanupExpiredCache, {});
    expect(deleted).toBe(500);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const left = await t.run((ctx) => ctx.db.query("aiCache").collect());
    expect(left.map((r) => r.cacheKey)).toEqual(["fresh"]);
  });
});
