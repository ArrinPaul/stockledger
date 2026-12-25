/// <reference types="node" />
// Public sign-up / sign-in API of the custom auth system (replaces Clerk).
//
//  - Passwords: PBKDF2-SHA256 (convex/lib/password.ts), never stored or logged in clear.
//  - Access token: short-lived RS256 JWT (convex/lib/jwt.ts), verified by Convex via auth.config.ts.
//  - Refresh token: random, single-use, rotated on every refresh, stored only as a SHA-256 hash.
//  - Verification / reset tokens: random, single-use, expiring, stored only as a SHA-256 hash.
//  - Responses for unknown emails are generic so the API does not reveal who has an account.

import { TERMS_VERSION } from "./lib/legal";
import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  hashPassword,
  isValidEmail,
  normalizeEmail,
  passwordPolicyError,
  randomToken,
  sha256Hex,
  verifyAgainstDummy,
  verifyPassword,
} from "./lib/password";
import { ACCESS_TOKEN_TTL_SECONDS, signAccessToken } from "./lib/jwt";
import { LOCKOUT_MS, MAX_FAILED_LOGINS, RESET_TOKEN_TTL_MS, VERIFY_TOKEN_TTL_MS } from "./authInternal";

const HOUR = 60 * 60 * 1000;
const INVALID_LOGIN = "Invalid email or password.";
const LOCKED_LOGIN = "Too many failed sign-ins. Try again in a few minutes or reset your password.";

function siteUrl(): string {
  return (process.env.SITE_URL || "http://localhost:5173").replace(/\/$/, "");
}

function verificationRequired(): boolean {
  return process.env.AUTH_REQUIRE_EMAIL_VERIFICATION !== "false";
}

async function limit(ctx: ActionCtx, key: string, maxAttempts: number, windowMs: number) {
  const ok = await ctx.runMutation(internal.authInternal.consumeRateLimit, { key, maxAttempts, windowMs });
  if (!ok) throw new ConvexError("Too many attempts. Please wait up to an hour and try again.");
}

interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

async function issueTokens(ctx: ActionCtx, userId: Id<"users">, userAgent?: string): Promise<TokenPair> {
  const refreshToken = randomToken();
  await ctx.runMutation(internal.authInternal.createSession, {
    userId,
    refreshTokenHash: await sha256Hex(refreshToken),
    userAgent,
  });
  return {
    accessToken: await signAccessToken(userId),
    refreshToken,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  };
}

async function sendLink(
  ctx: ActionCtx,
  userId: Id<"users">,
  email: string,
  type: "VERIFY_EMAIL" | "RESET_PASSWORD",
  kind: "verify" | "reset" | "finish" = type === "VERIFY_EMAIL" ? "verify" : "reset"
) {
  const token = randomToken();
  await ctx.runMutation(internal.authInternal.storeToken, {
    userId,
    type,
    tokenHash: await sha256Hex(token),
    ttlMs: type === "VERIFY_EMAIL" ? VERIFY_TOKEN_TTL_MS : RESET_TOKEN_TTL_MS,
  });
  const path = type === "VERIFY_EMAIL" ? "verify-email" : "reset-password";
  await ctx.runAction(internal.authEmail.sendAuthEmail, {
    to: email,
    kind,
    link: `${siteUrl()}/${path}?token=${encodeURIComponent(token)}`,
  });
}

export const signUp = action({
  args: { email: v.string(), password: v.string(), name: v.string(), acceptedTerms: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (args.acceptedTerms !== TERMS_VERSION) {
      throw new ConvexError("Agree to the Terms of Service and Privacy Policy to create an account.");
    }
    const email = normalizeEmail(args.email);
    const name = [...args.name.trim()].slice(0, 100).join("");
    if (!isValidEmail(email)) throw new ConvexError("Enter a valid email address.");
    if (!name) throw new ConvexError("Enter your name.");
    const policy = passwordPolicyError(args.password);
    if (policy) throw new ConvexError(policy);
    await limit(ctx, `signup:${email}`, 5, HOUR);
    // Each sign-up creates a workspace and sends an email. This caps what a script with made-up addresses can cost.
    await limit(ctx, "signup:all", 300, HOUR);

    const verified = !verificationRequired();
    const passwordHash = await hashPassword(args.password);
    const userId = await ctx.runMutation(internal.authInternal.createAccount, {
      email,
      name,
      passwordHash,
      verified,
      termsVersion: TERMS_VERSION,
    });

    if (!userId) {
      // Already registered. Do not reveal it. If the account was never verified, two people may have typed
      // this address and we cannot tell which one owns the mailbox. So no password typed so far counts: the
      // earlier links stop working and whoever opens the mailbox chooses one.
      const existing = await ctx.runQuery(internal.authInternal.findUserByEmail, { email });
      if (existing && !existing.emailVerifiedAt) {
        await ctx.runMutation(internal.authInternal.forgetUnprovenPassword, { userId: existing._id });
        await sendLink(ctx, existing._id, email, "RESET_PASSWORD", "finish");
      }
      return { status: "verification_sent" as const };
    }
    if (verified) return { status: "ready" as const };
    await sendLink(ctx, userId, email, "VERIFY_EMAIL");
    return { status: "verification_sent" as const };
  },
});

