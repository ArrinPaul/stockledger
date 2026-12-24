import { isWidgetAccent } from "./lib/widgetAccents";
import { ConvexError, v } from "convex/values";
import { ALL_ROLES, MANAGE_ROLES, type Role } from "./lib/auth";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";

export const layoutScopeValidator = v.union(
  v.literal("org"),
  v.literal("role"),
  v.literal("user")
);

export const widgetItemValidator = v.object({
  id: v.string(),
  type: v.string(),
  x: v.number(),
  y: v.number(),
  w: v.number(),
  h: v.number(),
  config: v.optional(v.any()),
});

/** Server-enforced widget permission matrix. */
export const WIDGET_REQUIRED_ROLES: Record<string, Role[]> = {
  kpi_strip: ALL_ROLES,
  quick_actions: ALL_ROLES,
  warehouse_util_chart: ALL_ROLES,
  item_pie_chart: ALL_ROLES,
  resource_stock_chart: ALL_ROLES,
  allocation_history_chart: ALL_ROLES,
  capacity_heatmap: ALL_ROLES,
  expiring_lots: ALL_ROLES,
  low_stock_watchlist: ALL_ROLES,
  open_orders: ALL_ROLES,
  activity_feed: ALL_ROLES,
  ai_recommendations: ALL_ROLES,
  saved_report: MANAGE_ROLES,
  setup_hub: ["ADMIN"],
};

function resolveScopeId(
  scope: "org" | "role" | "user",
  scopeId: string | undefined,
  callerUserId: string,
  callerRole: Role
): string {
  if (scope === "org") return "default";
  if (scope === "role") {
    const r = (scopeId ?? callerRole).toUpperCase();
    if (r !== "ADMIN" && r !== "MANAGER" && r !== "OPERATOR") {
      throw new ConvexError("Invalid role scopeId");
    }
    return r;
  }
  const targetUserId = scopeId ?? callerUserId;
  if (targetUserId !== callerUserId && callerRole !== "ADMIN") {
    throw new ConvexError("Permission denied: only ADMIN can configure another user's layout");
  }
  return targetUserId;
}

/** Managers may change every layout except the one admins get. */
function assertCanChangeScope(scope: "org" | "role" | "user", scopeId: string, callerRole: Role) {
  if (scope === "role" && scopeId === "ADMIN" && callerRole !== "ADMIN") {
    throw new ConvexError("Permission denied: only an admin can change the Admin layout");
  }
}

/**
 * Resolve effective dashboard layout for the current user.
 * Order: user -> role -> org default -> null (frontend uses industry preset).
 * Filters out any widgets the caller's role is not permitted to read.
 */
export const getDashboardLayout = orgQuery({
  args: {
    organizationId: v.id("organizations"),
    scope: v.optional(layoutScopeValidator),
    scopeId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Explicit scope lookup (used by edit mode when switching scopes)
    if (args.scope) {
      const resolvedId = resolveScopeId(args.scope, args.scopeId, ctx.user._id, ctx.role);
      const exact = await ctx.db
        .query("dashboardLayouts")
        .withIndex("by_org_scope", (q) =>
          q
            .eq("organizationId", args.organizationId)
            .eq("scope", args.scope!)
            .eq("scopeId", resolvedId)
        )
        .first();
      if (!exact) return null;
      return {
        ...exact,
        widgets: exact.widgets.filter((w) => {
          const allowed = WIDGET_REQUIRED_ROLES[w.type];
          return allowed ? allowed.includes(ctx.role) : false;
        }),
      };
    }

    // Standard resolution order: user -> role -> org
    const candidates: Array<{ scope: "user" | "role" | "org"; scopeId: string }> = [
      { scope: "user", scopeId: ctx.user._id },
      { scope: "role", scopeId: ctx.role },
      { scope: "org", scopeId: "default" },
    ];

    for (const c of candidates) {
      const found = await ctx.db
        .query("dashboardLayouts")
        .withIndex("by_org_scope", (q) =>
          q
            .eq("organizationId", args.organizationId)
            .eq("scope", c.scope)
            .eq("scopeId", c.scopeId)
        )
        .first();
      if (found) {
        return {
          ...found,
          widgets: found.widgets.filter((w) => {
            const allowed = WIDGET_REQUIRED_ROLES[w.type];
            return allowed ? allowed.includes(ctx.role) : false;
          }),
        };
      }
    }

    return null;
  },
});

