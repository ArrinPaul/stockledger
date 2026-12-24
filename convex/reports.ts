import { v } from "convex/values";
import { defaultMinimum } from "./lib/activity";
import { orgQuery } from "./lib/orgFunctions";
import { dayKey } from "./lib/expiry";
import { allocationsInRange, capped, groupBy, namesOf, type CapState } from "./lib/reportRead";
import { namesNoHiddenWarehouse } from "./lib/hiddenWarehouses";

// Warehouse utilization report
export const getWarehouseReport = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const t: CapState = { truncated: false };
    const warehouses = (await capped(ctx.db
      .query("warehouses")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t)).filter((w) => ctx.canAccessWarehouse(w._id, "read"));
    
    const report = await Promise.all(
      warehouses.map(async (warehouse) => {
        // Get allocations for this warehouse
        const allocations = await capped(
          ctx.db.query("allocations").withIndex("by_warehouse", (q) => q.eq("warehouseId", warehouse._id)),
          t,
        );
        
        // Filter by date range if provided
        const filteredAllocations = allocations.filter((a) => {
          if (args.startDate && a.createdAt < args.startDate) return false;
          if (args.endDate && a.createdAt > args.endDate) return false;
          return true;
        });
        
        const totalAllocations = filteredAllocations.length;
        const totalQuantityAllocated = filteredAllocations.reduce((sum, a) => sum + a.allocatedQuantity, 0);
        const utilizationPercent = warehouse.totalCapacity > 0 
          ? Math.round((warehouse.usedCapacity / warehouse.totalCapacity) * 100) 
          : 0;
        
        return {
          warehouseId: warehouse._id,
          warehouseName: warehouse.name,
          name: warehouse.name,
          location: warehouse.location,
          totalCapacity: warehouse.totalCapacity,
          usedCapacity: warehouse.usedCapacity,
          remainingCapacity: warehouse.totalCapacity - warehouse.usedCapacity,
          utilizationPercent,
          totalAllocations,
          totalQuantityAllocated,
          status: utilizationPercent > 90 ? "critical" : utilizationPercent > 70 ? "warning" : "healthy",
        };
      })
    );
    
    // Summary statistics
    const averageUtilization = Math.round(
      warehouses.reduce((sum, w) => sum + (w.totalCapacity > 0 ? (w.usedCapacity / w.totalCapacity) * 100 : 0), 0) /
        Math.max(warehouses.length, 1)
    );
    const summary = {
      totalWarehouses: warehouses.length,
      activeWarehouses: warehouses.filter((w) => w.usedCapacity > 0).length,
      totalCapacity: warehouses.reduce((sum, w) => sum + w.totalCapacity, 0),
      totalUsed: warehouses.reduce((sum, w) => sum + w.usedCapacity, 0),
      averageUtilization,
      avgUtilization: averageUtilization,
      totalAllocations: report.reduce((sum, r) => sum + r.totalAllocations, 0),
      criticalCount: report.filter(r => r.status === "critical").length,
      warningCount: report.filter(r => r.status === "warning").length,
    };
    
    return {
      summary,
      warehouses: report,
      dateRange: {
        startDate: args.startDate,
        endDate: args.endDate,
      },
      generatedAt: Date.now(),
      truncated: t.truncated,
    };
  },
});

