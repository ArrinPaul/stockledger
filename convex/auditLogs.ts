import { v } from "convex/values";
import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { orgQuery } from "./lib/orgFunctions";
import { namesNoHiddenWarehouse } from "./lib/hiddenWarehouses";

async function withUserNames(ctx: QueryCtx, logs: Doc<"auditLogs">[]) {
  const cache = new Map<string, Doc<"users"> | null>();
  return await Promise.all(
    logs.map(async (log) => {
      if (!cache.has(log.performedBy)) cache.set(log.performedBy, await ctx.db.get(log.performedBy));
      const user = cache.get(log.performedBy);
      return {
        ...log,
        performedByName: user?.name || "Unknown",
        performedByEmail: user?.email || "Unknown",
      };
    })
  );
}

const MAX_SCAN = 5000;

// List audit logs (newest first)
export const listAuditLogs = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    entityType: v.optional(v.string()),
    performedBy: v.optional(v.id("users")),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Newest first, stopping once enough matches are found or MAX_SCAN rows were looked at, so the
    // cost does not grow with the age of the organization.
    const limit = Math.min(Math.max(Math.floor(args.limit ?? 500), 1), 1000);
    const visible = await namesNoHiddenWarehouse(ctx);
    const logs: Doc<"auditLogs">[] = [];
    let scanned = 0;
    for await (const log of ctx.db
      .query("auditLogs")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")) {
      if (++scanned > MAX_SCAN) break;
      if (args.entityType && log.entityType !== args.entityType) continue;
      if (args.performedBy && log.performedBy !== args.performedBy) continue;
      if (!visible(log)) continue;
      if (args.startDate !== undefined && log.timestamp < args.startDate) continue;
      if (args.endDate !== undefined && log.timestamp > args.endDate) continue;
      logs.push(log);
      if (logs.length >= limit) break;
    }

    const enriched = await withUserNames(ctx, logs);
    enriched.sort((a, b) => b.timestamp - a.timestamp);
    return enriched;
  },
});

// Logs for a specific entity
export const getLogsForEntity = orgQuery({
  args: { entityType: v.string(), entityId: v.string() },
  handler: async (ctx, args) => {
    const visible = await namesNoHiddenWarehouse(ctx);
    const logs = (
      await ctx.db
        .query("auditLogs")
        .withIndex("by_entity", (q) => q.eq("entityType", args.entityType).eq("entityId", args.entityId))
        .order("desc")
        .take(500)
    ).filter((l) => l.organizationId === ctx.orgId && visible(l));
    const enriched = await withUserNames(ctx, logs);
    enriched.sort((a, b) => b.timestamp - a.timestamp);
    return enriched;
  },
});

// Logs by user (same organization only)
export const getLogsByUser = orgQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const visible = await namesNoHiddenWarehouse(ctx);
    const logs = (
      await ctx.db
        .query("auditLogs")
        .withIndex("by_user", (q) => q.eq("performedBy", args.userId))
        .order("desc")
        .take(500)
    ).filter((l) => l.organizationId === ctx.orgId && visible(l));
    logs.sort((a, b) => b.timestamp - a.timestamp);
    return logs;
  },
});

// Recent activity
export const getRecentActivity = orgQuery({
  args: { organizationId: v.id("organizations"), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? 10, 1), 100);
    const visible = await namesNoHiddenWarehouse(ctx);
    const recent = await ctx.db
      .query("auditLogs")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(ctx.permittedWarehouseIds ? 300 : limit); // some may be left out below
    const logs = recent.filter(visible).slice(0, limit);
    const enriched = await withUserNames(ctx, logs);
    enriched.sort((a, b) => b.timestamp - a.timestamp);
    return enriched;
  },
});
