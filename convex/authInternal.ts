// Internal database operations for the custom auth system. Only convex/authApi.ts
// calls these (never the client), so none of them trust their arguments for authorization.

import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { consumeKeyedRateLimit } from "./lib/rateLimit";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
export const VERIFY_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

const tokenType = v.union(v.literal("VERIFY_EMAIL"), v.literal("RESET_PASSWORD"), v.literal("CHANGE_EMAIL"));

// Every new account gets its own organization and is its ADMIN.
export async function createPersonalOrganization(ctx: MutationCtx, displayName: string) {
  const first = displayName.split(/[\s@]/)[0] || "My";
  const now = Date.now();
  return await ctx.db.insert("organizations", {
    name: `${first}'s Workspace`,
    onboardingStatus: "PENDING",
    createdAt: now,
    updatedAt: now,
  });
}

/** Ends every unused emailed link (verify, reset, change email), so one asked for earlier cannot undo what just changed. */
async function voidUserTokens(ctx: MutationCtx, userId: Id<"users">) {
  const now = Date.now();
  const tokens = await ctx.db.query("authTokens").withIndex("by_user_type", (q) => q.eq("userId", userId)).collect();
  for (const t of tokens) if (!t.usedAt) await ctx.db.patch(t._id, { usedAt: now });
}

export async function revokeUserSessions(ctx: MutationCtx, userId: Id<"users">) {
  const now = Date.now();
  const sessions = await ctx.db
    .query("authSessions")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const s of sessions) {
    if (!s.revokedAt) await ctx.db.patch(s._id, { revokedAt: now });
  }
}

export const findUserByEmail = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", args.email))
      .first();
  },
});

export const getUserById = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => await ctx.db.get(args.userId),
});

/** Fixed-window rate limit keyed by an arbitrary string (e.g. "signin:<email>"). Returns false when exceeded. */
export const consumeRateLimit = internalMutation({
  args: { key: v.string(), maxAttempts: v.number(), windowMs: v.number() },
  handler: async (ctx, args) => {
    const wait = await consumeKeyedRateLimit(ctx, `auth:${args.key}`, { maxAttempts: args.maxAttempts, windowMs: args.windowMs });
    return wait === null;
  },
});

/** Creates the user and their personal organization. Returns null if the email is already registered. */
export const createAccount = internalMutation({
  args: {
    email: v.string(),
    name: v.string(),
    passwordHash: v.string(),
    verified: v.boolean(),
    termsVersion: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", args.email))
      .first();
    if (existing) return null;
    const now = Date.now();
    const organizationId = await createPersonalOrganization(ctx, args.name || args.email);
    const userId = await ctx.db.insert("users", {
      email: args.email,
      name: args.name,
      passwordHash: args.passwordHash,
      emailVerifiedAt: args.verified ? now : undefined,
      termsAcceptedVersion: args.termsVersion,
      termsAcceptedAt: args.termsVersion ? now : undefined,
      role: "ADMIN",
      organizationId,
      createdAt: now,
      updatedAt: now,
    });
    return userId;
  },
});

/** Stores a one-time token, invalidating any earlier unused token of the same type. */
export const storeToken = internalMutation({
  args: {
    userId: v.id("users"),
    type: tokenType,
    tokenHash: v.string(),
    ttlMs: v.number(),
    newEmail: v.optional(v.string()),
    passwordHash: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const old = await ctx.db
      .query("authTokens")
      .withIndex("by_user_type", (q) => q.eq("userId", args.userId).eq("type", args.type))
      .collect();
    // A resent verify link keeps the password the link it replaces was carrying.
    let inherited = args.passwordHash;
    for (const t of [...old].sort((a, b) => b.createdAt - a.createdAt)) {
      if (t.usedAt) continue;
      inherited ??= t.passwordHash;
      await ctx.db.patch(t._id, { usedAt: now });
    }
    await ctx.db.insert("authTokens", {
      userId: args.userId,
      type: args.type,
      tokenHash: args.tokenHash,
      newEmail: args.newEmail,
      passwordHash: args.type === "VERIFY_EMAIL" ? inherited : undefined,
      createdAt: now,
      expiresAt: now + args.ttlMs,
    });
  },
});

