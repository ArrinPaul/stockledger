import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";

// Cache TTL: 10 minutes (in ms)
const DEFAULT_CACHE_TTL = 10 * 60 * 1000;
const MAX_CACHE_TTL = 60 * 60 * 1000;
const MAX_CACHE_KEY_LENGTH = 200;
const MAX_CACHE_RESULT_BYTES = 200_000;

export interface RedistributionSuggestion {
  suggestedMove: number;
  from: string;
  fromUtil: number;
  to: string;
  toUtil: number;
}

export interface CapacityPlanningEntry {
  warehouse: string;
  utilization: number;
  growthRate: number;
  estimatedDaysToFull: number;
}

export interface WarehouseOptimizationResult {
  summary: {
    avgUtilization: number;
    overloadedCount: number;
    underutilizedCount: number;
    totalRemainingCapacity: number;
  };
  warehouses: { name: string; utilization: number }[];
  redistributionSuggestions: RedistributionSuggestion[];
  capacityPlanning: CapacityPlanningEntry[];
  suggestions: Record<string, unknown>[];
  metrics: Record<string, unknown>;
  fromCache: boolean;
  cachedAt: number;
}

export interface ResourceForecastEntry {
  name: string;
  trend: string;
  currentStock: number;
  avgDailyUsage: number;
  daysUntilDepletion: number | null;
}

export interface DemandItemEntry {
  name: string;
  trend: string;
  currentQuantity: number;
  growthRate: number;
  seasonalFactor: number;
  projections: { projected: number }[];
}

export interface ResourceForecastResult {
  resources: ResourceForecastEntry[];
  forecasts: Record<string, unknown>[];
  summary: { critical: number; warning: number; healthy: number; totalResources: number };
  fromCache: boolean;
  cachedAt: number;
}

export interface DemandForecastResult {
  summary: { totalCurrentQuantity: number; avgGrowthRate: number; highDemandItems: number };
  items: DemandItemEntry[];
  forecasts: Record<string, unknown>[];
  generatedAt: number;
  fromCache: boolean;
}

// Get cached AI result
export const getCachedResult = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    cacheKey: v.string(),
  },
  handler: async (ctx, args) => {
    const cached = await ctx.db
      .query("aiCache")
      .withIndex("by_org_key", (q) =>
        q.eq("organizationId", args.organizationId).eq("cacheKey", args.cacheKey)
      )
      .unique();

    if (!cached) return null;

    // Check expiry
    if (Date.now() > cached.expiresAt) {
      return null; // Expired
    }

    return cached.result;
  },
});

// Store AI calculation result in cache
export const setCachedResult = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    cacheKey: v.string(),
    result: v.any(),
    ttlMs: v.optional(v.number()),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    if (args.cacheKey.length === 0 || args.cacheKey.length > MAX_CACHE_KEY_LENGTH) {
      throw new ConvexError("Invalid cache key");
    }
    if (JSON.stringify(args.result ?? null).length > MAX_CACHE_RESULT_BYTES) {
      throw new ConvexError("Cache entry too large");
    }
    const requestedTtl = args.ttlMs ?? DEFAULT_CACHE_TTL;
    const ttl = Number.isFinite(requestedTtl) ? Math.min(Math.max(requestedTtl, 1000), MAX_CACHE_TTL) : DEFAULT_CACHE_TTL;

    // Delete existing cache entry
    const existing = await ctx.db
      .query("aiCache")
      .withIndex("by_org_key", (q) =>
        q.eq("organizationId", args.organizationId).eq("cacheKey", args.cacheKey)
      )
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
    }

    await ctx.db.insert("aiCache", {
      organizationId: args.organizationId,
      cacheKey: args.cacheKey,
      result: args.result,
      computedAt: Date.now(),
      expiresAt: Date.now() + ttl,
    });
  },
});

// Clear cache for organization
export const clearOrgCache = orgMutation({
  args: { organizationId: v.id("organizations") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const entries = await ctx.db
      .query("aiCache")
      .withIndex("by_org_key", (q) => q.eq("organizationId", args.organizationId))
      .collect();

    for (const entry of entries) {
      await ctx.db.delete(entry._id);
    }

    return entries.length;
  },
});

