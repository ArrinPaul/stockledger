import { ConvexError, v } from "convex/values";
import { orgMutation, orgQuery } from "./lib/orgFunctions";
import { logAudit } from "./lib/activity";
import type { Doc } from "./_generated/dataModel";

export const TITLE_MAX = 120;
export const BODY_MAX = 2000;
const LIST_LIMIT = 100;

/** Can this person see the announcement? ALL goes to every member; MANAGERS to admins and managers only. */
function visibleTo(role: string, a: Pick<Doc<"announcements">, "audience" | "expiresAt">, now: number): boolean {
  if (a.expiresAt !== undefined && a.expiresAt <= now) return false;
  return a.audience === "ALL" || role === "ADMIN" || role === "MANAGER";
}

/** Announcements this person can see, newest first, each with whether they have read it. */
export const listForMe = orgQuery({
  args: { organizationId: v.id("organizations") },
  handler: async (ctx, args) => {
    const now = Date.now();
    const rows = await ctx.db
      .query("announcements")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(LIST_LIMIT);
    const mine = rows.filter((a) => visibleTo(ctx.user.role, a, now));
    const reads = await ctx.db
      .query("announcementReads")
      .withIndex("by_user", (q) => q.eq("userId", ctx.user._id))
      .collect();
    const readIds = new Set(reads.filter((r) => r.organizationId === args.organizationId).map((r) => r.announcementId));
    return mine.map((a) => ({
      _id: a._id,
      title: a.title,
      body: a.body,
      severity: a.severity,
      audience: a.audience,
      createdAt: a.createdAt,
      expiresAt: a.expiresAt ?? null,
      read: readIds.has(a._id),
    }));
  },
});

/** Admin only: everything that was posted, including what has expired, for the management list. */
export const listAll = orgQuery({
  args: { organizationId: v.id("organizations") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("announcements")
      .withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId))
      .order("desc")
      .take(LIST_LIMIT);
    const now = Date.now();
    return rows.map((a) => ({ ...a, expired: a.expiresAt !== undefined && a.expiresAt <= now }));
  },
});

export const create = orgMutation({
  args: {
    organizationId: v.id("organizations"),
    title: v.string(),
    body: v.string(),
    severity: v.union(v.literal("info"), v.literal("important")),
    audience: v.union(v.literal("ALL"), v.literal("MANAGERS")),
    /** Days until it disappears for everyone. Leave out to keep it until deleted. */
    expiresInDays: v.optional(v.number()),
  },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const title = args.title.trim();
    const body = args.body.trim();
    if (!title) throw new ConvexError("An announcement needs a title");
    if (title.length > TITLE_MAX) throw new ConvexError(`The title must be at most ${TITLE_MAX} characters`);
    if (body.length > BODY_MAX) throw new ConvexError(`The message must be at most ${BODY_MAX} characters`);
    if (args.expiresInDays !== undefined && (!Number.isFinite(args.expiresInDays) || args.expiresInDays < 1 || args.expiresInDays > 365)) {
      throw new ConvexError("Days until it expires must be between 1 and 365");
    }
    const now = Date.now();
    const id = await ctx.db.insert("announcements", {
      organizationId: args.organizationId,
      title,
      body,
      severity: args.severity,
      audience: args.audience,
      createdBy: ctx.user._id,
      createdAt: now,
      expiresAt: args.expiresInDays === undefined ? undefined : now + args.expiresInDays * 86_400_000,
    });
    await logAudit(ctx, {
      action: "CREATE_ANNOUNCEMENT",
      entityType: "announcement",
      entityId: id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { title, severity: args.severity, audience: args.audience },
    });
    return id;
  },
});

export const remove = orgMutation({
  args: { organizationId: v.id("organizations"), id: v.id("announcements") },
  roles: ["ADMIN"],
  handler: async (ctx, args) => {
    const a = await ctx.db.get(args.id);
    if (!a || a.organizationId !== args.organizationId) throw new ConvexError("Announcement not found");
    const reads = await ctx.db.query("announcementReads").withIndex("by_announcement", (q) => q.eq("announcementId", args.id)).collect();
    for (const r of reads) await ctx.db.delete(r._id);
    await ctx.db.delete(args.id);
    await logAudit(ctx, {
      action: "DELETE_ANNOUNCEMENT",
      entityType: "announcement",
      entityId: args.id,
      performedBy: ctx.user._id,
      organizationId: args.organizationId,
      details: { title: a.title },
    });
  },
});

/** Marks announcements as read for the signed-in person only. No id means all that they can see. */
export const markRead = orgMutation({
  args: { organizationId: v.id("organizations"), id: v.optional(v.id("announcements")) },
  handler: async (ctx, args) => {
    const now = Date.now();
    const rows = args.id
      ? [await ctx.db.get(args.id)]
      : await ctx.db.query("announcements").withIndex("by_organization", (q) => q.eq("organizationId", args.organizationId)).take(LIST_LIMIT);
    const mineRows = rows.filter((a): a is Doc<"announcements"> => !!a && a.organizationId === args.organizationId && visibleTo(ctx.user.role, a, now));
    const reads = await ctx.db.query("announcementReads").withIndex("by_user", (q) => q.eq("userId", ctx.user._id)).collect();
    const done = new Set(reads.map((r) => r.announcementId));
    let marked = 0;
    for (const a of mineRows) {
      if (done.has(a._id)) continue;
      await ctx.db.insert("announcementReads", { organizationId: args.organizationId, announcementId: a._id, userId: ctx.user._id, readAt: now });
      marked++;
    }
    return marked;
  },
});
