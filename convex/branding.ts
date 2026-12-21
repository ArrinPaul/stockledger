import { ConvexError, v } from "convex/values";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import { isHexColor, LOGO_MAX_BYTES, LOGO_TYPES } from "./lib/branding";

/** Logo address, brand colour and default theme. Every signed-in member needs these to draw the app. */
export const getBranding = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const org = await ctx.db.get(args.organizationId);
    if (!org) return null;
    return {
      brandColor: org.brandColor ?? null,
      defaultTheme: org.defaultTheme ?? null,
      logoUrl: org.logoStorageId ? await ctx.storage.getUrl(org.logoStorageId) : null,
    };
  },
});

/** Admin only. The file is checked (type, size) when it is attached with setBranding. */
export const generateLogoUploadUrl = orgMutation({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx) => ctx.storage.generateUploadUrl(),
});

/** Admin only. null clears a setting; leaving it out keeps it. */
export const setBranding = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    brandColor: v.optional(v.union(v.string(), v.null())),
    defaultTheme: v.optional(v.union(v.literal("light"), v.literal("dark"), v.null())),
    logoStorageId: v.optional(v.union(v.id("_storage"), v.null())),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const org = await ctx.db.get(args.organizationId);
    if (!org) throw new ConvexError("Organization not found");
    const patch: {
      brandColor?: string | undefined;
      defaultTheme?: "light" | "dark" | undefined;
      logoStorageId?: typeof org.logoStorageId;
    } = {};

    if (args.brandColor !== undefined) {
      if (args.brandColor === null) patch.brandColor = undefined;
      else {
        const hex = args.brandColor.trim().toUpperCase();
        if (!isHexColor(hex)) throw new ConvexError("Brand colour must look like #C8442B");
        patch.brandColor = hex;
      }
    }
    if (args.defaultTheme !== undefined) patch.defaultTheme = args.defaultTheme ?? undefined;

    if (args.logoStorageId !== undefined) {
      if (args.logoStorageId === null) {
        if (org.logoStorageId) await ctx.storage.delete(org.logoStorageId);
        patch.logoStorageId = undefined;
      } else if (args.logoStorageId !== org.logoStorageId) {
        const meta = await ctx.db.system.get(args.logoStorageId);
        if (!meta) throw new ConvexError("The uploaded file was not found");
        const okType = (LOGO_TYPES as readonly string[]).includes(meta.contentType ?? "");
        if (!okType || meta.size > LOGO_MAX_BYTES) {
          // Returned, not thrown: a throw would roll back this delete and keep the rejected file.
          await ctx.storage.delete(args.logoStorageId);
          return { ok: false as const, error: okType ? "too_big" : "bad_type" };
        }
        if (org.logoStorageId) await ctx.storage.delete(org.logoStorageId);
        patch.logoStorageId = args.logoStorageId;
      }
    }

    await ctx.db.patch(args.organizationId, { ...patch, updatedAt: Date.now() });
    await logAudit(ctx, {
      action: "UPDATE_BRANDING",
      entityType: "organization",
      entityId: args.organizationId,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: {
        brandColor: args.brandColor,
        defaultTheme: args.defaultTheme,
        logoChanged: args.logoStorageId !== undefined,
      },
    });
    return { ok: true as const };
  },
});
