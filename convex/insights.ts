import { v } from "convex/values";
import { orgQuery } from "./lib/orgFunctions";
import { defaultMinimum } from "./lib/activity";
import { capped, groupBy } from "./lib/reportRead";

// The AI results have a fixed shape, so a table over the read limit just means the estimate uses its first rows.
const readState = { truncated: false };


type Trend = "increasing" | "decreasing" | "stable" | "new_usage" | "no_data";

export interface RedistributionSuggestion {
  item: string;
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
}

export interface ResourceForecastEntry {
  name: string;
  trend: Trend;
  currentStock: number;
  avgDailyUsage: number;
  daysUntilDepletion: number | null;
}

export interface DemandItemEntry {
  name: string;
  trend: Trend;
  currentQuantity: number;
  growthRate: number;
  seasonalFactor: number;
  projections: { projected: number; month: number }[];
}

export interface ResourceForecastResult {
  resources: ResourceForecastEntry[];
  forecasts: Record<string, unknown>[];
  summary: { critical: number; warning: number; healthy: number; totalResources: number };
}

export interface DemandForecastResult {
  summary: { totalCurrentQuantity: number; avgGrowthRate: number; highDemandItems: number };
  items: DemandItemEntry[];
  forecasts: Record<string, unknown>[];
  generatedAt: number;
}

// Estimates from your own data (no model involved): warehouse optimization
export const getWarehouseOptimization = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args): Promise<WarehouseOptimizationResult> => {
    // Compute fresh
    const warehouses = (await capped(ctx.db
      .query("warehouses")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), readState)).filter((w) =>
      ctx.canAccessWarehouse(w._id, "read")
    );

    const allocations = (await capped(ctx.db
      .query("allocations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc"), readState)).filter((a) => ctx.canAccessWarehouse(a.warehouseId, "read")); // newest first, and only what this person may see

    const full = (await ctx.db.get(args.organizationId))?.capacityCriticalPct ?? 95;
    const suggestions = [];
    const overloaded = [];
    const underutilized = [];

    for (const wh of warehouses) {
      const util = wh.totalCapacity > 0 ? (wh.usedCapacity / wh.totalCapacity) * 100 : 0;
      const whAllocations = allocations.filter(a => a.warehouseId === wh._id);

      if (util >= full) {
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
      if (utilOf(src) < full) continue;
      let best: (typeof warehouses)[number] | null = null;
      for (const w of warehouses) {
        if (w._id === src._id || freeOf(w) <= 0) continue;
        if (best === null || utilOf(w) < utilOf(best)) best = w;
      }
      if (!best) continue;
      const needed = Math.ceil(src.usedCapacity - src.totalCapacity * 0.8);
      // One item, and no more of it than is there: "move 16 units" of nothing in particular cannot be done.
      const held = [...groupBy(allocations.filter((a) => a.warehouseId === src._id), (a) => a.itemId).entries()]
        .map(([itemId, rows]) => ({ itemId, quantity: rows.reduce((s, a) => s + a.allocatedQuantity, 0) }))
        .sort((a, b) => b.quantity - a.quantity)[0];
      const item = held?.itemId ? await ctx.db.get(held.itemId) : null;
      const suggestedMove = Math.min(needed, freeOf(best), held?.quantity ?? 0);
      if (item && suggestedMove > 0) {
        redistributionSuggestions.push({
          suggestedMove,
          item: item.name,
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
      if (growthRate > 0 && freeOf(w) / growthRate <= 90) {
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
    };

    return result;
  },
});

// Estimates from your own data (no model involved): resource depletion forecast
export const getResourceForecast = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args): Promise<ResourceForecastResult> => {
    // Compute resource forecast
    const resources = await capped(ctx.db
      .query("resources")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), readState);

    const allocations = (await capped(ctx.db
      .query("allocations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc"), readState)).filter((a) => ctx.canAccessWarehouse(a.warehouseId, "read")); // newest first, and only what this person may see

    const [links, suppliers, open] = await Promise.all([
      ctx.db.query("itemResources").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).collect(),
      ctx.db.query("suppliers").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).collect(),
      Promise.all(
        (["DRAFT", "ORDERED", "PARTIALLY_RECEIVED"] as const).map((status) =>
          ctx.db.query("purchaseOrders").withIndex("by_status", (q) => q.eq("organizationId", args.organizationId).eq("status", status)).collect()
        )
      ).then((lists) => lists.flat()),
    ]);
    const minimum = await defaultMinimum(ctx, args.organizationId);
    const linksOf = groupBy(links, (l) => l.resourceId);

    const forecasts = (
      resources.map((resource) => {
        const itemLinks = linksOf.get(resource._id) ?? [];
        const onOrder = open.filter((p) => p.resourceId === resource._id).reduce((s, p) => s + p.quantity - (p.receivedQuantity ?? 0), 0);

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
        const daysUntilDepletion = resource.stockQuantity <= 0 ? 0 : avgDailyUsage > 0 ? Math.floor(resource.stockQuantity / avgDailyUsage) : null;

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
        const trend: Trend = olderAvg > 0
          ? recentAvg > olderAvg * 1.15 ? "increasing" : recentAvg < olderAvg * 0.85 ? "decreasing" : "stable"
          : recentAllocations.length > 0 ? "new_usage" : "no_data";

        // Deterministic safety stock & reorder point using supplier leadTimeDays (default 7d)
        const supplier = suppliers.find((s) => s._id === resource.supplierId);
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
          onOrder,
          recommendedOrderNow: resource.stockQuantity + onOrder <= Math.max(reorderPoint, resource.minStockThreshold ?? minimum),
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
    };

    return result;
  },
});

