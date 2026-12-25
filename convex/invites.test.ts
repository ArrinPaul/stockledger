import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { createPersonalUser, expectConvexError, insertWarehouse, seedWorld } from "./test.setup";

beforeAll(() => {
  process.env.SITE_URL = "https://app.test";
  process.env.AUTH_LOG_LINKS = "true";
});

let links: string[] = [];
beforeEach(() => {
  links = [];
  vi.spyOn(console, "log").mockImplementation((msg: unknown) => {
    const m = String(msg).match(/link for .*?: (https?:\/\/\S+)/);
    if (m) links.push(m[1]);
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const tokenOf = (link: string) => new URL(link).searchParams.get("token")!;

describe("team invitations", () => {
  it("finding 9: junk previews from anyone cannot lock a real invitee out", async () => {
    const w = await seedWorld();
    await w.a.as.ADMIN.action(api.invites.sendInvite, { organizationId: w.a.orgId, email: "ines@x.test", role: "MANAGER" });
    const token = tokenOf(links[0]);
    for (let i = 0; i < 130; i++) {
      await expectConvexError(w.t.action(api.invites.previewInvite, { token: `junk-${i}` }), /invalid or has expired/);
    }
    const preview = await w.t.action(api.invites.previewInvite, { token });
    expect(preview.email).toBe("ines@x.test");
  });

  it("an invite stops working when the admin who sent it is removed", async () => {
    const w = await seedWorld();
    const second = await createPersonalUser(w.t, "second@x.test", "Second");
    await w.a.as.ADMIN.action(api.invites.sendInvite, { organizationId: w.a.orgId, email: "second@x.test", role: "ADMIN" });
    const token = tokenOf(links[0]);
    await w.t.run(async (ctx) => {
      await ctx.db.patch(w.a.userIds.MANAGER, { role: "ADMIN" });
    });
    await w.a.as.MANAGER.mutation(api.users.deleteUser, { userId: w.a.userIds.ADMIN });
    await expectConvexError(w.t.action(api.invites.previewInvite, { token }), /invalid or has expired/);
    await expectConvexError(second.as.action(api.invites.acceptInvite, { token }), /invalid or has expired/);
  });

  it("lets an admin invite, the invitee preview and accept, and the link works once", async () => {
    const w = await seedWorld();
    const invitee = await createPersonalUser(w.t, "ines@x.test", "Ines");
    await w.a.as.ADMIN.action(api.invites.sendInvite, { organizationId: w.a.orgId, email: " Ines@X.test ", role: "MANAGER" });
    expect(links).toHaveLength(1);
    expect(links[0]).toContain("https://app.test/accept-invite?token=");
    const token = tokenOf(links[0]);

    const preview = await w.t.action(api.invites.previewInvite, { token });
    expect(preview).toMatchObject({ email: "ines@x.test", role: "MANAGER" });

    // Nothing changes until the invitee accepts.
    expect((await w.t.run(async (ctx) => ctx.db.get(invitee.userId)))?.organizationId).toBe(invitee.organizationId);
    await invitee.as.action(api.invites.acceptInvite, { token });
    expect(await w.t.run(async (ctx) => ctx.db.get(invitee.userId))).toMatchObject({ organizationId: w.a.orgId, role: "MANAGER" });

    await expectConvexError(invitee.as.action(api.invites.acceptInvite, { token }), /invalid or has expired/);
    await expectConvexError(w.t.action(api.invites.previewInvite, { token }), /invalid or has expired/);
    expect(await w.a.as.ADMIN.query(api.invites.listInvites, { organizationId: w.a.orgId })).toHaveLength(0);
  });

  it("only administrators of the organization can invite, and only to valid new addresses", async () => {
    const w = await seedWorld();
    const args = { organizationId: w.a.orgId, email: "new@x.test", role: "OPERATOR" as const };
    await expectConvexError(w.a.as.MANAGER.action(api.invites.sendInvite, args), /Only an administrator/);
    await expectConvexError(w.a.as.OPERATOR.action(api.invites.sendInvite, args), /Only an administrator/);
    await expectConvexError(w.b.as.ADMIN.action(api.invites.sendInvite, args), /Only an administrator/);
    await expectConvexError(w.t.action(api.invites.sendInvite, args), /Not authenticated/);
    await expectConvexError(w.a.as.ADMIN.action(api.invites.sendInvite, { ...args, email: "nope" }), /valid email/);
    await expectConvexError(w.a.as.ADMIN.action(api.invites.sendInvite, { ...args, email: "<b>x</b>@y.test" }), /valid email/);
    const manager = await w.t.run(async (ctx) => ctx.db.get(w.a.userIds.MANAGER));
    await expectConvexError(w.a.as.ADMIN.action(api.invites.sendInvite, { ...args, email: manager!.email }), /already in your organization/);
    expect(links).toHaveLength(0);
  });

  it("only the invited address can accept", async () => {
    const w = await seedWorld();
    const other = await createPersonalUser(w.t, "mallory@x.test", "Mallory");
    await w.a.as.ADMIN.action(api.invites.sendInvite, { organizationId: w.a.orgId, email: "ines@x.test", role: "ADMIN" });
    await expectConvexError(other.as.action(api.invites.acceptInvite, { token: tokenOf(links[0]) }), /sent to ines@x.test/);
    expect((await w.t.run(async (ctx) => ctx.db.get(other.userId)))?.organizationId).toBe(other.organizationId);
  });

  it("does not pull someone out of an active organization", async () => {
    const w = await seedWorld();
    const invitee = await createPersonalUser(w.t, "ines@x.test", "Ines");
    await insertWarehouse(w.t, invitee.organizationId);
    await w.a.as.ADMIN.action(api.invites.sendInvite, { organizationId: w.a.orgId, email: "ines@x.test", role: "OPERATOR" });
    await expectConvexError(invitee.as.action(api.invites.acceptInvite, { token: tokenOf(links[0]) }), /already has a workspace in use/);
    expect((await w.t.run(async (ctx) => ctx.db.get(invitee.userId)))?.organizationId).toBe(invitee.organizationId);
  });

  it("a newer invite replaces the older link, and revoked or expired links stop working", async () => {
    const w = await seedWorld();
    const invitee = await createPersonalUser(w.t, "ines@x.test", "Ines");
    const send = () => w.a.as.ADMIN.action(api.invites.sendInvite, { organizationId: w.a.orgId, email: "ines@x.test", role: "OPERATOR" });
    await send();
    await send();
    const [older, newer] = links.map(tokenOf);
    await expectConvexError(invitee.as.action(api.invites.acceptInvite, { token: older }), /invalid or has expired/);
    expect(await w.a.as.ADMIN.query(api.invites.listInvites, { organizationId: w.a.orgId })).toHaveLength(1);

    // Revoke
    const [open] = await w.a.as.ADMIN.query(api.invites.listInvites, { organizationId: w.a.orgId });
    await w.a.as.ADMIN.mutation(api.invites.revokeInvite, { organizationId: w.a.orgId, inviteId: open._id });
    await expectConvexError(invitee.as.action(api.invites.acceptInvite, { token: newer }), /invalid or has expired/);

    // Expiry
    await send();
    const fresh = tokenOf(links[links.length - 1]);
    await w.t.run(async (ctx) => {
      for (const i of await ctx.db.query("orgInvites").collect()) await ctx.db.patch(i._id, { expiresAt: Date.now() - 1 });
    });
    await expectConvexError(invitee.as.action(api.invites.acceptInvite, { token: fresh }), /invalid or has expired/);
  });

  it("keeps invitations private to the organization and to admins", async () => {
    const w = await seedWorld();
    await w.a.as.ADMIN.action(api.invites.sendInvite, { organizationId: w.a.orgId, email: "ines@x.test", role: "OPERATOR" });
    await expectConvexError(w.a.as.MANAGER.query(api.invites.listInvites, { organizationId: w.a.orgId }), /Permission denied/);
    await expectConvexError(w.b.as.ADMIN.query(api.invites.listInvites, { organizationId: w.a.orgId }), /do not belong/);
    const [inv] = await w.a.as.ADMIN.query(api.invites.listInvites, { organizationId: w.a.orgId });
    expect(JSON.stringify(inv)).not.toMatch(/tokenHash/);
    await expectConvexError(w.b.as.ADMIN.mutation(api.invites.revokeInvite, { organizationId: w.b.orgId, inviteId: inv._id }), /not found/);
  });
});

it("an invitation refused because the workspace is full does not use up the hour's tries", async () => {
  const { t, a } = await seedWorld();
  const record = (n: number) =>
    t.mutation(internal.invitesInternal.createInviteRecord, { organizationId: a.orgId, email: `p${n}@full.test`, role: "OPERATOR", tokenHash: `h${n}`, invitedBy: a.userIds.ADMIN });
  let sent = 0;
  while (await record(sent).then(() => true, () => false)) sent++;
  for (let i = 0; i < 40; i++) await expectConvexError(record(100 + i), /members|people/i);
  await t.run(async (ctx) => {
    for (const inv of await ctx.db.query("orgInvites").take(2)) await ctx.db.patch(inv._id, { revokedAt: 1 });
  });
  await record(999);
});