/** Marks a token used and returns its user id, or null if it is unknown, expired, used or the wrong type. */
export const consumeToken = internalMutation({
  args: { tokenHash: v.string(), type: tokenType },
  handler: async (ctx, args) => {
    const token = await ctx.db
      .query("authTokens")
      .withIndex("by_token_hash", (q) => q.eq("tokenHash", args.tokenHash))
      .first();
    const now = Date.now();
    if (!token || token.type !== args.type || token.usedAt || token.expiresAt < now) return null;
    await ctx.db.patch(token._id, { usedAt: now });
    return token.userId;
  },
});

/** Like consumeToken for VERIFY_EMAIL, but also returns the password hash the link carries, if any. */
export const consumeVerifyToken = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const token = await ctx.db
      .query("authTokens")
      .withIndex("by_token_hash", (q) => q.eq("tokenHash", args.tokenHash))
      .first();
    const now = Date.now();
    if (!token || token.type !== "VERIFY_EMAIL" || token.usedAt || token.expiresAt < now) return null;
    await ctx.db.patch(token._id, { usedAt: now });
    return { userId: token.userId, passwordHash: token.passwordHash ?? null };
  },
});

export const markEmailVerified = internalMutation({
  args: { userId: v.id("users"), passwordHash: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) return;
    await ctx.db.patch(args.userId, {
      emailVerifiedAt: user.emailVerifiedAt ?? Date.now(),
      updatedAt: Date.now(),
      // A password carried by the link replaces whatever was set before the mailbox owner proved ownership.
      ...(args.passwordHash ? { passwordHash: args.passwordHash, failedLoginCount: 0, lockedUntil: undefined } : {}),
    });
    if (args.passwordHash) await revokeUserSessions(ctx, args.userId);
  },
});

/** Sets a new password, clears lockout, verifies the email (reset proves ownership) and revokes every session. */
export const setPassword = internalMutation({
  args: { userId: v.id("users"), passwordHash: v.string(), markVerified: v.boolean() },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) return;
    const now = Date.now();
    await ctx.db.patch(args.userId, {
      passwordHash: args.passwordHash,
      failedLoginCount: 0,
      lockedUntil: undefined,
      emailVerifiedAt: args.markVerified ? (user.emailVerifiedAt ?? now) : user.emailVerifiedAt,
      updatedAt: now,
    });
    await revokeUserSessions(ctx, args.userId);
    await voidUserTokens(ctx, args.userId);
  },
});

export const recordLoginFailure = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) return;
    const count = (user.failedLoginCount ?? 0) + 1;
    const locked = count >= MAX_FAILED_LOGINS;
    await ctx.db.patch(args.userId, {
      failedLoginCount: locked ? 0 : count,
      lockedUntil: locked ? Date.now() + LOCKOUT_MS : user.lockedUntil,
    });
  },
});

export const recordLoginSuccess = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.userId, { failedLoginCount: 0, lockedUntil: undefined });
  },
});

