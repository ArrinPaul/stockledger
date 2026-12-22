/**
 * Sample data for the Stockwell platform.
 *
 * Seeds the signed-in user's own organization (Admin / Manager only) and only
 * when it has no warehouses yet. The dashboard shows a "Load sample data"
 * button that calls `setupTestEnvironment` for empty organizations.
 *
 * All sample allocations go through the same bookkeeping as real ones
 * (capacity, resource deductions, usage history, audit log), so stock levels
 * stay consistent and deallocating sample data restores the right amounts.
 */

import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { v } from "convex/values";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";

const DAY = 86400000;

async function seedOrganization(ctx: MutationCtx, organizationId: Id<"organizations">, user: Doc<"users">) {
  const existing = await ctx.db
    .query("warehouses")
    .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
    .first();
  if (existing) {
    return { success: false, message: "This organization already has data. Sample data was not added.", organizationId };
  }

  const org = await ctx.db.get(organizationId);
  const industry = org?.industry ?? "AGRICULTURE";

  const now = Date.now();
  const base = { organizationId, createdAt: now, updatedAt: now };

  const wh = async (name: string, location: string, totalCapacity: number) =>
    ctx.db.insert("warehouses", { ...base, name, location, totalCapacity, usedCapacity: 0 });
  const item = async (name: string, quantity: number, status: Doc<"items">["status"], sku?: string, unit?: string) =>
    ctx.db.insert("items", { ...base, name, quantity, status, sku, unit });
  const res = async (name: string, type: Doc<"resources">["type"], stockQuantity: number, unit: string) =>
    ctx.db.insert("resources", { ...base, name, type, stockQuantity, unit });
  const link = (itemId: Id<"items">, resourceId: Id<"resources">, requiredQuantity: number) =>
    ctx.db.insert("itemResources", { itemId, resourceId, requiredQuantity, createdAt: now });

  if (industry !== "AGRICULTURE") {
    const presets: Record<string, {
      whs: [string, string, number][];
      items: [string, number, Doc<"items">["status"], string, string][];
      resources: [string, Doc<"resources">["type"], number, string][];
    }> = {
      RETAIL: {
        whs: [
          ["East Coast Fulfillment", "Newark Hub", 1500],
          ["West Coast Hub", "Oakland Pier", 1200],
          ["Returns & Overflow", "Zone C", 600],
        ],
        items: [
          ["Wireless Headphones Pro", 450, "READY", "SKU-AUD-101", "pcs"],
          ["USB-C Fast Charger 65W", 800, "STORED", "SKU-PWR-204", "pcs"],
          ["Ergonomic Laptop Stand", 300, "INBOUND", "SKU-ACC-309", "pcs"],
        ],
        resources: [
          ["Corrugated Mailer Box (M)", "PACKAGING", 1200, "boxes"],
          ["Thermal Shipping Labels", "CONSUMABLE", 3000, "labels"],
        ],
      },
      MANUFACTURING: {
        whs: [
          ["Main Assembly Plant", "Building A", 2000],
          ["Raw Materials Store", "Bay 4", 1800],
          ["QA Hold Bay", "Sector Q", 400],
        ],
        items: [
          ["48V Battery Pack Assembly", 220, "IN_PROGRESS", "ASM-BAT-48", "units"],
          ["Brushless Motor Housing", 540, "READY", "CMP-MTR-12", "units"],
          ["Control Board Rev C", 310, "QA_HOLD", "PCB-CTL-03", "boards"],
        ],
        resources: [
          ["Aluminum 6061 Extrusion", "RAW_MATERIAL", 900, "kg"],
          ["M4 Stainless Fastener Kit", "COMPONENT", 2400, "sets"],
        ],
      },
      COLD_CHAIN: {
        whs: [
          ["Cryo Vault -20C", "North Wing", 800],
          ["Chilled Room 2-8C", "South Wing", 1400],
          ["Ambient Staging", "Dock 2", 600],
        ],
        items: [
          ["Biologics Lot B-904", 320, "STORED", "LOT-BIO-904", "vials"],
          ["Diagnostic Kit Alpha", 480, "READY", "LOT-DX-112", "kits"],
          ["Stabilizer Solution", 150, "QA_HOLD", "LOT-STB-08", "bottles"],
        ],
        resources: [
          ["Dry Ice Gel Packs", "PACKAGING", 950, "packs"],
          ["Buffer Reagent 1L", "REAGENT", 220, "bottles"],
        ],
      },
      GENERAL: {
        whs: [
          ["Central Logistics Hub", "Gate 1", 2000],
          ["Regional Depot North", "Highway 9", 1000],
          ["Overflow Yard", "West Annex", 750],
        ],
        items: [
          ["Palletized Goods A", 600, "READY", "ITM-1001", "units"],
          ["Modular Shelving Kit", 350, "STORED", "ITM-1002", "kits"],
          ["Safety Gear Bundle", 420, "INBOUND", "ITM-1003", "sets"],
        ],
        resources: [
          ["Shrink Wrap Roll", "PACKAGING", 650, "rolls"],
          ["Barcode Label Roll", "CONSUMABLE", 1800, "rolls"],
        ],
      },
    };
    const cfg = presets[industry] ?? presets.GENERAL;
    const whIds = await Promise.all(cfg.whs.map(([n, l, c]) => wh(n, l, c)));
    const itemIds = await Promise.all(cfg.items.map(([n, q, s, sku, u]) => item(n, q, s, sku, u)));
    const resIds = await Promise.all(cfg.resources.map(([n, t, q, u]) => res(n, t, q, u)));
    await link(itemIds[0], resIds[0], 1);
    await link(itemIds[1], resIds[1], 2);

    const qty = 100;
    await ctx.db.patch(resIds[0], { stockQuantity: cfg.resources[0][2] - qty, updatedAt: now });
    await ctx.db.patch(whIds[0], { usedCapacity: qty, updatedAt: now });
    const allocId = await ctx.db.insert("allocations", {
      itemId: itemIds[0], warehouseId: whIds[0], allocatedQuantity: qty,
      createdBy: user._id, organizationId, createdAt: now - 2 * DAY,
    });
    await ctx.db.insert("resourceUsageHistory", {
      resourceId: resIds[0], quantityUsed: qty, allocationId: allocId,
      itemId: itemIds[0], organizationId, timestamp: now - 2 * DAY,
    });
    await logAudit(ctx, {
      action: "SEED_DATA", entityType: "system", entityId: organizationId,
      performedBy: user._id, organizationId,
      details: { industry, warehouses: whIds.length, items: itemIds.length, resources: resIds.length, allocations: 1 },
    });
    return {
      success: true,
      message: `Added ${whIds.length} facilities, ${itemIds.length} items, ${resIds.length} supplies and 1 allocation for ${industry}.`,
      organizationId,
    };
  }

  const w1 = await wh("North Ridge Silo 1", "Sector A — North Ridge", 1200);
  const w2 = await wh("Valley Cold Storage", "South Packing Complex", 600);
  const w3 = await wh("Eastside Grain Depot", "Highway 9 Spur", 2400);
  await wh("West Covered Yard", "West Perimeter", 850);

  const wheat = await item("Hard Red Winter Wheat", 520, "HARVESTED");
  const rice = await item("Jasmine Long-Grain Rice", 340, "GROWING");
  const corn = await item("Dent Corn (Hybrid 412)", 760, "PLANTED");
  const soybean = await item("Non-GMO Soybean", 240, "STORED");
  const barley = await item("Two-Row Malting Barley", 410, "GROWING");
  const sunflower = await item("High-Oleic Sunflower", 180, "PLANTED");

  const npk = await res("NPK 15-15-15 Granular", "FERTILIZER", 950, "kg");
  const urea = await res("Urea 46-0-0", "FERTILIZER", 820, "kg");
  const glyphosate = await res("Glyphosate 41% SL", "PESTICIDE", 580, "L");
  const chlorpyrifos = await res("Azoxystrobin Fungicide", "PESTICIDE", 140, "L");
  const potash = await res("Muriate of Potash (0-0-60)", "FERTILIZER", 380, "kg");

  await link(wheat, npk, 2);
  await link(wheat, glyphosate, 1);
  await link(rice, urea, 1);
  await link(corn, npk, 3);
  await link(corn, chlorpyrifos, 1);
  await link(soybean, glyphosate, 2);
  await link(barley, potash, 2);
  await link(sunflower, urea, 1);

  // Allocations, applied with full bookkeeping
  const plan: { itemId: Id<"items">; warehouseId: Id<"warehouses">; qty: number; daysAgo: number }[] = [
    { itemId: wheat, warehouseId: w1, qty: 150, daysAgo: 20 },
    { itemId: wheat, warehouseId: w1, qty: 100, daysAgo: 7 },
    { itemId: soybean, warehouseId: w2, qty: 100, daysAgo: 3 },
    { itemId: rice, warehouseId: w3, qty: 150, daysAgo: 1 },
  ];

  for (const p of plan) {
    const at = now - p.daysAgo * DAY;
    const links = await ctx.db.query("itemResources").withIndex("by_item", (q) => q.eq("itemId", p.itemId)).collect();
    const warehouse = (await ctx.db.get(p.warehouseId))!;
    await ctx.db.patch(p.warehouseId, { usedCapacity: warehouse.usedCapacity + p.qty });
    const allocationId = await ctx.db.insert("allocations", {
      itemId: p.itemId,
      warehouseId: p.warehouseId,
      allocatedQuantity: p.qty,
      createdBy: user._id,
      organizationId,
      createdAt: at,
    });
    for (const l of links) {
      const r = (await ctx.db.get(l.resourceId))!;
      const used = l.requiredQuantity * p.qty;
      await ctx.db.patch(l.resourceId, { stockQuantity: r.stockQuantity - used });
      await ctx.db.insert("resourceUsageHistory", {
        resourceId: l.resourceId, quantityUsed: used, allocationId, itemId: p.itemId, organizationId, timestamp: at,
      });
    }
    await ctx.db.insert("auditLogs", {
      action: "ALLOCATION_CREATED", entityType: "allocation", entityId: allocationId,
      performedBy: user._id, organizationId,
      details: { itemId: p.itemId, warehouseId: p.warehouseId, quantity: p.qty, sample: true },
      timestamp: at,
    });
  }

  await logAudit(ctx, {
    action: "SEED_DATA", entityType: "system", entityId: organizationId,
    performedBy: user._id, organizationId,
    details: { warehouses: 4, items: 6, resources: 5, allocations: plan.length },
  });

  return {
    success: true,
    message: `Added 4 warehouses, 6 items, 5 resources and ${plan.length} allocations.`,
    organizationId,
  };
}

// Seed a specific organization (must be your own; Admin / Manager)
export const seedData = orgMutation({
  args: { organizationId: v.id("organizations") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    return await seedOrganization(ctx, args.organizationId, ctx.user);
  },
});

// Seed the signed-in user's organization (used by the dashboard button)
export const setupTestEnvironment = orgMutation({
  args: { organizationName: v.optional(v.string()) },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    if (args.organizationName?.trim()) {
      await ctx.db.patch(ctx.orgId, { name: args.organizationName.trim(), updatedAt: Date.now() });
    }
    return await seedOrganization(ctx, ctx.orgId, ctx.user);
  },
});