// Allocation activity report
export const getAllocationReport = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    // "crop" is the pre-rename name of "item"; still accepted so old clients keep working.
    groupBy: v.optional(v.union(v.literal("item"), v.literal("crop"), v.literal("warehouse"), v.literal("date"))),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const t: CapState = { truncated: false };
    let allocations = (await capped(allocationsInRange(ctx, args.organizationId, args.startDate, args.endDate), t)).filter((a) =>
      ctx.canAccessWarehouse(a.warehouseId, "read")
    );
    
    // Filter by date range
    allocations = allocations.filter((a) => {
      if (args.startDate && a.createdAt < args.startDate) return false;
      if (args.endDate && a.createdAt > args.endDate) return false;
      return true;
    });
    
    // Enrich with related data
    const [itemNames, warehouseNames, userNames] = await Promise.all([
      namesOf(ctx, args.organizationId, "items"),
      namesOf(ctx, args.organizationId, "warehouses"),
      namesOf(ctx, args.organizationId, "users"),
    ]);
    const enrichedAllocations = allocations.map((allocation) => ({
      allocationId: allocation._id,
      itemId: allocation.itemId ?? "unknown",
      warehouseId: allocation.warehouseId,
      itemName: itemNames.get(allocation.itemId ?? "") ?? "Unknown",
      warehouseName: warehouseNames.get(allocation.warehouseId) ?? "Unknown",
      quantity: allocation.allocatedQuantity,
      createdBy: userNames.get(allocation.createdBy) ?? "Unknown",
      createdAt: allocation.createdAt,
    }));

    // Group by item
    const byItem: Record<string, { itemName: string; totalQuantity: number; allocationCount: number }> = {};
    for (const allocation of enrichedAllocations) {
      if (!byItem[allocation.itemId]) {
        byItem[allocation.itemId] = { itemName: allocation.itemName, totalQuantity: 0, allocationCount: 0 };
      }
      byItem[allocation.itemId].totalQuantity += allocation.quantity;
      byItem[allocation.itemId].allocationCount += 1;
    }
    
    // Group by warehouse
    const byWarehouse: Record<string, { warehouseName: string; totalQuantity: number; allocationCount: number }> = {};
    for (const allocation of enrichedAllocations) {
      if (!byWarehouse[allocation.warehouseId]) {
        byWarehouse[allocation.warehouseId] = { warehouseName: allocation.warehouseName, totalQuantity: 0, allocationCount: 0 };
      }
      byWarehouse[allocation.warehouseId].totalQuantity += allocation.quantity;
      byWarehouse[allocation.warehouseId].allocationCount += 1;
    }
    
    // Group by time period (daily)
    const timezone = (await ctx.db.get(args.organizationId))?.timezone;
    const byDate: Record<string, { date: string; count: number; totalQuantity: number }> = {};
    for (const allocation of enrichedAllocations) {
      const date = dayKey(timezone, allocation.createdAt);
      if (!byDate[date]) {
        byDate[date] = { date, count: 0, totalQuantity: 0 };
      }
      byDate[date].count += 1;
      byDate[date].totalQuantity += allocation.quantity;
    }
    
    const summary = {
      totalAllocations: allocations.length,
      totalQuantity: allocations.reduce((sum, a) => sum + a.allocatedQuantity, 0),
      averageQuantity: allocations.length > 0 
        ? Math.round(allocations.reduce((sum, a) => sum + a.allocatedQuantity, 0) / allocations.length) 
        : 0,
      uniqueItems: Object.keys(byItem).length,
      uniqueWarehouses: Object.keys(byWarehouse).length,
    };
    
    // Rows for the selected grouping (what the Reports page charts and exports)
    const groupBy = args.groupBy === "crop" ? "item" : (args.groupBy ?? "item");
    const groups =
      groupBy === "warehouse"
        ? Object.values(byWarehouse).map((g) => ({ groupKey: g.warehouseName, count: g.allocationCount, totalQuantity: g.totalQuantity }))
        : groupBy === "date"
          ? Object.values(byDate)
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((g) => ({ groupKey: g.date, count: g.count, totalQuantity: g.totalQuantity }))
          : Object.values(byItem).map((g) => ({ groupKey: g.itemName, count: g.allocationCount, totalQuantity: g.totalQuantity }));

    return {
      summary,
      groupBy,
      groups: groups.map((g) => ({ ...g, avgQuantity: g.count > 0 ? g.totalQuantity / g.count : 0 })),
      allocations: enrichedAllocations,
      byItem: Object.values(byItem),
      byWarehouse: Object.values(byWarehouse),
      byDate: Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date)),
      dateRange: {
        startDate: args.startDate,
        endDate: args.endDate,
      },
      generatedAt: Date.now(),
      truncated: t.truncated,
    };
  },
});

