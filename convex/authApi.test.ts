import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { jwtVerify, createLocalJWKSet } from "jose";
import { api } from "./_generated/api";
import { publicJwks } from "./lib/jwt";
import { TERMS_VERSION } from "./lib/legal";
import { passwordPolicyError, hashPassword, verifyPassword } from "./lib/password";
import { expectConvexError, newTest, type TestConvex } from "./test.setup";

const PASSWORD = "Tractor-4-field";

beforeAll(() => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.JWT_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  process.env.CONVEX_SITE_URL = "https://test-deployment.convex.site";
  process.env.SITE_URL = "https://app.test";
  process.env.AUTH_LOG_LINKS = "true";
  process.env.AUTH_PBKDF2_ITERATIONS = "1000"; // honoured only under vitest
});

let links: string[] = [];
beforeEach(() => {
  links = [];
  delete process.env.AUTH_REQUIRE_EMAIL_VERIFICATION;
  vi.spyOn(console, "log").mockImplementation((msg: unknown) => {
    const m = String(msg).match(/link for .*?: (https?:\/\/\S+)/);
    if (m) links.push(m[1]);
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

function tokenFromLink(link: string) {
  return new URL(link).searchParams.get("token")!;
}

async function signUpAndVerify(t: TestConvex, email = "nina@farm.test") {
  await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email, password: PASSWORD, name: "Nina Field" });
  await t.action(api.authApi.verifyEmail, { token: tokenFromLink(links[links.length - 1]) });
}

describe("password helpers", () => {
  it("hashes with a random salt and verifies", async () => {
    const h1 = await hashPassword(PASSWORD);
    const h2 = await hashPassword(PASSWORD);
    expect(h1).not.toEqual(h2);
    expect(h1).not.toContain(PASSWORD);
    expect(await verifyPassword(PASSWORD, h1)).toBe(true);
    expect(await verifyPassword("wrong-password-1", h1)).toBe(false);
    expect(await verifyPassword(PASSWORD, "not-a-hash")).toBe(false);
  });

  it("enforces the password policy", () => {
    expect(passwordPolicyError("short1")).toMatch(/at least/);
    expect(passwordPolicyError("onlyletterspassword")).toMatch(/letter and one number/);
    expect(passwordPolicyError("1234567890123")).toMatch(/letter and one number/);
    expect(passwordPolicyError(PASSWORD)).toBeNull();
  });
});

describe("sign-up and email verification", () => {
  it("creates an unverified account with its own organization and sends a link", async () => {
    const t = newTest();
    const res = await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: " Nina@Farm.test ", password: PASSWORD, name: "Nina Field" });
    expect(res.status).toBe("verification_sent");
    const users = await t.run(async (ctx) => ctx.db.query("users").collect());
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ email: "nina@farm.test", role: "ADMIN", termsAcceptedVersion: TERMS_VERSION });
    expect(users[0].termsAcceptedAt).toBeTypeOf("number");
    expect(users[0].emailVerifiedAt).toBeUndefined();
    expect(users[0].passwordHash).not.toContain(PASSWORD);
    expect(users[0].organizationId).toBeDefined();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatch(/^https:\/\/app\.test\/verify-email\?token=/);
  });

  it("refuses a sign-up that did not agree to the current terms", async () => {
    const t = newTest();
    const base = { email: "nina@farm.test", password: PASSWORD, name: "Nina" };
    await expectConvexError(t.action(api.authApi.signUp, base), /Terms of Service/);
    await expectConvexError(t.action(api.authApi.signUp, { ...base, acceptedTerms: "2000-01-01" }), /Terms of Service/);
    expect(await t.run(async (ctx) => ctx.db.query("users").collect())).toHaveLength(0);
  });

  it("stores only a hash of the verification token", async () => {
    const t = newTest();
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: PASSWORD, name: "Nina" });
    const token = tokenFromLink(links[0]);
    const rows = await t.run(async (ctx) => ctx.db.query("authTokens").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toContain(token);
  });

  it("rejects weak passwords, bad emails and empty names", async () => {
    const t = newTest();
    await expectConvexError(t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "a@x.test", password: "short", name: "A" }), /at least/);
    await expectConvexError(t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nope", password: PASSWORD, name: "A" }), /valid email/);
    await expectConvexError(t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "a@x.test", password: PASSWORD, name: "  " }), /name/);
    expect(await t.run(async (ctx) => ctx.db.query("users").collect())).toHaveLength(0);
  });

  it("does not reveal that an email is already registered and creates no second account", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const res = await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: "Other-pass-99", name: "Mallory" });
    expect(res.status).toBe("verification_sent");
    const users = await t.run(async (ctx) => ctx.db.query("users").collect());
    expect(users).toHaveLength(1);
    expect(users[0].name).toBe("Nina Field");
  });

  it("finding 2: the attacker's password does not survive when the real owner signs up and verifies", async () => {
    const t = newTest();
    const ATTACKER = "Attacker-pass-77";
    // 1. The attacker registers the victim's address with a password they know.
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: ATTACKER, name: "Nina" });
    // 2. The real owner signs up with their own password and opens the link sent to their mailbox.
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: PASSWORD, name: "Nina" });
    await t.action(api.authApi.verifyEmail, { token: tokenFromLink(links[links.length - 1]) });
    // 3. Only the owner's password works.
    await expectConvexError(t.action(api.authApi.signIn, { email: "nina@farm.test", password: ATTACKER }), /Incorrect|Invalid|email or password/i);
    const ok = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    expect(ok.accessToken).toBeTruthy();
  });

  it("finding 2: the first link (from the attacker's sign-up) stops working once the owner signs up", async () => {
    const t = newTest();
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: "Attacker-pass-77", name: "Nina" });
    const first = tokenFromLink(links[0]);
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: PASSWORD, name: "Nina" });
    await expectConvexError(t.action(api.authApi.verifyEmail, { token: first }), /invalid or has expired/);
  });

  it("finding 2: a resent link still carries the owner's password", async () => {
    const t = newTest();
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: "Attacker-pass-77", name: "Nina" });
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: PASSWORD, name: "Nina" });
    await t.action(api.authApi.resendVerification, { email: "nina@farm.test" });
    await t.action(api.authApi.verifyEmail, { token: tokenFromLink(links[links.length - 1]) });
    await expectConvexError(t.action(api.authApi.signIn, { email: "nina@farm.test", password: "Attacker-pass-77" }), /./);
    expect((await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD })).accessToken).toBeTruthy();
  });

  it("finding 2: signing up again over a VERIFIED account changes nothing", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: "Attacker-pass-77", name: "X" });
    expect(links).toHaveLength(1); // no new link for a verified account
    await expectConvexError(t.action(api.authApi.signIn, { email: "nina@farm.test", password: "Attacker-pass-77" }), /./);
    expect((await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD })).accessToken).toBeTruthy();
  });

  it("verification links work once and then fail", async () => {
    const t = newTest();
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: PASSWORD, name: "Nina" });
    const token = tokenFromLink(links[0]);
    await t.action(api.authApi.verifyEmail, { token });
    await expectConvexError(t.action(api.authApi.verifyEmail, { token }), /invalid or has expired/);
    await expectConvexError(t.action(api.authApi.verifyEmail, { token: "garbage" }), /invalid or has expired/);
  });

  it("rejects an expired verification link", async () => {
    const t = newTest();
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: PASSWORD, name: "Nina" });
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("authTokens").collect()) await ctx.db.patch(row._id, { expiresAt: Date.now() - 1 });
    });
    await expectConvexError(t.action(api.authApi.verifyEmail, { token: tokenFromLink(links[0]) }), /invalid or has expired/);
  });

  it("auto-verifies when verification is switched off", async () => {
    process.env.AUTH_REQUIRE_EMAIL_VERIFICATION = "false";
    const t = newTest();
    const res = await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: PASSWORD, name: "Nina" });
    expect(res.status).toBe("ready");
    expect(links).toHaveLength(0);
    const tokens = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    expect(tokens.accessToken).toBeTruthy();
  });
});

