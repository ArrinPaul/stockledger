import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, seedWorld } from "./test.setup";

const post = (a: Awaited<ReturnType<typeof seedWorld>>["a"], over: Record<string, unknown> = {}) =>
  a.as.ADMIN.mutation(api.announcements.create, { organizationId: a.orgId, title: "Stocktake on Friday", body: "Bay B closes at noon.", severity: "info", audience: "ALL", ...over } as never);

describe("announcements", () => {
  it("only an admin can post or delete", async () => {
    const { a } = await seedWorld();
    await expectConvexError(a.as.MANAGER.mutation(api.announcements.create, { organizationId: a.orgId, title: "x", body: "", severity: "info", audience: "ALL" }), /Permission denied/);
    const id = await post(a);
    await expectConvexError(a.as.OPERATOR.mutation(api.announcements.remove, { organizationId: a.orgId, id }), /Permission denied/);
    await a.as.ADMIN.mutation(api.announcements.remove, { organizationId: a.orgId, id });
    expect(await a.as.ADMIN.query(api.announcements.listForMe, { organizationId: a.orgId })).toHaveLength(0);
  });

  it("checks the title, message length and expiry", async () => {
    const { a } = await seedWorld();
    await expectConvexError(post(a, { title: "   " }), /needs a title/);
    await expectConvexError(post(a, { title: "x".repeat(121) }), /at most 120/);
    await expectConvexError(post(a, { body: "x".repeat(2001) }), /at most 2000/);
    await expectConvexError(post(a, { expiresInDays: 0 }), /between 1 and 365/);
    await expectConvexError(post(a, { expiresInDays: 400 }), /between 1 and 365/);
  });

  it("a manager-only announcement is hidden from operators", async () => {
    const { a } = await seedWorld();
    await post(a, { audience: "MANAGERS", title: "Budget" });
    await post(a, { title: "Everyone" });
    const titles = async (role: "ADMIN" | "MANAGER" | "OPERATOR") =>
      (await a.as[role].query(api.announcements.listForMe, { organizationId: a.orgId })).map((x) => x.title).sort();
    expect(await titles("OPERATOR")).toEqual(["Everyone"]);
    expect(await titles("MANAGER")).toEqual(["Budget", "Everyone"]);
    expect(await titles("ADMIN")).toEqual(["Budget", "Everyone"]);
  });

  it("read state belongs to each person, and marking twice is harmless", async () => {
    const { a } = await seedWorld();
    const id = await post(a);
    expect(await a.as.OPERATOR.mutation(api.announcements.markRead, { organizationId: a.orgId, id })).toBe(1);
    expect(await a.as.OPERATOR.mutation(api.announcements.markRead, { organizationId: a.orgId, id })).toBe(0);
    const seen = async (role: "ADMIN" | "OPERATOR") => (await a.as[role].query(api.announcements.listForMe, { organizationId: a.orgId }))[0].read;
    expect(await seen("OPERATOR")).toBe(true);
    expect(await seen("ADMIN")).toBe(false);
    await a.as.ADMIN.mutation(api.announcements.markRead, { organizationId: a.orgId });
    expect(await seen("ADMIN")).toBe(true);
  });

  it("an expired announcement disappears for members but stays in the admin list", async () => {
    const { t, a } = await seedWorld();
    const id = await post(a, { expiresInDays: 1 });
    await t.run((ctx) => ctx.db.patch(id, { expiresAt: Date.now() - 1000 }));
    expect(await a.as.OPERATOR.query(api.announcements.listForMe, { organizationId: a.orgId })).toHaveLength(0);
    const all = await a.as.ADMIN.query(api.announcements.listAll, { organizationId: a.orgId });
    expect(all).toHaveLength(1);
    expect(all[0].expired).toBe(true);
  });

  it("another organization sees nothing and cannot delete", async () => {
    const { a, b } = await seedWorld();
    const id = await post(a);
    await expectConvexError(b.as.ADMIN.query(api.announcements.listForMe, { organizationId: a.orgId }));
    await expectConvexError(b.as.ADMIN.mutation(api.announcements.remove, { organizationId: b.orgId, id }), /not found/);
    expect(await b.as.ADMIN.query(api.announcements.listForMe, { organizationId: b.orgId })).toHaveLength(0);
  });

  it("deleting removes the read marks and writes the audit log", async () => {
    const { t, a } = await seedWorld();
    const id = await post(a);
    await a.as.OPERATOR.mutation(api.announcements.markRead, { organizationId: a.orgId, id });
    await a.as.ADMIN.mutation(api.announcements.remove, { organizationId: a.orgId, id });
    expect(await t.run((ctx) => ctx.db.query("announcementReads").collect())).toHaveLength(0);
    const actions = (await t.run((ctx) => ctx.db.query("auditLogs").collect())).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(["CREATE_ANNOUNCEMENT", "DELETE_ANNOUNCEMENT"]));
  });
});