export const saveDashboardLayout = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    scope: layoutScopeValidator,
    scopeId: v.optional(v.string()),
    templateId: v.optional(v.string()),
    widgets: v.array(widgetItemValidator),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const resolvedScopeId = resolveScopeId(args.scope, args.scopeId, ctx.user._id, ctx.role);
    assertCanChangeScope(args.scope, resolvedScopeId, ctx.role);

    if (args.scope === "user" && resolvedScopeId !== ctx.user._id) {
      const targetId = ctx.db.normalizeId("users", resolvedScopeId);
      const target = targetId && (await ctx.db.get(targetId));
      if (!target || target.organizationId !== args.organizationId) {
        throw new ConvexError("That person is not in this organization");
      }
    }

    if (args.widgets.length > 30) {
      throw new ConvexError("Too many dashboard widgets (max 30)");
    }
    if (new Set(args.widgets.map((w) => w.id)).size !== args.widgets.length) {
      throw new ConvexError("Each dashboard widget needs its own id");
    }

    for (const w of args.widgets) {
      const allowed = WIDGET_REQUIRED_ROLES[w.type];
      if (!allowed) {
        throw new ConvexError(`Unknown dashboard widget type "${w.type}"`);
      }
      if (!allowed.includes(ctx.role)) {
        throw new ConvexError(`Permission denied: your role cannot add widget "${w.type}"`);
      }
      if (!Number.isFinite(w.w) || w.w < 1 || w.w > 2) {
        throw new ConvexError("Widget width must be 1 or 2");
      }
      if (!Number.isFinite(w.h) || w.h < 1 || w.h > 4) {
        throw new ConvexError("Widget height must be between 1 and 4");
      }
      if (!Number.isFinite(w.x) || w.x < 0 || !Number.isFinite(w.y) || w.y < 0) {
        throw new ConvexError("Widget coordinates must be non-negative");
      }
      if (w.config !== undefined) {
        // config is free-form (saved reports keep an id there, any widget can keep a custom title), so bound it
        if (typeof w.config !== "object" || w.config === null || Array.isArray(w.config)) {
          throw new ConvexError("Widget settings must be an object");
        }
        if (JSON.stringify(w.config).length > 2000) {
          throw new ConvexError("Widget settings are too large");
        }
        const title = (w.config as Record<string, unknown>).title;
        if (title !== undefined && (typeof title !== "string" || title.length > 60)) {
          throw new ConvexError("Widget title must be text of at most 60 characters");
        }
        const accent = (w.config as Record<string, unknown>).accent;
        if (accent !== undefined && !isWidgetAccent(accent)) {
          throw new ConvexError("Widget colour must be one of the offered colours");
        }
      }
    }

    const existing = await ctx.db
      .query("dashboardLayouts")
      .withIndex("by_org_scope", (q) =>
        q
          .eq("organizationId", args.organizationId)
          .eq("scope", args.scope)
          .eq("scopeId", resolvedScopeId)
      )
      .first();

    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        templateId: args.templateId?.trim() || existing.templateId,
        // widgets this person may not see were left out of what they edited, so keep them
        widgets: [...args.widgets, ...existing.widgets.filter((w) => !WIDGET_REQUIRED_ROLES[w.type]?.includes(ctx.role))],
        version: existing.version + 1,
        updatedAt: now,
      });
      await logAudit(ctx, {
        action: "UPDATE_DASHBOARD_LAYOUT",
        entityType: "dashboardLayout",
        entityId: existing._id,
        performedBy: ctx.user._id,
        organizationId: args.organizationId,
        details: { scope: args.scope, scopeId: resolvedScopeId, widgetCount: args.widgets.length },
      });
      return existing._id;
    }

    const id = await ctx.db.insert("dashboardLayouts", {
      organizationId: args.organizationId,
      scope: args.scope,
      scopeId: resolvedScopeId,
      templateId: args.templateId?.trim() || undefined,
      widgets: args.widgets,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    await logAudit(ctx, {
      action: "CREATE_DASHBOARD_LAYOUT",
      entityType: "dashboardLayout",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { scope: args.scope, scopeId: resolvedScopeId, widgetCount: args.widgets.length },
    });
    return id;
  },
});

export const resetDashboardLayout = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    scope: layoutScopeValidator,
    scopeId: v.optional(v.string()),
  },
  roles: MANAGE_ROLES,
  handler: async (ctx, args) => {
    const resolvedScopeId = resolveScopeId(args.scope, args.scopeId, ctx.user._id, ctx.role);
    assertCanChangeScope(args.scope, resolvedScopeId, ctx.role);
    const existing = await ctx.db
      .query("dashboardLayouts")
      .withIndex("by_org_scope", (q) =>
        q
          .eq("organizationId", args.organizationId)
          .eq("scope", args.scope)
          .eq("scopeId", resolvedScopeId)
      )
      .first();

    if (existing) {
      await ctx.db.delete(existing._id);
      await logAudit(ctx, {
        action: "RESET_DASHBOARD_LAYOUT",
        entityType: "dashboardLayout",
        entityId: existing._id,
        performedBy: ctx.user._id,
        organizationId: args.organizationId,
        details: { scope: args.scope, scopeId: resolvedScopeId },
      });
    }
    return true;
  },
});