describe("sign-in", () => {
  it("blocks sign-in until the email is verified", async () => {
    const t = newTest();
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: PASSWORD, name: "Nina" });
    await expectConvexError(t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD }), /EMAIL_NOT_VERIFIED/);
  });

  it("returns an access token whose subject is the user id and which verifies against the public JWKS", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const res = await t.action(api.authApi.signIn, { email: "NINA@farm.test", password: PASSWORD });
    const user = (await t.run(async (ctx) => ctx.db.query("users").collect()))[0];
    const jwks = createLocalJWKSet(await publicJwks());
    const { payload } = await jwtVerify(res.accessToken, jwks, {
      issuer: "https://test-deployment.convex.site",
      audience: "stockledger",
    });
    expect(payload.sub).toBe(user._id);
    expect(payload.exp! - payload.iat!).toBe(res.expiresIn);
    // Public JWKS must never contain private key material.
    const keys = (await publicJwks()).keys[0] as Record<string, unknown>;
    expect(keys.d).toBeUndefined();
    expect(keys.p).toBeUndefined();
  });

  it("gives the same generic error for unknown email and wrong password", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    await expectConvexError(t.action(api.authApi.signIn, { email: "ghost@x.test", password: PASSWORD }), /Invalid email or password/);
    await expectConvexError(t.action(api.authApi.signIn, { email: "nina@farm.test", password: "Wrong-pass-1" }), /Invalid email or password/);
  });

  it("locks the account after repeated failures, then recovers on a correct password after the lock ends", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    for (let i = 0; i < 5; i++) {
      await expectConvexError(t.action(api.authApi.signIn, { email: "nina@farm.test", password: "Wrong-pass-1" }), /Invalid email or password/);
    }
    await expectConvexError(t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD }), /Too many failed/);
    await t.run(async (ctx) => {
      const u = (await ctx.db.query("users").collect())[0];
      await ctx.db.patch(u._id, { lockedUntil: Date.now() - 1 });
    });
    const ok = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    expect(ok.refreshToken).toBeTruthy();
  });

  it("rate limits sign-in attempts per email", async () => {
    const t = newTest();
    for (let i = 0; i < 20; i++) {
      await expectConvexError(t.action(api.authApi.signIn, { email: "ghost@x.test", password: PASSWORD }), /Invalid email or password|Too many failed/);
    }
    await expectConvexError(t.action(api.authApi.signIn, { email: "ghost@x.test", password: PASSWORD }), /Too many attempts/);
  });

  it("replies the same way for an unknown email as for a real account, through the lock and the rate limit", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const replies = async (email: string) => {
      const out: string[] = [];
      for (let i = 0; i < 22; i++) {
        try {
          await t.action(api.authApi.signIn, { email, password: "Wrong-pass-1" });
          out.push("signed in?!");
        } catch (err) {
          out.push(String((err as { data?: unknown }).data));
        }
      }
      return out;
    };
    const real = await replies("nina@farm.test");
    const ghost = await replies("ghost@x.test");
    expect(ghost).toEqual(real);
    // and it really does lock: sanity check that the sequence is not all one message
    expect(new Set(real).size).toBe(3);
  });

  it("junk tokens cannot block a real reset or verification for everyone else", async () => {
    const t = newTest();
    await t.action(api.authApi.signUp, { acceptedTerms: TERMS_VERSION, email: "nina@farm.test", password: PASSWORD, name: "Nina Field" });
    const verifyToken = tokenFromLink(links[links.length - 1]);
    for (let i = 0; i < 70; i++) {
      await expectConvexError(t.action(api.authApi.verifyEmail, { token: "junk-" + i }), /invalid or has expired/);
      await expectConvexError(t.action(api.authApi.resetPassword, { token: "junk-" + i, newPassword: PASSWORD }), /invalid or has expired/);
    }
    await t.action(api.authApi.verifyEmail, { token: verifyToken });
    await t.action(api.authApi.requestPasswordReset, { email: "nina@farm.test" });
    await t.action(api.authApi.resetPassword, { token: tokenFromLink(links[links.length - 1]), newPassword: "New-Tractor-77" });
  });

  it("cannot sign in to a migrated account that has no password yet", async () => {
    const t = newTest();
    const now = Date.now();
    await t.run(async (ctx) => {
      await ctx.db.insert("users", { email: "old@clerk.test", clerkId: "user_123", role: "ADMIN", createdAt: now, updatedAt: now });
    });
    await expectConvexError(t.action(api.authApi.signIn, { email: "old@clerk.test", password: PASSWORD }), /Invalid email or password/);
  });
});