// Clean up expired cache entries (run periodically)
const CACHE_CLEANUP_BATCH = 500;

export const cleanupExpiredCache = internalMutation({
  handler: async (ctx): Promise<number> => {
    const now = Date.now();
    // Only the expired rows, oldest first, 500 at a time. Reading the whole table to find them would
    // fail once the cache is large; a full batch means there may be more, so run again.
    const expired = await ctx.db
      .query("aiCache")
      .withIndex("by_expiry", (q) => q.lt("expiresAt", now))
      .take(CACHE_CLEANUP_BATCH);

    let deleted = 0;
    for (const entry of expired) {
      await ctx.db.delete(entry._id);
      deleted++;
    }
    if (expired.length === CACHE_CLEANUP_BATCH) {
      await ctx.scheduler.runAfter(0, internal.aiCache.cleanupExpiredCache, {});
    }

    return deleted;
  },
});

// Cached AI predictions - warehouse optimization
export const getCachedWarehouseOptimization = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args): Promise<WarehouseOptimizationResult> => {
    // Check cache first
    const cached = await ctx.db
      .query("aiCache")
      .withIndex("by_org_key", (q) =>
        q.eq("organizationId", args.organizationId).eq("cacheKey", "warehouse_optimization")
      )
      .unique();

    if (cached && Date.now() < cached.expiresAt) {
      return { ...cached.result, fromCache: true, cachedAt: cached.computedAt };
    }

    // Compute fresh
    const warehouses = await ctx.db
      .query("warehouses")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();

    const allocations = await ctx.db
      .query("allocations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();

    const suggestions = [];
    const overloaded = [];
    const underutilized = [];

    for (const wh of warehouses) {
      const util = wh.totalCapacity > 0 ? (wh.usedCapacity / wh.totalCapacity) * 100 : 0;
      const whAllocations = allocations.filter(a => a.warehouseId === wh._id);

      if (util > 90) {
        overloaded.push({ id: wh._id, name: wh.name, utilization: util });
        suggestions.push({
          type: "CRITICAL",
          title: `${wh.name} at ${util.toFixed(1)}% capacity`,
          message: `Consider redistributing ${whAllocations.length} allocations to lower-utilized warehouses.`,
          severity: "critical",
        });
      } else if (util < 20 && wh.usedCapacity > 0) {
        underutilized.push({ id: wh._id, name: wh.name, utilization: util, freeCapacity: wh.totalCapacity - wh.usedCapacity });
      }
    }

    // Redistribution recommendations
    if (overloaded.length > 0 && underutilized.length > 0) {
      for (const over of overloaded) {
        const targets = underutilized
          .sort((a, b) => a.utilization - b.utilization)
          .slice(0, 3);
        suggestions.push({
          type: "OPTIMIZATION",
          title: `Redistribute from ${over.name}`,
          message: `Move stock to: ${targets.map(t => `${t.name} (${t.freeCapacity} units free)`).join(", ")}`,
          severity: "warning",
          data: { source: over.id, targets: targets.map(t => t.id) },
        });
      }
    }

    // Capacity planning: calculate growth trend
    const thirtyDaysAgo = Date.now() - 30 * 86400000;
    const recentAllocations = allocations.filter(a => a.createdAt >= thirtyDaysAgo);
    const totalRecentAllocated = recentAllocations.reduce((sum, a) => sum + a.allocatedQuantity, 0);
    const dailyGrowthRate = totalRecentAllocated / 30;
    const totalFreeCapacity = warehouses.reduce((sum, w) => sum + (w.totalCapacity - w.usedCapacity), 0);
    const daysUntilFull = dailyGrowthRate > 0 ? Math.floor(totalFreeCapacity / dailyGrowthRate) : null;

    if (daysUntilFull !== null && daysUntilFull < 30) {
      suggestions.push({
        type: "FORECAST",
        title: "Capacity limit approaching",
        message: `At current allocation rate (${dailyGrowthRate.toFixed(1)} units/day), total capacity will be reached in ~${daysUntilFull} days.`,
        severity: daysUntilFull < 7 ? "critical" : "warning",
      });
    }

    const round1 = (n: number) => Math.round(n * 10) / 10;
    const utilOf = (w: { totalCapacity: number; usedCapacity: number }) =>
      w.totalCapacity > 0 ? (w.usedCapacity / w.totalCapacity) * 100 : 0;
    const freeOf = (w: { totalCapacity: number; usedCapacity: number }) => w.totalCapacity - w.usedCapacity;

    const whRows = warehouses.map((w) => ({ name: w.name, utilization: round1(utilOf(w)) }));
    const avgUtil = warehouses.length > 0
      ? warehouses.reduce((sum, w) => sum + utilOf(w), 0) / warehouses.length
      : 0;

    const redistributionSuggestions: RedistributionSuggestion[] = [];
    for (const src of warehouses) {
      if (utilOf(src) <= 90) continue;
      let best: (typeof warehouses)[number] | null = null;
      for (const w of warehouses) {
        if (w._id === src._id || freeOf(w) <= 0) continue;
        if (best === null || utilOf(w) < utilOf(best)) best = w;
      }
      if (!best) continue;
      const needed = Math.ceil(src.usedCapacity - src.totalCapacity * 0.8);
      const suggestedMove = Math.min(needed, freeOf(best));
      if (suggestedMove > 0) {
        redistributionSuggestions.push({
          suggestedMove,
          from: src.name,
          fromUtil: Math.round(utilOf(src)),
          to: best.name,
          toUtil: Math.round(utilOf(best)),
        });
      }
    }

    const capacityPlanning: CapacityPlanningEntry[] = [];
    for (const w of warehouses) {
      const recent = recentAllocations
        .filter((a) => a.warehouseId === w._id)
        .reduce((sum, a) => sum + a.allocatedQuantity, 0);
      const growthRate = Math.round((recent / 30) * 100) / 100;
      if (growthRate > 0) {
        capacityPlanning.push({
          warehouse: w.name,
          utilization: round1(utilOf(w)),
          growthRate,
          estimatedDaysToFull: Math.max(0, Math.floor(freeOf(w) / growthRate)),
        });
      }
    }

    const result: WarehouseOptimizationResult = {
      summary: {
        avgUtilization: round1(avgUtil),
        overloadedCount: overloaded.length,
        underutilizedCount: underutilized.length,
        totalRemainingCapacity: totalFreeCapacity,
      },
      warehouses: whRows,
      redistributionSuggestions,
      capacityPlanning,
      suggestions,
      metrics: {
        totalWarehouses: warehouses.length,
        overloadedCount: overloaded.length,
        underutilizedCount: underutilized.length,
        averageUtilization: warehouses.length > 0
          ? warehouses.reduce((sum, w) => sum + (w.totalCapacity > 0 ? (w.usedCapacity / w.totalCapacity) * 100 : 0), 0) / warehouses.length
          : 0,
        dailyGrowthRate,
        daysUntilFull,
        totalFreeCapacity,
      },
      fromCache: false,
      cachedAt: Date.now(),
    };

    return result;
  },
});

