import { v } from "convex/values";
import { orgMutation } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import { normalizeModules } from "./lib/modules";

/** Admin only: choose which optional modules this organization uses. Data in a switched-off module is kept. */
export const setEnabledModules = orgMutation({
  args: { organizationId: v.id("organizations"), modules: v.array(v.string()) },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const modules = normalizeModules(args.modules);
    await ctx.db.patch(args.organizationId, { enabledModules: modules, updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "UPDATE_MODULES",
      entityType: "organization",
      entityId: args.organizationId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { modules },
    });
    return modules;
  },
});
