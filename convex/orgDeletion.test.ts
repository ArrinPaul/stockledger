import { beforeAll, describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { ORG_TABLES } from "./lib/orgData";
import { hashPassword } from "./lib/password";
import { expectConvexError, insertItem, insertWarehouse, seedWorld } from "./test.setup";

const PASSWORD = "Tractor-4-field";
beforeAll(() => {
  process.env.AUTH_PBKDF2_ITERATIONS = "1000";
});

async function worldWithPassword() {
  const w = await seedWorld();
  const hash = await hashPassword(PASSWORD);
  await w.t.run(async (ctx) => {
    await ctx.db.patch(w.a.userIds.ADMIN, { passwordHash: hash });
  });
  return w;
}
const name = (t: Awaited<ReturnType<typeof seedWorld>>["t"], id: never) => t.run(async (ctx) => (await ctx.db.get(id) as { name: string }).name);

describe("organization deletion (finding 8)", () => {
  it("ORG_TABLES lists every table that has organizationId (except users)", () => {
    const tables = (schema as unknown as { tables: Record<string, { validator: { fields: Record<string, unknown> } }> }).tables;
    const withOrg = Object.entries(tables)
      .filter(([n, t]) => "organizationId" in t.validator.fields && n !== "users")
      .map(([n]) => n)
      .sort();
    expect([...ORG_TABLES].sort()).toEqual(withOrg);
  });

  it("needs the right password, the exact name, and an admin of that organization", async () => {
    const { t, a, b } = await worldWithPassword();
    const orgName = await name(t, a.orgId as never);
    const call = (as: typeof a.as.ADMIN, extra: Partial<{ password: string; confirmName: string; organizationId: typeof a.orgId }> = {}) =>
      as.action(api.orgDeletion.gdprDeleteOrganization, { organizationId: a.orgId, confirmName: orgName, password: PASSWORD, ...extra });
    await expectConvexError(call(a.as.ADMIN, { password: "Wrong-pass-99" }), /Password is incorrect/);
    await expectConvexError(call(a.as.ADMIN, { confirmName: "nope" }), /does not match/);
    await expectConvexError(call(a.as.MANAGER), /Permission denied/);
    await expectConvexError(call(b.as.ADMIN), /Permission denied/);
    expect(await t.run((ctx) => ctx.db.get(a.orgId))).not.toBeNull();
  });

  it("locks the account after repeated wrong passwords", async () => {
    const { a } = await worldWithPassword();
    const bad = () => a.as.ADMIN.action(api.orgDeletion.gdprDeleteOrganization, { organizationId: a.orgId, confirmName: "x", password: "Wrong-pass-99" });
    for (let i = 0; i < 5; i++) await expectConvexError(bad(), /Password is incorrect/);
    await expectConvexError(bad(), /Too many failed attempts/);
  });

  it("removes everything of that organization, in batches, and leaves other organizations alone", async () => {
    const { t, a, b } = await worldWithPassword();
    const wh = await insertWarehouse(t, a.orgId);
    for (let i = 0; i < 250; i++) await insertItem(t, a.orgId, { name: `Item ${i}` }); // more than one batch
    await insertItem(t, b.orgId, { name: "Keep me" });
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert("orgInvites", { organizationId: a.orgId, email: "x@y.test", role: "OPERATOR", tokenHash: "h", invitedBy: a.userIds.ADMIN, createdAt: now, expiresAt: now + 1000 } as never);
      await ctx.db.insert("authSessions", { userId: a.userIds.MANAGER, refreshTokenHash: "r", createdAt: now, expiresAt: now + 1000 } as never);
    });
    const orgName = await name(t, a.orgId as never);
    await a.as.ADMIN.action(api.orgDeletion.gdprDeleteOrganization, { organizationId: a.orgId, confirmName: orgName, password: PASSWORD });

    await t.run(async (ctx) => {
      expect(await ctx.db.get(a.orgId)).toBeNull();
      expect(await ctx.db.get(wh)).toBeNull();
      expect(await ctx.db.query("items").withIndex("by_organization", (q) => q.eq("organizationId", a.orgId)).collect()).toHaveLength(0);
      expect(await ctx.db.query("orgInvites").collect()).toHaveLength(0);
      expect((await ctx.db.query("authSessions").collect()).every((s) => s.revokedAt)).toBe(true);
      // The admin who deleted it is gone; the others keep their sign-in, each in an empty workspace of their own
      expect(await ctx.db.get(a.userIds.ADMIN)).toBeNull();
      const [manager, operator] = [await ctx.db.get(a.userIds.MANAGER), await ctx.db.get(a.userIds.OPERATOR)];
      expect(manager?.role).toBe("ADMIN");
      expect(operator?.organizationId).toBeTruthy();
      expect(new Set([manager?.organizationId, operator?.organizationId, a.orgId, b.orgId]).size).toBe(4);
      expect(await ctx.db.query("users").withIndex("by_organization", (q) => q.eq("organizationId", a.orgId)).collect()).toHaveLength(0);
      expect(await ctx.db.get(b.orgId)).not.toBeNull();
      expect(await ctx.db.query("items").withIndex("by_organization", (q) => q.eq("organizationId", b.orgId)).collect()).toHaveLength(1);
      expect(await ctx.db.query("users").withIndex("by_organization", (q) => q.eq("organizationId", b.orgId)).collect()).toHaveLength(3);
    });
  });
});