// Resource usage report
export const getResourceUsageReport = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const t: CapState = { truncated: false };
    const resources = await capped(ctx.db
      .query("resources")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t);
    
    // Get allocations in date range to calculate resource consumption
    let allocations = (await capped(allocationsInRange(ctx, args.organizationId, args.startDate, args.endDate), t)).filter((a) =>
      ctx.canAccessWarehouse(a.warehouseId, "read")
    );
    
    // Filter by date range
    allocations = allocations.filter((a) => {
      if (args.startDate && a.createdAt < args.startDate) return false;
      if (args.endDate && a.createdAt > args.endDate) return false;
      return true;
    });
    
    const orgItems = await capped(ctx.db
      .query("items")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t);
    const itemNames = new Map<string, string>(
      orgItems.map((i): [string, string] => [i._id, i.name])
    );

    // Calculate resource consumption per resource
    const allLinks = await ctx.db.query("itemResources").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).collect();
    const resourceUsage = await Promise.all(
      resources.map(async (resource) => {
        const itemResourceLinks = allLinks.filter((l) => l.resourceId === resource._id);
        const linkByTarget = new Map<string, number>(
          itemResourceLinks.map((l): [string, number] => [l.itemId, l.requiredQuantity])
        );
        
        // Calculate consumption from allocations
        let totalConsumed = 0;
        const consumptionByItem: Record<string, { itemName: string; consumed: number; allocations: number }> = {};
        
        for (const allocation of allocations) {
          const targetId = allocation.itemId;
          const requiredQuantity = targetId ? linkByTarget.get(targetId) : undefined;
          if (targetId && requiredQuantity !== undefined) {
            const consumed = requiredQuantity * allocation.allocatedQuantity;
            totalConsumed += consumed;
            
            const itemName = itemNames.get(targetId) ?? "Unknown";
            if (!consumptionByItem[itemName]) {
              consumptionByItem[itemName] = { itemName, consumed: 0, allocations: 0 };
            }
            consumptionByItem[itemName].consumed += consumed;
            consumptionByItem[itemName].allocations += 1;
          }
        }
        
        const daysInRange = args.startDate && args.endDate 
          ? Math.max(1, (args.endDate - args.startDate) / 86400000)
          : 30; // Default to 30 days
        
        const averageDailyUsage = totalConsumed / daysInRange;
        const daysUntilDepletion = resource.stockQuantity > 0 && averageDailyUsage > 0
          ? Math.floor(resource.stockQuantity / averageDailyUsage)
          : null;
        
        return {
          resourceId: resource._id,
          resourceName: resource.name,
          name: resource.name,
          type: resource.type,
          unit: resource.unit,
          currentStock: resource.stockQuantity,
          totalConsumed,
          totalUsed: totalConsumed,
          averageDailyUsage: Math.round(averageDailyUsage * 100) / 100,
          avgDailyUsage: Math.round(averageDailyUsage * 100) / 100,
          daysUntilDepletion,
          status: resource.stockQuantity <= 0
            ? "depleted"
            : daysUntilDepletion !== null && daysUntilDepletion < 7
            ? "critical" 
            : daysUntilDepletion !== null && daysUntilDepletion < 30 
              ? "warning" 
              : resource.stockQuantity === 0 
                ? "depleted" 
                : "healthy",
          consumptionByItem: Object.values(consumptionByItem),
        };
      })
    );
    
    const summary = {
      totalResources: resources.length,
      fertilizers: resources.filter(r => r.type === "FERTILIZER").length,
      pesticides: resources.filter(r => r.type === "PESTICIDE").length,
      depleted: resourceUsage.filter(r => r.status === "depleted").length,
      critical: resourceUsage.filter(r => r.status === "critical").length,
      warning: resourceUsage.filter(r => r.status === "warning").length,
      healthy: resourceUsage.filter(r => r.status === "healthy").length,
      totalConsumed: resourceUsage.reduce((sum, r) => sum + r.totalConsumed, 0),
      totalUsed: resourceUsage.reduce((sum, r) => sum + r.totalConsumed, 0),
      totalStock: resources.reduce((sum, r) => sum + r.stockQuantity, 0),
      atRiskCount: resourceUsage.filter((r) => r.status === "critical" || r.status === "depleted").length,
    };
    
    return {
      summary,
      resources: resourceUsage,
      dateRange: {
        startDate: args.startDate,
        endDate: args.endDate,
      },
      generatedAt: Date.now(),
      truncated: t.truncated,
    };
  },
});