describe("refresh tokens and sessions", () => {
  it("stores only a hash of the refresh token", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const res = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    const sessions = await t.run(async (ctx) => ctx.db.query("authSessions").collect());
    expect(sessions).toHaveLength(1);
    expect(sessions[0].refreshTokenHash).not.toContain(res.refreshToken);
  });

  it("rotates on refresh and the old token stops working", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const first = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    const second = await t.action(api.authApi.refresh, { refreshToken: first.refreshToken });
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: first.refreshToken }), /SESSION_EXPIRED/);
  });

  it("revokes every session when an already-used refresh token is replayed", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const first = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    const second = await t.action(api.authApi.refresh, { refreshToken: first.refreshToken });
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: first.refreshToken }), /SESSION_EXPIRED/); // replay
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: second.refreshToken }), /SESSION_EXPIRED/);
  });

  it("rejects unknown and expired refresh tokens", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: "nope" }), /SESSION_EXPIRED/);
    const res = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    await t.run(async (ctx) => {
      for (const s of await ctx.db.query("authSessions").collect()) await ctx.db.patch(s._id, { expiresAt: Date.now() - 1 });
    });
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: res.refreshToken }), /SESSION_EXPIRED/);
  });

  it("sign-out revokes the session", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const res = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    await t.action(api.authApi.signOut, { refreshToken: res.refreshToken });
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: res.refreshToken }), /SESSION_EXPIRED/);
  });
});

