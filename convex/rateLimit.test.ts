import { describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { expectConvexError, seedWorld } from "./test.setup";

describe("write-path rate limiting", () => {
  it("rejects the 31st createWarehouse within a minute with a ConvexError", async () => {
    const { a } = await seedWorld();
    for (let i = 0; i < 30; i++) {
      await a.as.ADMIN.mutation(api.warehouses.createWarehouse, {
        name: `W${i}`, location: "L", totalCapacity: 10, organizationId: a.orgId,
      });
    }
    await expectConvexError(
      a.as.ADMIN.mutation(api.warehouses.createWarehouse, { name: "over", location: "L", totalCapacity: 10, organizationId: a.orgId }),
      /Too many requests/
    );
    const list = await a.as.ADMIN.query(api.warehouses.listWarehouses, { organizationId: a.orgId });
    expect(list).toHaveLength(30); // the rejected call created nothing
  });

  it("limits are per user: another user is unaffected", async () => {
    const { a } = await seedWorld();
    for (let i = 0; i < 30; i++) {
      await a.as.ADMIN.mutation(api.warehouses.createWarehouse, {
        name: `W${i}`, location: "L", totalCapacity: 10, organizationId: a.orgId,
      });
    }
    await a.as.MANAGER.mutation(api.warehouses.createWarehouse, {
      name: "manager's", location: "L", totalCapacity: 10, organizationId: a.orgId,
    });
  });

  it("getRateLimitStatus reports remaining quota", async () => {
    const { a } = await seedWorld();
    await a.as.ADMIN.mutation(api.warehouses.createWarehouse, {
      name: "one", location: "L", totalCapacity: 10, organizationId: a.orgId,
    });
    const status = await a.as.ADMIN.query(api.rateLimiting.getRateLimitStatus, { operation: "create_warehouse" });
    expect(status.limited).toBe(false);
    expect(status.remaining).toBe(29);
  });

  it("cleanupExpiredRateLimits removes only expired rows", async () => {
    const { t } = await seedWorld();
    await t.run(async (ctx) => {
      await ctx.db.insert("rateLimits", { key: "old", attempts: 1, windowStart: 0, windowEnd: 1 });
      await ctx.db.insert("rateLimits", { key: "fresh", attempts: 1, windowStart: Date.now(), windowEnd: Date.now() + 60000 });
    });
    const deleted = await t.mutation(internal.rateLimiting.cleanupExpiredRateLimits, {});
    expect(deleted).toBe(1);
    const left = await t.run(async (ctx) => ctx.db.query("rateLimits").collect());
    expect(left.map((r) => r.key)).toEqual(["fresh"]);
  });

  it("cleanupExpiredRateLimits keeps going past one batch even when live rows come first", async () => {
    vi.useFakeTimers();
    try {
      const { t } = await seedWorld();
      await t.run(async (ctx) => {
        // Live rows created first: the old cleanup looked only at the oldest 500 rows and never got past them.
        for (let i = 0; i < 600; i++) {
          await ctx.db.insert("rateLimits", { key: `live-${i}`, attempts: 1, windowStart: Date.now(), windowEnd: Date.now() + 3_600_000 });
        }
        for (let i = 0; i < 1100; i++) {
          await ctx.db.insert("rateLimits", { key: `old-${i}`, attempts: 1, windowStart: 0, windowEnd: 1 });
        }
      });
      await t.mutation(internal.rateLimiting.cleanupExpiredRateLimits, {});
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      const left = await t.run(async (ctx) => ctx.db.query("rateLimits").collect());
      expect(left.filter((r) => r.key.startsWith("old-"))).toHaveLength(0);
      expect(left.filter((r) => r.key.startsWith("live-"))).toHaveLength(600);
    } finally {
      vi.useRealTimers();
    }
  });
});