// Item performance report
export const getItemReport = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const t: CapState = { truncated: false };
    const items = await capped(ctx.db
      .query("items")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t);
    
    // Get allocations for date range
    let allocations = (await capped(allocationsInRange(ctx, args.organizationId, args.startDate, args.endDate), t)).filter((a) =>
      ctx.canAccessWarehouse(a.warehouseId, "read")
    );
    
    allocations = allocations.filter((a) => {
      if (args.startDate && a.createdAt < args.startDate) return false;
      if (args.endDate && a.createdAt > args.endDate) return false;
      return true;
    });
    
    const [allLinks, resourceNames, travelling] = await Promise.all([
      ctx.db.query("itemResources").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).collect(),
      namesOf(ctx, args.organizationId, "resources"),
      ctx.db.query("transfers").withIndex("by_status", (q) => q.eq("organizationId", args.organizationId).eq("status", "IN_TRANSIT")).collect(),
    ]);
    const allocationsOf = groupBy(allocations, (a) => a.itemId);
    const linksOf = groupBy(allLinks, (l) => l.itemId);
    const itemPerformance = (
      items.map((item) => {
        const itemAllocations = allocationsOf.get(item._id) ?? [];
        const onTheWay = travelling.filter((x) => x.itemId === item._id).reduce((sum, x) => sum + x.quantity, 0);
        const totalAllocated = itemAllocations.reduce((sum, a) => sum + a.allocatedQuantity, 0);
        const allocationCount = itemAllocations.length;
        const averageAllocation = allocationCount > 0 ? Math.round(totalAllocated / allocationCount) : 0;
        
        // Get resource requirements
        const resourceRequirements = (linksOf.get(item._id) ?? []).map((link) => ({
          resourceName: resourceNames.get(link.resourceId) ?? "Unknown",
          requiredPerUnit: link.requiredQuantity,
          totalUsed: link.requiredQuantity * totalAllocated,
        }));

        return {
          itemId: item._id,
          itemName: item.name,
          name: item.name,
          status: item.status,
          totalQuantity: item.quantity,
          totalAllocated,
          remainingQuantity: item.quantity - totalAllocated - onTheWay,
          allocationCount,
          averageAllocation,
          allocationRate: item.quantity > 0 ? Math.round((totalAllocated / item.quantity) * 100) : 0,
          resourceRequirements,
          resourceCount: resourceRequirements.length,
        };
      })
    );
    
    // Group by status
    const byStatus: Record<string, number> = {
      PLANTED: 0,
      GROWING: 0,
      HARVESTED: 0,
      STORED: 0,
    };
    items.forEach(item => {
      byStatus[item.status] = (byStatus[item.status] || 0) + 1;
    });
    
    const summary = {
      totalItems: items.length,
      totalQuantity: items.reduce((sum, c) => sum + c.quantity, 0),
      totalAllocated: itemPerformance.reduce((sum, c) => sum + c.totalAllocated, 0),
      allocatedItems: itemPerformance.filter((c) => c.allocationCount > 0).length,
      avgAllocationRate: itemPerformance.length > 0
        ? Math.round(itemPerformance.reduce((sum, c) => sum + c.allocationRate, 0) / itemPerformance.length)
        : 0,
      byStatus,
    };
    
    return {
      summary,
      items: itemPerformance,
      dateRange: {
        startDate: args.startDate,
        endDate: args.endDate,
      },
      generatedAt: Date.now(),
      truncated: t.truncated,
    };
  },
});