describe("password reset", () => {
  it("answers the same for unknown emails and sends no link", async () => {
    const t = newTest();
    await expect(t.action(api.authApi.requestPasswordReset, { email: "ghost@x.test" })).resolves.toEqual({ ok: true });
    expect(links).toHaveLength(0);
  });

  it("resets the password once, revokes sessions, and the old password stops working", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const session = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    await t.action(api.authApi.requestPasswordReset, { email: "nina@farm.test" });
    const token = tokenFromLink(links[links.length - 1]);
    expect(links[links.length - 1]).toMatch(/\/reset-password\?token=/);

    await expectConvexError(t.action(api.authApi.resetPassword, { token, newPassword: "weak" }), /at least/);
    await t.action(api.authApi.resetPassword, { token, newPassword: "New-Tractor-77" });
    await expectConvexError(t.action(api.authApi.resetPassword, { token, newPassword: "Another-pass-88" }), /invalid or has expired/);

    await expectConvexError(t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD }), /Invalid email or password/);
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: session.refreshToken }), /SESSION_EXPIRED/);
    const again = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: "New-Tractor-77" });
    expect(again.accessToken).toBeTruthy();
  });

  it("lets a migrated Clerk user set a first password through reset and verifies their email", async () => {
    const t = newTest();
    const now = Date.now();
    const userId = await t.run(async (ctx) => {
      const orgId = await ctx.db.insert("organizations", { name: "Old Farm", createdAt: now, updatedAt: now });
      return await ctx.db.insert("users", { email: "old@clerk.test", clerkId: "user_123", role: "ADMIN", organizationId: orgId, createdAt: now, updatedAt: now });
    });
    await t.action(api.authApi.requestPasswordReset, { email: "old@clerk.test" });
    await t.action(api.authApi.resetPassword, { token: tokenFromLink(links[0]), newPassword: PASSWORD });
    const res = await t.action(api.authApi.signIn, { email: "old@clerk.test", password: PASSWORD });
    expect(res.accessToken).toBeTruthy();
    const user = await t.run(async (ctx) => ctx.db.get(userId));
    expect(user?.organizationId).toBeDefined(); // keeps its organization and data
  });

  it("a newer reset link invalidates the older one", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    await t.action(api.authApi.requestPasswordReset, { email: "nina@farm.test" });
    await t.action(api.authApi.requestPasswordReset, { email: "nina@farm.test" });
    const [older, newer] = links.slice(-2).map(tokenFromLink);
    await expectConvexError(t.action(api.authApi.resetPassword, { token: older, newPassword: PASSWORD }), /invalid or has expired/);
    await t.action(api.authApi.resetPassword, { token: newer, newPassword: PASSWORD });
  });
});

