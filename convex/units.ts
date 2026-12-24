import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { MANAGE_ROLES } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import { unitInUse } from "./lib/openReferences";

/** Pure conversion between two compatible units sharing the same baseUnitSymbol. */
export function convertBetweenUnits(
  quantity: number,
  fromUnit: Pick<Doc<"unitDefinitions">, "symbol" | "baseUnitSymbol" | "conversionFactor">,
  toUnit: Pick<Doc<"unitDefinitions">, "symbol" | "baseUnitSymbol" | "conversionFactor">
) {
  if (!Number.isFinite(quantity)) {
    throw new ConvexError("Quantity must be a finite number");
  }
  if (fromUnit.baseUnitSymbol !== toUnit.baseUnitSymbol) {
    throw new ConvexError(
      `Incompatible units: ${fromUnit.symbol} (base ${fromUnit.baseUnitSymbol}) cannot convert to ${toUnit.symbol} (base ${toUnit.baseUnitSymbol})`
    );
  }
  const inBase = quantity * fromUnit.conversionFactor;
  return inBase / toUnit.conversionFactor;
}

export const listUnits = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("unitDefinitions")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .collect();
  },
});

export const createUnit = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    name: v.string(),
    symbol: v.string(),
    baseUnitSymbol: v.string(),
    conversionFactor: v.number(),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const name = args.name.trim();
    const symbol = args.symbol.trim();
    const baseUnitSymbol = args.baseUnitSymbol.trim();
    if (!name || !symbol || !baseUnitSymbol) {
      throw new ConvexError("Unit name, symbol, and base unit symbol are required");
    }
    if (!Number.isFinite(args.conversionFactor) || args.conversionFactor <= 0) {
      throw new ConvexError("Conversion factor must be greater than 0");
    }
    const dup = await ctx.db
      .query("unitDefinitions")
      .withIndex("by_org_symbol", (q) =>
        q.eq("organizationId", args.organizationId).eq("symbol", symbol)
      )
      .first();
    if (dup) {
      throw new ConvexError(`Unit "${symbol}" already exists`);
    }
    const now = Date.now();
    const id = await ctx.db.insert("unitDefinitions", {
      organizationId: args.organizationId,
      name,
      symbol,
      baseUnitSymbol,
      conversionFactor: args.conversionFactor,
      createdAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "CREATE_UNIT",
      entityType: "unitDefinition",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { name, symbol, baseUnitSymbol, conversionFactor: args.conversionFactor },
    });
    return id;
  },
});

export const deleteUnit = orgMutation({
  args: { id: v.id("unitDefinitions") },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const doc = await ctx.getOrgDoc("unitDefinitions", args.id, "Unit");
    const inUse = await unitInUse(ctx, doc.organizationId, args.id);
    if (inUse) throw new ConvexError(`Cannot delete the unit ${doc.symbol}: ${inUse}. Give that item another unit first.`);
    await ctx.db.delete(args.id);
    await logAudit(ctx, {
      action: "DELETE_UNIT",
      entityType: "unitDefinition",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: doc.organizationId,
      details: { symbol: doc.symbol },
    });
    return args.id;
  },
});

export const convertQuantity = orgQuery({
  args: {
    quantity: v.number(),
    fromUnitId: v.id("unitDefinitions"),
    toUnitId: v.id("unitDefinitions"),
  },
  handler: async (ctx, args) => {
    const fromUnit = await ctx.getOrgDoc("unitDefinitions", args.fromUnitId, "From unit");
    const toUnit = await ctx.getOrgDoc("unitDefinitions", args.toUnitId, "To unit");
    if (fromUnit.organizationId !== toUnit.organizationId) {
      throw new ConvexError("Units must belong to the same organization");
    }
    return {
      quantity: convertBetweenUnits(args.quantity, fromUnit, toUnit),
      fromSymbol: fromUnit.symbol,
      toSymbol: toUnit.symbol,
    };
  },
});
