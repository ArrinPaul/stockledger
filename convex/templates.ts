import { ConvexError, v } from "convex/values";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import { getTemplate } from "./lib/templates";
import { WIDGET_REQUIRED_ROLES } from "./dashboardLayouts";

// Workspace templates (see convex/lib/templates.ts for the data). Admin only: a template changes how the whole
// organization looks. Applying never deletes data; it only adds what is missing and sets the look, and the look
// can be put back with revertTemplate.

/** The last template application, so the Settings page can offer "undo". */
export const getTemplateState = orgQuery({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const latest = await ctx.db
      .query("templateApplications")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .first();
    if (!latest) return null;
    return {
      templateId: latest.templateId,
      appliedAt: latest.appliedAt,
      replacedDashboard: latest.replacedDashboard,
      added: latest.added,
      reverted: latest.revertedAt !== undefined,
    };
  },
});

export const applyTemplate = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    templateId: v.string(),
    replaceDashboard: v.boolean(),
    setModules: v.optional(v.boolean()),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const template = getTemplate(args.templateId);
    if (!template) throw new ConvexError("Unknown template");
    for (const w of template.dashboard) {
      if (!WIDGET_REQUIRED_ROLES[w.type]) throw new ConvexError(`Template uses an unknown widget "${w.type}"`);
    }

    // orgMutation has already checked that args.organizationId is the caller's own organization.
    const org = await ctx.db.get(args.organizationId);
    if (!org) throw new ConvexError("Organization not found");
    const now = Date.now();

    // The org-wide dashboard layout, which is the one a template replaces.
    const layout = await ctx.db
      .query("dashboardLayouts")
      .withIndex("by_org_scope", (q) => q.eq("organizationId", args.organizationId).eq("scope", "org").eq("scopeId", "default"))
      .first();

    const previous = {
      industry: org.industry,
      customDomainConfig: org.customDomainConfig,
      hadDashboard: layout !== null,
      dashboard: layout?.widgets,
      modulesReplaced: args.setModules === true,
      enabledModules: org.enabledModules,
    };

    await ctx.db.patch(args.organizationId, {
      industry: template.industry,
      customDomainConfig: { ...(org.customDomainConfig ?? {}), terms: template.terms },
      ...(args.setModules ? { enabledModules: template.modules } : {}),
      updatedAt: now,
    });

    if (args.replaceDashboard) {
      if (layout) {
        await ctx.db.patch(layout._id, { widgets: template.dashboard, templateId: template.id, version: layout.version + 1, updatedAt: now });
      } else {
        await ctx.db.insert("dashboardLayouts", {
          organizationId: args.organizationId,
          scope: "org",
          scopeId: "default",
          templateId: template.id,
          widgets: template.dashboard,
          version: 1,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    const added = { categories: 0, units: 0, fields: 0, rules: 0 };

    const categories = await ctx.db
      .query("itemCategories")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .take(1000);
    const haveCategory = new Set(categories.map((c) => c.name.trim().toLowerCase()));
    for (const name of template.categories) {
      if (haveCategory.has(name.toLowerCase())) continue;
      await ctx.db.insert("itemCategories", { organizationId: args.organizationId, name, createdAt: now, updatedAt: now });
      added.categories++;
    }

    for (const u of template.units) {
      const exists = await ctx.db
        .query("unitDefinitions")
        .withIndex("by_org_symbol", (q) => q.eq("organizationId", args.organizationId).eq("symbol", u.symbol))
        .first();
      if (exists) continue;
      await ctx.db.insert("unitDefinitions", { organizationId: args.organizationId, ...u, createdAt: now, updatedAt: now });
      added.units++;
    }

    for (const f of template.customFields) {
      const same = await ctx.db
        .query("customFieldDefinitions")
        .withIndex("by_org_key", (q) => q.eq("organizationId", args.organizationId).eq("key", f.key))
        .collect();
      if (same.some((d) => (d.entityType ?? "item") === "item")) continue;
      await ctx.db.insert("customFieldDefinitions", {
        organizationId: args.organizationId,
        entityType: "item",
        name: f.name,
        key: f.key,
        fieldType: f.fieldType,
        options: f.options,
        required: false,
        archived: false,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      added.fields++;
    }

    for (const r of template.alertRules) {
      const exists = await ctx.db
        .query("alertRules")
        .withIndex("by_org_type", (q) => q.eq("organizationId", args.organizationId).eq("ruleType", r.ruleType))
        .first();
      if (exists) continue;
      await ctx.db.insert("alertRules", { organizationId: args.organizationId, ruleType: r.ruleType, enabled: true, thresholdValue: r.thresholdValue, createdAt: now, updatedAt: now });
      added.rules++;
    }

    const id = await ctx.db.insert("templateApplications", {
      organizationId: args.organizationId,
      templateId: template.id,
      appliedBy: ctx.user._id,
      appliedAt: now,
      replacedDashboard: args.replaceDashboard,
      previous,
      added,
    });
    await logAudit(ctx, {
      action: "APPLY_WORKSPACE_TEMPLATE",
      entityType: "organization",
      entityId: args.organizationId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { templateId: template.id, replaceDashboard: args.replaceDashboard, setModules: args.setModules === true, added },
    });
    return { applicationId: id, added };
  },
});

/** Puts back the industry, terms and dashboard from before the last application. Added categories, units, fields and rules stay. */
export const revertTemplate = orgMutation({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const latest = await ctx.db
      .query("templateApplications")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .first();
    if (!latest || latest.revertedAt !== undefined) throw new ConvexError("Nothing to undo");

    const now = Date.now();
    await ctx.db.patch(args.organizationId, {
      industry: latest.previous.industry,
      customDomainConfig: latest.previous.customDomainConfig,
      ...(latest.previous.modulesReplaced ? { enabledModules: latest.previous.enabledModules } : {}),
      updatedAt: now,
    });

    if (latest.replacedDashboard) {
      const layout = await ctx.db
        .query("dashboardLayouts")
        .withIndex("by_org_scope", (q) => q.eq("organizationId", args.organizationId).eq("scope", "org").eq("scopeId", "default"))
        .first();
      if (layout) {
        if (latest.previous.hadDashboard) {
          await ctx.db.patch(layout._id, { widgets: latest.previous.dashboard, version: layout.version + 1, updatedAt: now });
        } else {
          await ctx.db.delete(layout._id);
        }
      }
    }

    await ctx.db.patch(latest._id, { revertedAt: now });
    await logAudit(ctx, {
      action: "REVERT_WORKSPACE_TEMPLATE",
      entityType: "organization",
      entityId: args.organizationId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { templateId: latest.templateId },
    });
    return true;
  },
});
