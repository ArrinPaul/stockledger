import { ConvexError, v } from "convex/values";
import { orgMutation } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";

/**
 * Admin only. Ends the first-run setup so the dashboard opens. Safe to call twice.
 * New workspaces start PENDING (convex/authInternal.ts); older ones have no status and count as done.
 */
export const completeOnboarding = orgMutation({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const org = await ctx.db.get(args.organizationId);
    if (!org) throw new ConvexError("Organization not found");
    if (org.onboardingStatus === "DONE") return { ok: true as const };
    await ctx.db.patch(args.organizationId, { onboardingStatus: "DONE", updatedAt: Date.now() });
    await logAudit(ctx, {
      organizationId: args.organizationId,
      action: "COMPLETE_ONBOARDING",
      entityType: "organization",
      entityId: args.organizationId,
      performedBy: ctx.user._id,
    });
    return { ok: true as const };
  },
});