// Demand estimate from past allocations and a seasonal weighting
export const getDemandForecast = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    itemId: v.optional(v.id("items")),
  },
  handler: async (ctx, args): Promise<DemandForecastResult> => {
    const items = args.itemId
      ? await ctx.db.get(args.itemId).then((c) => (c && c.organizationId === args.organizationId ? [c] : []))
      : await capped(ctx.db
          .query("items")
          .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), readState);

    const allocations = (await capped(ctx.db
      .query("allocations")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc"), readState)).filter((a) => ctx.canAccessWarehouse(a.warehouseId, "read")); // newest first, and only what this person may see

    // Seasonality is learned from the item's own history, and only when that history covers at least a year.
    // With less, every month stays neutral (1.0): a few months of data cannot say what next season looks like.
    const MIN_DAYS_FOR_SEASONALITY = 330;
    const MIN_DAYS_FOR_RATE = 14; // a burst of orders on one day is not a daily rate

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

    const allocationsOf = groupBy(allocations, (a) => a.itemId);
    const forecasts = items.map(item => {
      const itemAllocations = (allocationsOf.get(item._id) ?? []).sort((a, b) => a.createdAt - b.createdAt);

      if (itemAllocations.length < 3 || Date.now() - itemAllocations[0].createdAt < MIN_DAYS_FOR_RATE * 86400000) {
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
      const historyDays = (Date.now() - itemAllocations[0].createdAt) / 86400000;
      const daySpan = Math.max(MIN_DAYS_FOR_RATE, historyDays);
      const baseDailyRate = totalAllocated / daySpan;

      // Apply the item's own seasonal pattern when there is a year of history, otherwise neutral 1.0
      const seasonalPattern = historyDays >= MIN_DAYS_FOR_SEASONALITY ? deriveHistoricalSeasonality(itemAllocations) : {};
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
      // Halves of the time, not of the list: three equal entries are not a rise.
      const midTime = (itemAllocations[0].createdAt + Date.now()) / 2;
      const firstTotal = itemAllocations.reduce((s, a) => s + (a.createdAt < midTime ? a.allocatedQuantity : 0), 0);
      const secondTotal = totalAllocated - firstTotal;
      const trend: Trend = secondTotal > firstTotal * 1.1 ? "increasing" : secondTotal < firstTotal * 0.9 ? "decreasing" : "stable";

      return {
        itemId: item._id,
        itemName: item.name,
        status: item.status,
        historicalDataPoints: itemAllocations.length,
        baseDailyRate: Math.round(baseDailyRate * 100) / 100,
        trend,
        growthRate: firstTotal > 0 ? Math.round(((secondTotal - firstTotal) / firstTotal) * 1000) / 10 : 0,
        forecast: monthlyForecasts,
        totalForecast6M: monthlyForecasts.reduce((s, f) => s + f.projectedDemand, 0),
        confidence: itemAllocations.length >= 10 ? "high" : itemAllocations.length >= 5 ? "medium" : "low",
      };
    });

    const itemRows: DemandItemEntry[] = items.map((item, index) => {
      const fc = forecasts[index];
      const base: DemandItemEntry = {
        name: item.name,
        trend: "no_data",
        currentQuantity: item.quantity,
        growthRate: 0,
        seasonalFactor: 1,
        projections: [],
      };
      if (!fc.forecast) return base;
      return {
        ...base,
        trend: fc.trend ?? "stable",
        growthRate: fc.growthRate ?? 0,
        seasonalFactor: fc.forecast[0]?.seasonalMultiplier ?? 1,
        projections: fc.forecast.map((m) => ({ projected: m.projectedDemand, month: m.month })),
      };
    });

    const withHistory = itemRows.filter((r) => r.trend !== "no_data");
    return {
      summary: {
        totalCurrentQuantity: items.reduce((s, c) => s + c.quantity, 0),
        avgGrowthRate: withHistory.length > 0
          ? Math.round((withHistory.reduce((s, c) => s + c.growthRate, 0) / withHistory.length) * 10) / 10
          : 0,
        highDemandItems: itemRows.filter((c) => c.trend === "increasing").length,
      },
      items: itemRows,
      forecasts,
      generatedAt: Date.now(),
    };
  },
});