// Cached AI predictions - resource depletion forecast
export const getCachedResourceForecast = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args): Promise<ResourceForecastResult> => {
    // Check cache
    const cached = await ctx.db
      .query("aiCache")
      .withIndex("by_org_key", (q) =>
        q.eq("organizationId", args.organizationId).eq("cacheKey", "resource_forecast")
      )
      .unique();

    if (cached && Date.now() < cached.expiresAt) {
      return { ...cached.result, fromCache: true, cachedAt: cached.computedAt };
    }

    // Compute resource forecast
    const resources = await ctx.db
      .query("resources")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();

    const allocations = await ctx.db
      .query("allocations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();

    const forecasts = await Promise.all(
      resources.map(async (resource) => {
        const itemLinks = await ctx.db
          .query("itemResources")
          .withIndex("by_resource", (q) => q.eq("resourceId", resource._id))
          .collect();

        const linkMap = new Map<string, number>(
          itemLinks.map((l): [string, number] => [l.itemId, l.requiredQuantity])
        );
        const thirtyDaysAgo = Date.now() - 30 * 86400000;
        const recentAllocations = allocations.filter(
          (a) => a.itemId !== undefined && linkMap.has(a.itemId) && a.createdAt >= thirtyDaysAgo
        );

        let totalUsage = 0;
        for (const alloc of recentAllocations) {
          const req = alloc.itemId ? linkMap.get(alloc.itemId) : undefined;
          if (req !== undefined) totalUsage += req * alloc.allocatedQuantity;
        }

        const avgDailyUsage = totalUsage / 30;
        const daysUntilDepletion = avgDailyUsage > 0 ? Math.floor(resource.stockQuantity / avgDailyUsage) : null;

        // Weighted moving average for trend
        const weeklyUsage = [];
        for (let w = 0; w < 4; w++) {
          const weekStart = Date.now() - (w + 1) * 7 * 86400000;
          const weekEnd = Date.now() - w * 7 * 86400000;
          const weekAllocs = recentAllocations.filter(a => a.createdAt >= weekStart && a.createdAt < weekEnd);
          let weekUsage = 0;
          for (const alloc of weekAllocs) {
            const req = alloc.itemId ? linkMap.get(alloc.itemId) : undefined;
            if (req !== undefined) weekUsage += req * alloc.allocatedQuantity;
          }
          weeklyUsage.push(weekUsage);
        }

        // Exponential weighted average (recent weeks weighted more)
        const weights = [0.4, 0.3, 0.2, 0.1];
        const weightedAvg = weeklyUsage.reduce((sum, usage, i) => sum + usage * weights[i], 0);
        const projectedWeeklyUsage = weightedAvg;
        const projectedMonthlyUsage = projectedWeeklyUsage * 4.3;

        // Trend detection
        const recentAvg = (weeklyUsage[0] + weeklyUsage[1]) / 2;
        const olderAvg = (weeklyUsage[2] + weeklyUsage[3]) / 2;
        const trend = olderAvg > 0
          ? recentAvg > olderAvg * 1.15 ? "increasing" : recentAvg < olderAvg * 0.85 ? "decreasing" : "stable"
          : recentAllocations.length > 0 ? "new_usage" : "no_data";

        // Deterministic safety stock & reorder point using supplier leadTimeDays (default 7d)
        const supplier = resource.supplierId ? await ctx.db.get(resource.supplierId) : null;
        const leadTimeDays = Math.max(1, supplier?.leadTimeDays ?? 7);
        const meanWeekly = weeklyUsage.reduce((s, v) => s + v, 0) / 4;
        const weeklyVariance = weeklyUsage.reduce((s, v) => s + (v - meanWeekly) ** 2, 0) / 4;
        const dailyStdDev = Math.sqrt(weeklyVariance) / Math.sqrt(7);
        const safetyStock = Math.ceil(1.65 * dailyStdDev * Math.sqrt(leadTimeDays));
        const reorderPoint = Math.ceil(avgDailyUsage * leadTimeDays + safetyStock);

        return {
          resourceId: resource._id,
          resourceName: resource.name,
          type: resource.type,
          currentStock: resource.stockQuantity,
          avgDailyUsage: Math.round(avgDailyUsage * 100) / 100,
          projectedWeeklyUsage: Math.round(projectedWeeklyUsage * 100) / 100,
          projectedMonthlyUsage: Math.round(projectedMonthlyUsage * 100) / 100,
          daysUntilDepletion,
          leadTimeDays,
          safetyStock,
          reorderPoint,
          recommendedOrderNow: resource.stockQuantity <= reorderPoint,
          trend,
          weeklyUsageHistory: weeklyUsage,
          confidence: recentAllocations.length >= 10 ? "high" : recentAllocations.length >= 5 ? "medium" : "low",
          severity: daysUntilDepletion !== null && daysUntilDepletion < 7
            ? "critical"
            : daysUntilDepletion !== null && daysUntilDepletion < 30
              ? "warning"
              : "healthy",
        };
      })
    );

    const result = {
      resources: forecasts.map((f): ResourceForecastEntry => ({
        name: f.resourceName,
        trend: f.trend,
        currentStock: f.currentStock,
        avgDailyUsage: f.avgDailyUsage,
        daysUntilDepletion: f.daysUntilDepletion,
      })),
      forecasts,
      summary: {
        critical: forecasts.filter(f => f.severity === "critical").length,
        warning: forecasts.filter(f => f.severity === "warning").length,
        healthy: forecasts.filter(f => f.severity === "healthy").length,
        totalResources: forecasts.length,
      },
      fromCache: false,
      cachedAt: Date.now(),
    };

    return result;
  },
});

