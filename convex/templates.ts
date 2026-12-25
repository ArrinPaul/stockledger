import { ConvexError, v } from "convex/values";
import { orgMutation, orgQuery, type OrgMutationCtx } from "./lib/orgFunctions";
import type { Id } from "./_generated/dataModel";
import { parseSetup, SETUP_FORMAT, SETUP_LIMITS, SETUP_MAX_BYTES, SETUP_VERSION } from "./lib/setupFile";
import { logAudit } from "./lib/activity";
import { getTemplate, type WorkspaceTemplate } from "./lib/templates";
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

/** Applies a template (built in or imported) to the caller's organization. Adds what is missing, never deletes. */
async function applyTemplateData(
  ctx: OrgMutationCtx,
  organizationId: Id<"organizations">,
  template: WorkspaceTemplate,
  replaceDashboard: boolean,
  setModules: boolean | undefined
) {
    for (const w of template.dashboard) {
      if (!WIDGET_REQUIRED_ROLES[w.type]) throw new ConvexError(`Template uses an unknown widget "${w.type}"`);
    }

    // orgMutation has already checked that organizationId is the caller's own organization.
    const org = await ctx.db.get(organizationId);
    if (!org) throw new ConvexError("Organization not found");
    const now = Date.now();

    // The org-wide dashboard layout, which is the one a template replaces.
    const layout = await ctx.db
      .query("dashboardLayouts")
      .withIndex("by_org_scope", (q) => q.eq("organizationId", organizationId).eq("scope", "org").eq("scopeId", "default"))
      .first();

    const previous = {
      industry: org.industry,
      customDomainConfig: org.customDomainConfig,
      hadDashboard: layout !== null,
      dashboard: layout?.widgets,
      modulesReplaced: setModules === true,
      enabledModules: org.enabledModules,
    };

    await ctx.db.patch(organizationId, {
      industry: template.industry,
      customDomainConfig: { ...(org.customDomainConfig ?? {}), terms: template.terms },
      ...(setModules ? { enabledModules: template.modules } : {}),
      updatedAt: now,
    });

    if (replaceDashboard) {
      if (layout) {
        await ctx.db.patch(layout._id, { widgets: template.dashboard, templateId: template.id, version: layout.version + 1, updatedAt: now });
      } else {
        await ctx.db.insert("dashboardLayouts", {
          organizationId: organizationId,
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
      .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
      .take(1000);
    const haveCategory = new Set(categories.map((c) => c.name.trim().toLowerCase()));
    for (const name of template.categories) {
      if (haveCategory.has(name.toLowerCase())) continue;
      haveCategory.add(name.toLowerCase());
      await ctx.db.insert("itemCategories", { organizationId: organizationId, name, createdAt: now, updatedAt: now });
      added.categories++;
    }

    const units = await ctx.db
      .query("unitDefinitions")
      .withIndex("by_organization", (q) => q.eq("organizationId", organizationId))
      .take(1000);
    const haveUnit = new Set(units.map((u) => u.symbol.toLowerCase()));
    for (const u of template.units) {
      if (haveUnit.has(u.symbol.toLowerCase())) continue;
      haveUnit.add(u.symbol.toLowerCase());
      await ctx.db.insert("unitDefinitions", { organizationId: organizationId, ...u, createdAt: now, updatedAt: now });
      added.units++;
    }

    for (const f of template.customFields) {
      const same = await ctx.db
        .query("customFieldDefinitions")
        .withIndex("by_org_key", (q) => q.eq("organizationId", organizationId).eq("key", f.key))
        .collect();
      if (same.some((d) => (d.entityType ?? "item") === "item")) continue;
      await ctx.db.insert("customFieldDefinitions", {
        organizationId: organizationId,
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
        .withIndex("by_org_type", (q) => q.eq("organizationId", organizationId).eq("ruleType", r.ruleType))
        .first();
      if (exists) continue;
      await ctx.db.insert("alertRules", { organizationId: organizationId, ruleType: r.ruleType, enabled: true, thresholdValue: r.thresholdValue, createdAt: now, updatedAt: now });
      added.rules++;
    }

    const id = await ctx.db.insert("templateApplications", {
      organizationId: organizationId,
      templateId: template.id,
      appliedBy: ctx.user._id,
      appliedAt: now,
      replacedDashboard: replaceDashboard,
      previous,
      applied: {
        industry: template.industry,
        terms: template.terms,
        enabledModules: setModules ? template.modules : undefined,
        dashboardVersion: replaceDashboard ? (layout?.version ?? 0) + 1 : undefined,
      },
      added,
    });
    await logAudit(ctx, {
      action: "APPLY_WORKSPACE_TEMPLATE",
      entityType: "organization",
      entityId: organizationId,
      performedBy: ctx.user._id,
      organizationId: organizationId,
      details: { templateId: template.id, replaceDashboard: replaceDashboard, setModules: setModules === true, added },
    });
    return { applicationId: id, added };
}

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
    return applyTemplateData(ctx, args.organizationId, template, args.replaceDashboard, args.setModules);
  },
});

/** Puts back the industry, terms and dashboard from before the last application, except what was changed since. Added categories, units, fields and rules stay. */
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

    const org = await ctx.db.get(args.organizationId);
    if (!org) throw new ConvexError("Organization not found");
    const now = Date.now();
    const { previous, applied } = latest;
    const untouched = (current: unknown, set: unknown) => !applied || JSON.stringify(current) === JSON.stringify(set);

    const terms: Record<string, string | undefined> = { ...org.customDomainConfig?.terms };
    const oldTerms = (previous.customDomainConfig as { terms?: Record<string, string> } | undefined)?.terms ?? {};
    for (const k of new Set([...Object.keys(terms), ...Object.keys(oldTerms)])) {
      if (untouched(terms[k], applied?.terms?.[k])) terms[k] = oldTerms[k];
    }
    const kept = Object.fromEntries(Object.entries(terms).filter(([, value]) => value !== undefined));
    const config = { ...org.customDomainConfig, terms: Object.keys(kept).length ? kept : undefined };

    await ctx.db.patch(args.organizationId, {
      ...(untouched(org.industry, applied?.industry) ? { industry: previous.industry } : {}),
      customDomainConfig: Object.values(config).some((value) => value !== undefined) ? config : undefined,
      ...(previous.modulesReplaced && untouched(org.enabledModules, applied?.enabledModules) ? { enabledModules: previous.enabledModules } : {}),
      updatedAt: now,
    });

    if (latest.replacedDashboard) {
      const layout = await ctx.db
        .query("dashboardLayouts")
        .withIndex("by_org_scope", (q) => q.eq("organizationId", args.organizationId).eq("scope", "org").eq("scopeId", "default"))
        .first();
      if (layout && untouched(layout.version, applied?.dashboardVersion)) {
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

/** Admin only: this organization's setup as a shareable file. Look and starter content only; never people, keys, hooks or secrets. */
export const exportSetup = orgQuery({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const org = await ctx.db.get(args.organizationId);
    if (!org) throw new ConvexError("Organization not found");
    const layout = await ctx.db
      .query("dashboardLayouts")
      .withIndex("by_org_scope", (q) => q.eq("organizationId", args.organizationId).eq("scope", "org").eq("scopeId", "default"))
      .first();
    const categories = await ctx.db.query("itemCategories").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).take(SETUP_LIMITS.categories + 1);
    const units = await ctx.db.query("unitDefinitions").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).take(SETUP_LIMITS.units + 1);
    const fields = (await ctx.db.query("customFieldDefinitions").withIndex("by_org_entity", (q) => q.eq("organizationId", args.organizationId).eq("entityType", "item")).collect())
      .filter((f) => !f.archived && f.fieldType !== "reference");
    for (const [what, rows] of Object.entries({ categories, units, customFields: fields })) {
      const max = SETUP_LIMITS[what as keyof typeof SETUP_LIMITS];
      if (rows.length > max) throw new ConvexError(`A setup file can hold at most ${max} ${what === "customFields" ? "item fields" : what}, and this workspace has more`);
    }
    const rules = await ctx.db.query("alertRules").withIndex("by_org_type", (q) => q.eq("organizationId", args.organizationId)).take(10);

    // Names and symbols saved before they had a limit are cut to what a file accepts
    const terms = Object.fromEntries(Object.entries(org.customDomainConfig?.terms ?? {}).map(([k, value]) => [k, value?.trim().slice(0, 40)]).filter(([, value]) => value));
    return {
      format: SETUP_FORMAT,
      version: SETUP_VERSION,
      name: `${org.name} setup`.slice(0, 60),
      industry: org.industry ?? "GENERAL",
      ...(Object.keys(terms).length ? { terms } : {}),
      dashboard: (layout?.widgets ?? []).map((w) => ({
        id: w.id, type: w.type, x: w.x, y: w.y, w: w.w, h: w.h,
        ...(typeof w.config?.title === "string" ? { config: { title: w.config.title } } : {}),
      })),
      ...(org.enabledModules ? { modules: org.enabledModules } : {}),
      categories: categories.map((c) => c.name),
      units: units.map((u) => ({ name: u.name.slice(0, 60), symbol: u.symbol.slice(0, 12), baseUnitSymbol: u.baseUnitSymbol.slice(0, 12), conversionFactor: u.conversionFactor })),
      customFields: fields
        .map((f) => ({ name: f.name, key: f.key, fieldType: f.fieldType, ...(f.options?.length ? { options: f.options } : {}) })),
      alertRules: rules.filter((r) => r.enabled).map((r) => ({ ruleType: r.ruleType, thresholdValue: r.thresholdValue })),
    };
  },
});

/** Admin only: apply a setup file. The text is checked strictly (see lib/setupFile.ts) and handled as data only. */
export const importSetup = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    setup: v.string(),
    replaceDashboard: v.boolean(),
    setModules: v.optional(v.boolean()),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    if (args.setup.length > SETUP_MAX_BYTES) throw new ConvexError("The setup file is too large");
    const parsed = parseSetup(args.setup, Object.keys(WIDGET_REQUIRED_ROLES));
    if (!parsed.ok) throw new ConvexError(parsed.error);
    return applyTemplateData(ctx, args.organizationId, parsed.template, args.replaceDashboard, args.setModules);
  },
});
