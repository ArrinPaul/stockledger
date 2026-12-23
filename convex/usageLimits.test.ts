import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { DAILY_LIMITS, HOLD_LIMITS, WRITES_PER_HOUR } from "./lib/usageLimits";
import { expectConvexError, insertItem, insertWarehouse, seedWorld } from "./test.setup";

describe("usage limits", () => {
  it("refuses the warehouse after the last allowed one, and only for that workspace", async () => {
    const { t, a, b } = await seedWorld();
    for (let i = 0; i < HOLD_LIMITS.warehouses - 1; i++) await insertWarehouse(t, a.orgId, { name: `W${i}` });
    const add = (who: typeof a, name: string) =>
      who.as.ADMIN.mutation(api.warehouses.createWarehouse, { organizationId: who.orgId, name, location: "Pune", totalCapacity: 10 });
    await add(a, "Last one");
    await expectConvexError(add(a, "One too many"), /up to 50 warehouses/);
    await add(b, "Other workspace");
  });

  it("items: blocks at the limit, and deleting makes room again although the running count did not go down", async () => {
    const { t, a } = await seedWorld();
    const add = (name: string) => a.as.ADMIN.mutation(api.items.createItem, { organizationId: a.orgId, name, quantity: 1, status: "STORED" });
    const first = await add("First");
    // Stand in for a workspace whose count has reached the limit through items that were since deleted.
    await t.run(async (ctx) => {
      const row = await ctx.db.query("usageCounters").first();
      expect(row).toMatchObject({ key: "items", count: 1 });
      await ctx.db.patch(row!._id, { count: HOLD_LIMITS.items });
    });
    await add("Second"); // recounted: really only one
    expect((await t.run((ctx) => ctx.db.query("usageCounters").first()))?.count).toBe(2);
    expect(first).toBeDefined();
  });

  it("a workspace that has items from before limits existed is counted, not started at zero", async () => {
    const { t, a } = await seedWorld();
    for (let i = 0; i < 3; i++) await insertItem(t, a.orgId, { name: `Old ${i}` });
    await a.as.ADMIN.mutation(api.items.createItem, { organizationId: a.orgId, name: "New", quantity: 1, status: "STORED" });
    expect((await t.run((ctx) => ctx.db.query("usageCounters").first()))?.count).toBe(4);
  });

  it("one person cannot save without end", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.alerts.markAllAsRead, { organizationId: a.orgId });
    await t.run(async (ctx) => {
      const row = await ctx.db.query("rateLimits").withIndex("by_key", (q) => q.eq("key", `writes:${a.userIds.ADMIN}`)).first();
      await ctx.db.patch(row!._id, { attempts: WRITES_PER_HOUR.maxAttempts });
    });
    await expectConvexError(a.as.ADMIN.mutation(api.alerts.markAllAsRead, { organizationId: a.orgId }), /Too many requests/);
    await a.as.MANAGER.mutation(api.alerts.markAllAsRead, { organizationId: a.orgId }); // others carry on
  });

  it("the public API answers 429 when the day's calls are used up", async () => {
    const { t, a } = await seedWorld();
    const { rawKey } = await a.as.ADMIN.mutation(api.integrations.createApiKey, { organizationId: a.orgId, name: "k", scopes: ["*"] });
    const call = () => t.fetch("/api/v1/items", { headers: { Authorization: `Bearer ${rawKey}` } });
    expect((await call()).status).toBe(200);
    await t.run(async (ctx) => {
      const row = await ctx.db.query("rateLimits").withIndex("by_key", (q) => q.eq("key", `daily-apiCalls:${a.orgId}`)).first();
      expect(row?.attempts).toBe(1);
      await ctx.db.patch(row!._id, { attempts: DAILY_LIMITS.apiCalls });
    });
    const refused = await call();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await t.mutation(internal.usage.consumeDaily, { organizationId: a.orgId, what: "emails" })).toBeNull(); // separate
  });

  it("shows admins their usage, and nobody else", async () => {
    const { a } = await seedWorld();
    const { held } = await a.as.ADMIN.query(api.usage.getUsage, { organizationId: a.orgId });
    expect(held.find((h) => h.key === "members")).toEqual({ key: "members", used: 3, limit: HOLD_LIMITS.members });
    await expectConvexError(a.as.OPERATOR.query(api.usage.getUsage, { organizationId: a.orgId }), /Permission denied/);
  });
});