export const verifyEmail = action({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    // No rate limit here. These tokens are 32 random bytes and cannot be guessed, and a limit shared
    // by every caller would let anyone lock all users out of this step by sending junk tokens.
    const userId = await ctx.runMutation(internal.authInternal.consumeToken, {
      tokenHash: await sha256Hex(args.token),
      type: "VERIFY_EMAIL",
    });
    if (!userId) throw new ConvexError("This verification link is invalid or has expired.");
    await ctx.runMutation(internal.authInternal.markEmailVerified, { userId });
    return { ok: true as const };
  },
});

export const resendVerification = action({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const email = normalizeEmail(args.email);
    await limit(ctx, `resend:${email}`, 5, HOUR);
    const user = await ctx.runQuery(internal.authInternal.findUserByEmail, { email });
    if (user && !user.emailVerifiedAt) {
      if (user.passwordHash) await sendLink(ctx, user._id, email, "VERIFY_EMAIL");
      else await sendLink(ctx, user._id, email, "RESET_PASSWORD", "finish");
    }
    return { ok: true as const };
  },
});

export const signIn = action({
  args: { email: v.string(), password: v.string(), userAgent: v.optional(v.string()) },
  handler: async (ctx, args): Promise<TokenPair> => {
    const email = normalizeEmail(args.email);
    await limit(ctx, `signin:${email}`, 20, 15 * 60 * 1000);

    const user = await ctx.runQuery(internal.authInternal.findUserByEmail, { email });
    if (!user || !user.passwordHash) {
      // Unknown email, or an account migrated from Clerk that has not set a password yet. Failures are
      // counted and "locked" after the same number of tries as a real account, so the replies cannot be
      // used to find out which addresses are registered.
      const stillAllowed = await ctx.runMutation(internal.authInternal.consumeRateLimit, {
        key: `signin-fail:${email}`,
        maxAttempts: MAX_FAILED_LOGINS,
        windowMs: LOCKOUT_MS,
      });
      await verifyAgainstDummy(args.password);
      throw new ConvexError(stillAllowed ? INVALID_LOGIN : LOCKED_LOGIN);
    }
    if (user.lockedUntil && user.lockedUntil > Date.now()) {
      await verifyAgainstDummy(args.password);
      throw new ConvexError(LOCKED_LOGIN);
    }
    if (!(await verifyPassword(args.password, user.passwordHash))) {
      await ctx.runMutation(internal.authInternal.recordLoginFailure, { userId: user._id });
      throw new ConvexError(INVALID_LOGIN);
    }
    if (!user.emailVerifiedAt) {
      throw new ConvexError("EMAIL_NOT_VERIFIED: Verify your email address before signing in.");
    }
    await ctx.runMutation(internal.authInternal.recordLoginSuccess, { userId: user._id });
    return await issueTokens(ctx, user._id, args.userAgent);
  },
});

export const refresh = action({
  args: { refreshToken: v.string(), userAgent: v.optional(v.string()) },
  handler: async (ctx, args): Promise<TokenPair> => {
    const newToken = randomToken();
    const userId = await ctx.runMutation(internal.authInternal.rotateSession, {
      oldHash: await sha256Hex(args.refreshToken),
      newHash: await sha256Hex(newToken),
      userAgent: args.userAgent,
    });
    if (!userId) throw new ConvexError("SESSION_EXPIRED: Please sign in again.");
    return {
      accessToken: await signAccessToken(userId),
      refreshToken: newToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  },
});

export const signOut = action({
  args: { refreshToken: v.string() },
  handler: async (ctx, args) => {
    await ctx.runMutation(internal.authInternal.revokeSession, {
      refreshTokenHash: await sha256Hex(args.refreshToken),
    });
    return { ok: true as const };
  },
});

export const requestPasswordReset = action({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const email = normalizeEmail(args.email);
    await limit(ctx, `reset:${email}`, 5, HOUR);
    const user = await ctx.runQuery(internal.authInternal.findUserByEmail, { email });
    if (user) await sendLink(ctx, user._id, email, "RESET_PASSWORD");
    return { ok: true as const };
  },
});