// Comprehensive dashboard summary
export const getDashboardSummary = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const t: CapState = { truncated: false };
    const [allWarehouses, items, resources, allAllocations, recentLogs] = await Promise.all([
      capped(ctx.db
        .query("warehouses")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t),
      capped(ctx.db
        .query("items")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t),
      capped(ctx.db
        .query("resources")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t),
      capped(ctx.db
        .query("allocations")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t),
      ctx.db
        .query("auditLogs")
        .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
        .order("desc")
        .take(ctx.permittedWarehouseIds ? 100 : 10),
    ]);
    const warehouses = allWarehouses.filter((w) => ctx.canAccessWarehouse(w._id, "read"));
    const auditLogs = recentLogs.filter(await namesNoHiddenWarehouse(ctx)).slice(0, 10);
    const allocations = allAllocations.filter((a) => ctx.canAccessWarehouse(a.warehouseId, "read"));
    
    // Calculate warehouse utilization
    const warehouseUtilization = warehouses.map(w => ({
      id: w._id,
      name: w.name,
      utilization: w.totalCapacity > 0 ? Math.round((w.usedCapacity / w.totalCapacity) * 100) : 0,
    }));
    
    // Allocation trend (last 30 days)
    const thirtyDaysAgo = Date.now() - 30 * 86400000;
    const recentAllocations = allocations.filter(a => a.createdAt >= thirtyDaysAgo);
    
    // Group by day
    const timezone = (await ctx.db.get(args.organizationId))?.timezone;
    const allocationTrend: Record<string, number> = {};
    recentAllocations.forEach(a => {
      const date = dayKey(timezone, a.createdAt);
      allocationTrend[date] = (allocationTrend[date] || 0) + 1;
    });
    
    // Item status distribution
    const itemStatusDistribution = {
      PLANTED: items.filter(c => c.status === "PLANTED").length,
      GROWING: items.filter(c => c.status === "GROWING").length,
      HARVESTED: items.filter(c => c.status === "HARVESTED").length,
      STORED: items.filter(c => c.status === "STORED").length,
    };

    const avgUtilization = warehouses.length > 0
      ? warehouses.reduce((sum, w) => sum + (w.totalCapacity > 0 ? (w.usedCapacity / w.totalCapacity) * 100 : 0), 0) / warehouses.length
      : 0;

    const minimum = await defaultMinimum(ctx, args.organizationId);
    const outOfStock = resources.filter(r => r.stockQuantity <= 0).length;
    const lowStock = resources.filter(r => r.stockQuantity > 0 && r.stockQuantity < (r.minStockThreshold ?? minimum)).length;
    const resourceStatus = { inStock: resources.length - outOfStock - lowStock, lowStock, outOfStock };

    return {
      summary: {
        totalWarehouses: warehouses.length,
        totalItems: items.length,
        totalAllocations: allocations.length,
        totalResources: resources.length,
        avgUtilization: Math.round(avgUtilization * 10) / 10,
      },
      warehouseUtilization,
      resourceStatus,
      allocationTrend: Object.entries(allocationTrend)
        .map(([date, count]) => ({ date, count }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      itemStatusDistribution,
      recentActivity: auditLogs,
      generatedAt: Date.now(),
      truncated: t.truncated,
    };
  },
});

type ValuationMethod = "FIFO" | "FEFO" | "WEIGHTED_AVG";