export const createSession = internalMutation({
  args: { userId: v.id("users"), refreshTokenHash: v.string(), userAgent: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("authSessions", {
      userId: args.userId,
      refreshTokenHash: args.refreshTokenHash,
      userAgent: args.userAgent?.slice(0, 200),
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
  },
});

/**
 * Rotates a refresh token. A token is single-use: presenting an already-rotated
 * (revoked) token means it was copied, so every session of that user is revoked.
 */
export const rotateSession = internalMutation({
  args: { oldHash: v.string(), newHash: v.string(), userAgent: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("authSessions")
      .withIndex("by_token_hash", (q) => q.eq("refreshTokenHash", args.oldHash))
      .first();
    if (!session) return null;
    const now = Date.now();
    if (session.revokedAt) {
      await revokeUserSessions(ctx, session.userId);
      return null;
    }
    if (session.expiresAt < now) return null;
    const user = await ctx.db.get(session.userId);
    if (!user || !user.emailVerifiedAt) return null;
    await ctx.db.patch(session._id, { revokedAt: now });
    await ctx.db.insert("authSessions", {
      userId: session.userId,
      refreshTokenHash: args.newHash,
      userAgent: args.userAgent?.slice(0, 200) ?? session.userAgent,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    });
    return session.userId;
  },
});

export const revokeSession = internalMutation({
  args: { refreshTokenHash: v.string() },
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("authSessions")
      .withIndex("by_token_hash", (q) => q.eq("refreshTokenHash", args.refreshTokenHash))
      .first();
    if (session && !session.revokedAt) await ctx.db.patch(session._id, { revokedAt: Date.now() });
  },
});

export const revokeAllSessions = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await revokeUserSessions(ctx, args.userId);
  },
});

/** Active (not revoked, not expired) sessions of a user, newest first. */
export const listActiveSessions = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const now = Date.now();
    const sessions = await ctx.db
      .query("authSessions")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    return sessions
      .filter((s) => !s.revokedAt && s.expiresAt > now)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((s) => ({ id: s._id, refreshTokenHash: s.refreshTokenHash, userAgent: s.userAgent, lastActiveAt: s.createdAt }));
  },
});

/**
 * Ends one session, but only if it belongs to the given user. The row is deleted rather than
 * marked revoked: a revoked-but-known token is treated as a replayed (stolen) token and would
 * sign the user out everywhere when that device next tries to refresh.
 */
export const revokeSessionForUser = internalMutation({
  args: { userId: v.id("users"), sessionId: v.id("authSessions") },
  handler: async (ctx, args) => {
    const session = await ctx.db.get(args.sessionId);
    if (!session || session.userId !== args.userId) return false;
    await ctx.db.delete(session._id);
    return true;
  },
});

/**
 * Moves the account to the new address stored on a CHANGE_EMAIL token. Returns false if the
 * token is bad or the address was taken in the meantime. Revokes every session: the user signs
 * in again with the new address.
 */
export const applyEmailChange = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const token = await ctx.db
      .query("authTokens")
      .withIndex("by_token_hash", (q) => q.eq("tokenHash", args.tokenHash))
      .first();
    const now = Date.now();
    if (!token || token.type !== "CHANGE_EMAIL" || token.usedAt || token.expiresAt < now || !token.newEmail) return false;
    await ctx.db.patch(token._id, { usedAt: now });
    const newEmail = token.newEmail;
    const taken = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", newEmail))
      .first();
    if (taken && taken._id !== token.userId) return false;
    await ctx.db.patch(token.userId, { email: newEmail, emailVerifiedAt: now, updatedAt: now });
    await revokeUserSessions(ctx, token.userId);
    await voidUserTokens(ctx, token.userId);
    return true;
  },
});

/** Housekeeping: delete expired sessions and used/expired tokens. Run by cron. */
export const cleanupAuthRecords = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    const now = Date.now();
    // Only expired rows are read (by expiry index), so old rows at the front can no longer hide them.
    const sessions = await ctx.db.query("authSessions").withIndex("by_expires", (q) => q.lt("expiresAt", now)).take(500);
    for (const s of sessions) await ctx.db.delete(s._id);
    const tokens = await ctx.db.query("authTokens").withIndex("by_expires", (q) => q.lt("expiresAt", now)).take(500);
    for (const t of tokens) await ctx.db.delete(t._id);
    // A full batch means there may be more: run again right away instead of waiting six hours.
    if (sessions.length === 500 || tokens.length === 500) {
      await ctx.scheduler.runAfter(0, internal.authInternal.cleanupAuthRecords, {});
    }
  },
});