describe("change password", () => {
  it("requires the current password and a signed-in caller", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const user = (await t.run(async (ctx) => ctx.db.query("users").collect()))[0];
    const me = t.withIdentity({ subject: user._id });
    await expectConvexError(t.action(api.authApi.changePassword, { currentPassword: PASSWORD, newPassword: "New-Tractor-77" }), /Not authenticated/);
    await expectConvexError(me.action(api.authApi.changePassword, { currentPassword: "Wrong-pass-1", newPassword: "New-Tractor-77" }), /Current password is incorrect/);
    await me.action(api.authApi.changePassword, { currentPassword: PASSWORD, newPassword: "New-Tractor-77" });
    await t.action(api.authApi.signIn, { email: "nina@farm.test", password: "New-Tractor-77" });
  });
});

describe("account sessions", () => {
  async function twoSessions(t: TestConvex) {
    await signUpAndVerify(t);
    const user = (await t.run(async (ctx) => ctx.db.query("users").collect()))[0];
    const laptop = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    const phone = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });
    return { me: t.withIdentity({ subject: user._id }), user, laptop, phone };
  }

  it("lists only the caller's active sessions and marks the current one", async () => {
    const t = newTest();
    const { me, laptop } = await twoSessions(t);
    await expectConvexError(t.action(api.authApi.listSessions, {}), /Not authenticated/);
    const list = await me.action(api.authApi.listSessions, { refreshToken: laptop.refreshToken });
    expect(list).toHaveLength(2);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(laptop.refreshToken);
  });

  it("revokes one session so its refresh token stops working", async () => {
    const t = newTest();
    const { me, laptop, phone } = await twoSessions(t);
    const list = await me.action(api.authApi.listSessions, { refreshToken: laptop.refreshToken });
    const other = list.find((s) => !s.current)!;
    await me.action(api.authApi.revokeSessionById, { sessionId: other.id });
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: phone.refreshToken }), /SESSION_EXPIRED/);
    await t.action(api.authApi.refresh, { refreshToken: laptop.refreshToken });
  });

  it("cannot revoke another user's session", async () => {
    const t = newTest();
    const { laptop } = await twoSessions(t);
    await signUpAndVerify(t, "omar@farm.test");
    const omar = (await t.run(async (ctx) => ctx.db.query("users").collect())).find((u) => u.email === "omar@farm.test")!;
    const nina = t.withIdentity({ subject: omar._id });
    const target = await t.run(async (ctx) => (await ctx.db.query("authSessions").collect()).find((s) => !s.revokedAt)!);
    await expectConvexError(nina.action(api.authApi.revokeSessionById, { sessionId: target._id }), /Session not found/);
    await t.action(api.authApi.refresh, { refreshToken: laptop.refreshToken });
  });

  it("signs out everywhere", async () => {
    const t = newTest();
    const { me, laptop, phone } = await twoSessions(t);
    await me.action(api.authApi.signOutEverywhere, {});
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: laptop.refreshToken }), /SESSION_EXPIRED/);
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: phone.refreshToken }), /SESSION_EXPIRED/);
  });
});

