import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { logAudit } from "./lib/activity";
import { getCurrentUser as loadCurrentUser, requireUser, toPublicUser } from "./lib/auth";
import { TERMS_VERSION } from "./lib/legal";

// Sign-up, sign-in and sessions live in convex/authApi.ts (custom auth system).

// Current signed-in user (null when signed out)
export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const user = await loadCurrentUser(ctx);
    if (!user) return null;
    return toPublicUser(user); // never send credential fields to the browser
  },
});

/** Records that the signed-in person ticked the box for all policies. `version` is the one their screen showed. */
export const acceptPolicies = mutation({
  args: { version: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (args.version !== TERMS_VERSION) throw new ConvexError("The policies have changed. Reload the page to read the current ones.");
    await ctx.db.patch(user._id, { policiesAcceptedVersion: args.version, policiesAcceptedAt: Date.now() });
    if (user.organizationId) {
      await logAudit(ctx, { action: "ACCEPT_POLICIES", entityType: "user", entityId: user._id, performedBy: user._id, organizationId: user.organizationId, details: { name: user.name, version: args.version } });
    }
  },
});