function valueFromLayers(
  onHand: number,
  layers: { quantity: number; unitCost: number; sortKey: number }[],
  fallbackUnitCost: number,
  method: ValuationMethod
): { unitCost: number; totalValue: number } {
  if (onHand <= 0) return { unitCost: 0, totalValue: 0 };
  if (layers.length === 0) {
    return {
      unitCost: Math.round(fallbackUnitCost * 100) / 100,
      totalValue: Math.round(onHand * fallbackUnitCost * 100) / 100,
    };
  }

  if (method === "WEIGHTED_AVG") {
    const totalLayerQty = layers.reduce((s, l) => s + l.quantity, 0);
    const totalLayerVal = layers.reduce((s, l) => s + l.quantity * l.unitCost, 0);
    const avgCost = totalLayerQty > 0 ? totalLayerVal / totalLayerQty : fallbackUnitCost;
    return {
      unitCost: Math.round(avgCost * 100) / 100,
      totalValue: Math.round(onHand * avgCost * 100) / 100,
    };
  }

  // FIFO / FEFO: newest/last-remaining layers represent current on-hand stock
  const ordered = [...layers].sort((a, b) => b.sortKey - a.sortKey);
  let remaining = onHand;
  let totalValue = 0;
  for (const layer of ordered) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, layer.quantity);
    totalValue += take * layer.unitCost;
    remaining -= take;
  }
  if (remaining > 0) {
    totalValue += remaining * fallbackUnitCost;
  }
  const effectiveUnit = totalValue / onHand;
  return {
    unitCost: Math.round(effectiveUnit * 100) / 100,
    totalValue: Math.round(totalValue * 100) / 100,
  };
}

/** Inventory valuation report supporting FIFO, FEFO, and WEIGHTED_AVG. */
export const getValuationReport = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    method: v.optional(v.union(v.literal("FIFO"), v.literal("FEFO"), v.literal("WEIGHTED_AVG"))),
  },
  handler: async (ctx, args) => {
    const t: CapState = { truncated: false };
    const [org, allItems, resources, allocations, priceHistory] = await Promise.all([
      ctx.db.get(args.organizationId),
      capped(ctx.db.query("items").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t),
      capped(ctx.db.query("resources").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t),
      capped(ctx.db.query("allocations").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t),
      capped(ctx.db.query("supplierPriceHistory").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)), t),
    ]);

    const method: ValuationMethod = args.method ?? org?.valuationMethod ?? "FIFO";

    const itemRows = allItems.map((item) => {
      const unitCost = item.unitCost ?? 0;
      const itemAllocs = allocations.filter((a) => a.itemId === item._id);
      const layers = itemAllocs.map((a) => ({
        quantity: a.allocatedQuantity,
        unitCost,
        sortKey: method === "FEFO" ? (a.expiresAt ?? a.createdAt) : a.createdAt,
      }));
      const val = valueFromLayers(item.quantity, layers, unitCost, method);
      return {
        itemId: item._id,
        name: item.name,
        quantity: item.quantity,
        unitCost: val.unitCost,
        totalValue: val.totalValue,
      };
    });

    const resourceRows = resources.map((res) => {
      const fallback = res.unitCost ?? 0;
      const layers = priceHistory
        .filter((p) => p.resourceId === res._id)
        .map((p) => ({
          quantity: p.quantity,
          unitCost: p.unitCost,
          sortKey: p.recordedAt,
        }));
      const val = valueFromLayers(res.stockQuantity, layers, fallback, method);
      return {
        resourceId: res._id,
        name: res.name,
        stockQuantity: res.stockQuantity,
        unitCost: val.unitCost,
        totalValue: val.totalValue,
      };
    });

    const totalItemsValue = Math.round(itemRows.reduce((s, r) => s + r.totalValue, 0) * 100) / 100;
    const totalResourcesValue = Math.round(resourceRows.reduce((s, r) => s + r.totalValue, 0) * 100) / 100;

    return {
      method,
      totalItemsValue,
      totalResourcesValue,
      totalInventoryValue: Math.round((totalItemsValue + totalResourcesValue) * 100) / 100,
      items: itemRows,
      resources: resourceRows,
      generatedAt: Date.now(),
      truncated: t.truncated,
    };
  },
});