describe("change email", () => {
  it("moves the account only after the new address confirms, then requires a new sign-in", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const user = (await t.run(async (ctx) => ctx.db.query("users").collect()))[0];
    const me = t.withIdentity({ subject: user._id });
    const session = await t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD });

    await expectConvexError(me.action(api.authApi.requestEmailChange, { newEmail: "new@farm.test", password: "Wrong-pass-1" }), /Current password is incorrect/);
    await expectConvexError(me.action(api.authApi.requestEmailChange, { newEmail: "not-an-email", password: PASSWORD }), /valid email/);

    await me.action(api.authApi.requestEmailChange, { newEmail: "New@Farm.test", password: PASSWORD });
    const link = links[links.length - 1];
    expect(link).toContain("/confirm-email-change?token=");
    // Nothing changed yet.
    expect((await t.run(async (ctx) => ctx.db.get(user._id)))?.email).toBe("nina@farm.test");

    await t.action(api.authApi.confirmEmailChange, { token: tokenFromLink(link) });
    expect((await t.run(async (ctx) => ctx.db.get(user._id)))?.email).toBe("new@farm.test");
    await expectConvexError(t.action(api.authApi.refresh, { refreshToken: session.refreshToken }), /SESSION_EXPIRED/);
    await expectConvexError(t.action(api.authApi.signIn, { email: "nina@farm.test", password: PASSWORD }), /Invalid email or password/);
    await t.action(api.authApi.signIn, { email: "new@farm.test", password: PASSWORD });
    // The link is single-use.
    await expectConvexError(t.action(api.authApi.confirmEmailChange, { token: tokenFromLink(link) }), /invalid or has expired/);
  });

  it("does not reveal or take an address that already has an account", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    await signUpAndVerify(t, "omar@farm.test");
    const users = await t.run(async (ctx) => ctx.db.query("users").collect());
    const nina = users.find((u) => u.email === "nina@farm.test")!;
    const before = links.length;
    await t.withIdentity({ subject: nina._id }).action(api.authApi.requestEmailChange, { newEmail: "omar@farm.test", password: PASSWORD });
    expect(links.length).toBe(before); // same success response, but no email was issued
  });

  it("a new password ends an email change someone else had asked for", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const user = (await t.run(async (ctx) => ctx.db.query("users").collect()))[0];
    // Someone who knows the old password asks to move the account to their own address...
    await t.withIdentity({ subject: user._id }).action(api.authApi.requestEmailChange, { newEmail: "thief@x.test", password: PASSWORD });
    const thiefLink = links[links.length - 1];
    // ...the owner resets the password, and the thief opens the link afterwards.
    await t.action(api.authApi.requestPasswordReset, { email: "nina@farm.test" });
    await t.action(api.authApi.resetPassword, { token: tokenFromLink(links[links.length - 1]), newPassword: "Harvest-9-barn" });
    await expectConvexError(t.action(api.authApi.confirmEmailChange, { token: tokenFromLink(thiefLink) }), /invalid or has expired/);
    expect((await t.run(async (ctx) => ctx.db.get(user._id)))?.email).toBe("nina@farm.test");
  });

  it("moving to a new address ends a reset link already sent to the old one", async () => {
    const t = newTest();
    await signUpAndVerify(t);
    const user = (await t.run(async (ctx) => ctx.db.query("users").collect()))[0];
    await t.action(api.authApi.requestPasswordReset, { email: "nina@farm.test" });
    const oldReset = links[links.length - 1];
    await t.withIdentity({ subject: user._id }).action(api.authApi.requestEmailChange, { newEmail: "new@farm.test", password: PASSWORD });
    await t.action(api.authApi.confirmEmailChange, { token: tokenFromLink(links[links.length - 1]) });
    await expectConvexError(
      t.action(api.authApi.resetPassword, { token: tokenFromLink(oldReset), newPassword: "Harvest-9-barn" }),
      /invalid or has expired/
    );
  });
});