// Cached demand forecast with ML-like seasonal analysis
export const getCachedDemandForecast = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    itemId: v.optional(v.id("items")),
  },
  handler: async (ctx, args): Promise<DemandForecastResult> => {
    const cacheKey = args.itemId ? `demand_forecast_${args.itemId}` : "demand_forecast_all";

    const cached = await ctx.db
      .query("aiCache")
      .withIndex("by_org_key", (q) =>
        q.eq("organizationId", args.organizationId).eq("cacheKey", cacheKey)
      )
      .unique();

    if (cached && Date.now() < cached.expiresAt) {
      return { ...cached.result, fromCache: true };
    }

    const items = args.itemId
      ? await ctx.db.get(args.itemId).then((c) => (c && c.organizationId === args.organizationId ? [c] : []))
      : await ctx.db
          .query("items")
          .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
          .collect();

    const allocations = await ctx.db
      .query("allocations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();

    // Known seasonal profiles for staple items; universal items derive monthly
    // seasonality from their own allocation history or use a neutral 1.0 baseline.
    const SEASONAL_MULTIPLIERS: Record<string, Record<number, number>> = {
      Wheat: { 0: 0.3, 1: 0.2, 2: 0.5, 3: 1.2, 4: 1.5, 5: 0.8, 6: 0.4, 7: 0.3, 8: 0.4, 9: 0.8, 10: 1.2, 11: 0.6 },
      Rice:  { 0: 0.3, 1: 0.3, 2: 0.4, 3: 0.5, 4: 0.7, 5: 1.2, 6: 1.5, 7: 1.3, 8: 1.0, 9: 0.8, 10: 0.5, 11: 0.3 },
      Corn:  { 0: 0.4, 1: 0.5, 2: 0.8, 3: 1.0, 4: 1.3, 5: 1.5, 6: 1.2, 7: 0.9, 8: 0.7, 9: 0.5, 10: 0.4, 11: 0.4 },
      Soybean: { 0: 0.3, 1: 0.3, 2: 0.4, 3: 0.5, 4: 0.8, 5: 1.3, 6: 1.5, 7: 1.4, 8: 1.1, 9: 0.7, 10: 0.4, 11: 0.3 },
    };

    function deriveHistoricalSeasonality(itemAllocs: { createdAt: number; allocatedQuantity: number }[]): Record<number, number> {
      const byMonth = new Map<number, number>();
      for (const a of itemAllocs) {
        const m = new Date(a.createdAt).getMonth();
        byMonth.set(m, (byMonth.get(m) ?? 0) + a.allocatedQuantity);
      }
      if (byMonth.size < 2) return {};
      const avg = Array.from(byMonth.values()).reduce((s, v) => s + v, 0) / byMonth.size;
      if (avg <= 0) return {};
      const pattern: Record<number, number> = {};
      for (const [m, total] of byMonth.entries()) {
        pattern[m] = Math.round(Math.min(2.0, Math.max(0.4, total / avg)) * 100) / 100;
      }
      return pattern;
    }

    const forecasts = items.map(item => {
      const itemAllocations = allocations
        .filter(a => a.itemId === item._id)
        .sort((a, b) => a.createdAt - b.createdAt);

      if (itemAllocations.length < 2) {
        return {
          itemId: item._id,
          itemName: item.name,
          status: item.status,
          historicalDataPoints: itemAllocations.length,
          forecast: null,
          confidence: "insufficient_data",
        };
      }

      // Calculate daily rate
      const totalAllocated = itemAllocations.reduce((sum, a) => sum + a.allocatedQuantity, 0);
      const daySpan = Math.max(1, (itemAllocations[itemAllocations.length - 1].createdAt - itemAllocations[0].createdAt) / 86400000);
      const baseDailyRate = totalAllocated / daySpan;

      // Apply seasonal multipliers (preset if matched, otherwise data-driven or neutral 1.0)
      const seasonalPattern = SEASONAL_MULTIPLIERS[item.name] ?? deriveHistoricalSeasonality(itemAllocations);
      const currentMonth = new Date().getMonth();

      const monthlyForecasts = [];
      for (let i = 0; i < 6; i++) {
        const targetMonth = (currentMonth + i + 1) % 12;
        const seasonalMultiplier = seasonalPattern[targetMonth] ?? 1.0;
        const projectedDailyDemand = baseDailyRate * seasonalMultiplier;
        const daysInMonth = new Date(new Date().getFullYear(), targetMonth + 1, 0).getDate();
        const projectedMonthlyDemand = Math.round(projectedDailyDemand * daysInMonth);

        monthlyForecasts.push({
          month: targetMonth,
          monthName: new Date(2024, targetMonth).toLocaleString("en-US", { month: "long" }),
          projectedDemand: projectedMonthlyDemand,
          seasonalMultiplier,
          dailyRate: Math.round(projectedDailyDemand * 100) / 100,
        });
      }

      // Trend analysis
      const midpoint = itemAllocations.length >> 1;
      const firstHalf = itemAllocations.slice(0, midpoint);
      const secondHalf = itemAllocations.slice(midpoint);
      const firstTotal = firstHalf.reduce((s, a) => s + a.allocatedQuantity, 0);
      const secondTotal = secondHalf.reduce((s, a) => s + a.allocatedQuantity, 0);
      const trend = secondTotal > firstTotal * 1.1 ? "increasing" : secondTotal < firstTotal * 0.9 ? "decreasing" : "stable";

      return {
        itemId: item._id,
        itemName: item.name,
        status: item.status,
        historicalDataPoints: itemAllocations.length,
        baseDailyRate: Math.round(baseDailyRate * 100) / 100,
        trend,
        forecast: monthlyForecasts,
        totalForecast6M: monthlyForecasts.reduce((s, f) => s + f.projectedDemand, 0),
        confidence: itemAllocations.length >= 10 ? "high" : itemAllocations.length >= 5 ? "medium" : "low",
      };
    });

    const itemRows: DemandItemEntry[] = items.map((item) => {
      const itemAllocations = allocations
        .filter((a) => a.itemId === item._id)
        .sort((a, b) => a.createdAt - b.createdAt);
      const fc = forecasts.find((f) => f.itemId === item._id);
      const base: DemandItemEntry = {
        name: item.name,
        trend: "stable",
        currentQuantity: item.quantity,
        growthRate: 0,
        seasonalFactor: 1,
        projections: [],
      };
      if (itemAllocations.length < 2 || !fc || !fc.forecast) return base;
      const mid = itemAllocations.length >> 1;
      const first = itemAllocations.slice(0, mid).reduce((s, a) => s + a.allocatedQuantity, 0);
      const second = itemAllocations.slice(mid).reduce((s, a) => s + a.allocatedQuantity, 0);
      const growthRate = first > 0 ? Math.round(((second - first) / first) * 1000) / 10 : 0;
      return {
        ...base,
        trend: fc.trend ?? "stable",
        growthRate,
        seasonalFactor: fc.forecast[0]?.seasonalMultiplier ?? 1,
        projections: fc.forecast.map((m) => ({ projected: m.projectedDemand })),
      };
    });

    return {
      summary: {
        totalCurrentQuantity: items.reduce((s, c) => s + c.quantity, 0),
        avgGrowthRate: itemRows.length > 0
          ? Math.round((itemRows.reduce((s, c) => s + c.growthRate, 0) / itemRows.length) * 10) / 10
          : 0,
        highDemandItems: itemRows.filter((c) => c.trend === "increasing").length,
      },
      items: itemRows,
      forecasts,
      generatedAt: Date.now(),
      fromCache: false,
    };
  },
});
