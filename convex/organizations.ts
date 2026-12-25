import { scan } from "./alerts";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getCurrentUser, requireOrganization } from "./lib/auth";
import { describeChanges, logAudit } from "./lib/activity";
import { CURRENCIES } from "./lib/currencies";
import { industryValidator } from "./lib/domain";
import { isValidEmail, normalizeEmail } from "./lib/password";

// Organizations are tenants. A user belongs to exactly one (users.organizationId).

// Get organization by ID (members only)
export const getOrganization = query({
  args: { id: v.id("organizations") },
  handler: async (ctx, args) => {
    const user = await getCurrentUser(ctx);
    if (!user || user.organizationId !== args.id) return null;
    return await ctx.db.get(args.id);
  },
});

// List organizations the signed-in user belongs to
export const listOrganizations = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user?.organizationId) return [];
    const org = await ctx.db.get(user.organizationId);
    return org ? [org] : [];
  },
});

const customDomainConfigValidator = v.object({
  terms: v.optional(
    v.object({
      item: v.optional(v.string()),
      items: v.optional(v.string()),
      resource: v.optional(v.string()),
      resources: v.optional(v.string()),
      warehouse: v.optional(v.string()),
      warehouses: v.optional(v.string()),
      allocation: v.optional(v.string()),
      allocations: v.optional(v.string()),
    })
  ),
  statusLabels: v.optional(v.record(v.string(), v.string())),
  resourceTypeLabels: v.optional(v.record(v.string(), v.string())),
});

// Update organization name and/or industry profile (Admin only)
export const updateOrganization = mutation({
  args: {
    id: v.id("organizations"),
    name: v.optional(v.string()),
    industry: v.optional(industryValidator),
    capacityWarningPct: v.optional(v.number()),
    capacityCriticalPct: v.optional(v.number()),
    valuationMethod: v.optional(
      v.union(v.literal("FIFO"), v.literal("FEFO"), v.literal("WEIGHTED_AVG"))
    ),
    locale: v.optional(v.string()),
    currency: v.optional(v.string()),
    timezone: v.optional(v.string()),
    notificationEmail: v.optional(v.string()),
    emailNotificationsEnabled: v.optional(v.boolean()),
    weeklyDigestEnabled: v.optional(v.boolean()),
    customDomainConfig: v.optional(customDomainConfigValidator),
  },
  handler: async (ctx, args) => {
    const me = await requireOrganization(ctx, args.id, ["ADMIN"]);
    const updates: {
      name?: string;
      industry?: typeof args.industry;
      capacityWarningPct?: number;
      capacityCriticalPct?: number;
      valuationMethod?: typeof args.valuationMethod;
      locale?: string;
      currency?: string;
      timezone?: string;
      notificationEmail?: string;
      emailNotificationsEnabled?: boolean;
      weeklyDigestEnabled?: boolean;
      customDomainConfig?: typeof args.customDomainConfig;
      updatedAt: number;
    } = {
      updatedAt: Date.now(),
    };
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (!name) throw new ConvexError("Organization name is required");
      if (name.length > 100) throw new ConvexError("Organization name must be at most 100 characters");
      updates.name = name;
    }
    if (args.industry !== undefined) {
      updates.industry = args.industry;
    }
    if (args.capacityWarningPct !== undefined) {
      if (!Number.isFinite(args.capacityWarningPct) || args.capacityWarningPct < 1 || args.capacityWarningPct > 99) {
        throw new ConvexError("Warning threshold must be between 1 and 99");
      }
      updates.capacityWarningPct = args.capacityWarningPct;
    }
    if (args.capacityCriticalPct !== undefined) {
      if (!Number.isFinite(args.capacityCriticalPct) || args.capacityCriticalPct < 1 || args.capacityCriticalPct > 100) {
        throw new ConvexError("Critical threshold must be between 1 and 100");
      }
      updates.capacityCriticalPct = args.capacityCriticalPct;
    }
    if (args.customDomainConfig !== undefined) {
      for (const term of Object.values(args.customDomainConfig.terms ?? {})) {
        if (term && term.trim().length > 40) throw new ConvexError("A custom name can have at most 40 characters");
      }
      updates.customDomainConfig = args.customDomainConfig;
    }
    if (args.valuationMethod !== undefined) {
      updates.valuationMethod = args.valuationMethod;
    }
    if (args.locale !== undefined) {
      const locale = args.locale.trim();
      if (!/^(en|hi)(-[A-Z]{2})?$/.test(locale)) throw new ConvexError("The language must be English (en) or Hindi (hi)");
      updates.locale = locale;
    }
    if (args.currency !== undefined) {
      const currency = args.currency.trim().toUpperCase();
      if (!CURRENCIES.includes(currency)) throw new ConvexError("Currency must be a 3-letter ISO code, such as USD or INR");
      updates.currency = currency;
    }
    if (args.timezone !== undefined) {
      const tz = args.timezone.trim();
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz || "none" });
      } catch {
        throw new ConvexError("Unknown time zone");
      }
      updates.timezone = tz;
    }
    if (args.notificationEmail !== undefined) {
      const email = normalizeEmail(args.notificationEmail);
      if (email && !isValidEmail(email)) throw new ConvexError("Enter a valid notification email address");
      updates.notificationEmail = email || undefined;
    }
    if (args.emailNotificationsEnabled !== undefined) {
      updates.emailNotificationsEnabled = args.emailNotificationsEnabled;
    }
    if (args.weeklyDigestEnabled !== undefined) {
      updates.weeklyDigestEnabled = args.weeklyDigestEnabled;
    }
    if (updates.capacityWarningPct !== undefined || updates.capacityCriticalPct !== undefined) {
      const current = await ctx.db.get(args.id);
      const warning = updates.capacityWarningPct ?? current?.capacityWarningPct;
      const critical = updates.capacityCriticalPct ?? current?.capacityCriticalPct;
      if (warning !== undefined && critical !== undefined && warning >= critical) {
        throw new ConvexError("The warning threshold must be lower than the critical threshold");
      }
    }
    const before = await ctx.db.get(args.id);
    await ctx.db.patch(args.id, updates);
    if (updates.capacityWarningPct !== undefined || updates.capacityCriticalPct !== undefined) await scan(ctx, args.id);
    await logAudit(ctx, {
      action: "UPDATE_ORGANIZATION", entityType: "organization", entityId: args.id,
      performedBy: me._id, organizationId: args.id,
      details: {
        changed: describeChanges(before ?? {}, { ...updates, customDomainConfig: undefined }),
        customDomainConfigUpdated: updates.customDomainConfig !== undefined || undefined,
      },
    });
    return args.id;
  },
});