export const resetPassword = action({
  args: { token: v.string(), newPassword: v.string() },
  handler: async (ctx, args) => {
    const policy = passwordPolicyError(args.newPassword);
    if (policy) throw new ConvexError(policy);
    const userId = await ctx.runMutation(internal.authInternal.consumeToken, {
      tokenHash: await sha256Hex(args.token),
      type: "RESET_PASSWORD",
    });
    if (!userId) throw new ConvexError("This reset link is invalid or has expired.");
    await ctx.runMutation(internal.authInternal.setPassword, {
      userId,
      passwordHash: await hashPassword(args.newPassword),
      markVerified: true, // opening the emailed link proves the address
    });
    return { ok: true as const };
  },
});

async function requireUserId(ctx: ActionCtx): Promise<Id<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("Not authenticated. Please sign in again.");
  return identity.subject as Id<"users">;
}

/** Active sessions of the signed-in user. `current` marks the one that owns the given refresh token. */
export interface SessionInfo {
  id: Id<"authSessions">;
  userAgent: string | null;
  lastActiveAt: number;
  current: boolean;
}

export const listSessions = action({
  args: { refreshToken: v.optional(v.string()) },
  handler: async (ctx, args): Promise<SessionInfo[]> => {
    const userId = await requireUserId(ctx);
    const currentHash = args.refreshToken ? await sha256Hex(args.refreshToken) : null;
    const sessions = await ctx.runQuery(internal.authInternal.listActiveSessions, { userId });
    return sessions.map((s) => ({
      id: s.id,
      userAgent: s.userAgent ?? null,
      lastActiveAt: s.lastActiveAt,
      current: s.refreshTokenHash === currentHash,
    }));
  },
});

export const revokeSessionById = action({
  args: { sessionId: v.id("authSessions") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const ok = await ctx.runMutation(internal.authInternal.revokeSessionForUser, { userId, sessionId: args.sessionId });
    if (!ok) throw new ConvexError("Session not found.");
    return { ok: true as const };
  },
});

export const signOutEverywhere = action({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    await ctx.runMutation(internal.authInternal.revokeAllSessions, { userId });
    return { ok: true as const };
  },
});

/** Sends a confirmation link to the NEW address. Nothing changes until it is opened. */
export const requestEmailChange = action({
  args: { newEmail: v.string(), password: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const newEmail = normalizeEmail(args.newEmail);
    if (!isValidEmail(newEmail)) throw new ConvexError("Enter a valid email address.");
    await limit(ctx, `email-change:${userId}`, 5, HOUR);
    const user = await ctx.runQuery(internal.authInternal.getUserById, { userId });
    if (!user || !user.passwordHash || !(await verifyPassword(args.password, user.passwordHash))) {
      throw new ConvexError("Current password is incorrect.");
    }
    if (newEmail === user.email) throw new ConvexError("That is already your email address.");
    // Same response whether or not the address is taken, so this cannot be used to probe accounts.
    const existing = await ctx.runQuery(internal.authInternal.findUserByEmail, { email: newEmail });
    if (!existing) {
      const token = randomToken();
      await ctx.runMutation(internal.authInternal.storeToken, {
        userId,
        type: "CHANGE_EMAIL",
        tokenHash: await sha256Hex(token),
        ttlMs: VERIFY_TOKEN_TTL_MS,
        newEmail,
      });
      await ctx.runAction(internal.authEmail.sendAuthEmail, {
        to: newEmail,
        kind: "changeEmail",
        link: `${siteUrl()}/confirm-email-change?token=${encodeURIComponent(token)}`,
      });
    }
    return { ok: true as const };
  },
});

export const confirmEmailChange = action({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const ok = await ctx.runMutation(internal.authInternal.applyEmailChange, { tokenHash: await sha256Hex(args.token) });
    if (!ok) throw new ConvexError("This confirmation link is invalid or has expired.");
    return { ok: true as const };
  },
});

export const changePassword = action({
  args: { currentPassword: v.string(), newPassword: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Not authenticated. Please sign in again.");
    const policy = passwordPolicyError(args.newPassword);
    if (policy) throw new ConvexError(policy);
    const userId = identity.subject as Id<"users">;
    await limit(ctx, `change:${userId}`, 10, HOUR);
    const user = await ctx.runQuery(internal.authInternal.getUserById, { userId });
    if (!user || !user.passwordHash || !(await verifyPassword(args.currentPassword, user.passwordHash))) {
      throw new ConvexError("Current password is incorrect.");
    }
    if (args.newPassword === args.currentPassword) throw new ConvexError("Choose a password that is different from the current one.");
    await ctx.runMutation(internal.authInternal.setPassword, {
      userId,
      passwordHash: await hashPassword(args.newPassword),
      markVerified: false,
    });
    return { ok: true as const };
  },
});
