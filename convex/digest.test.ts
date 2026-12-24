import { describe, expect, it, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { buildDigest } from "./digest";
import { expectConvexError, insertResource, seedWorld } from "./test.setup";

describe("buildDigest", () => {
  const base = { orgName: "Verma Traders", lowStock: [], expiredLots: 0, expiringLots: 0, expiryDays: 30, openOrders: 0, draftOrders: 0 };
  it("sends nothing in a quiet week", () => {
    expect(buildDigest(base)).toBeNull();
  });
  it("names the worst few low-stock items and counts the rest", () => {
    const lowStock = Array.from({ length: 7 }, (_, i) => ({ name: `Item${i}`, stock: i, min: 50 }));
    const mail = buildDigest({ ...base, lowStock, expiredLots: 1, expiringLots: 2, openOrders: 3, draftOrders: 1, appUrl: "https://app.example" })!;
    expect(mail.subject).toBe("Verma Traders: weekly stock summary");
    expect(mail.body).toContain("Low stock (7): Item0 (0 left, minimum 50)");
    expect(mail.body).toContain("and 2 more");
    expect(mail.body).not.toContain("Item6");
    expect(mail.body).toContain("Lots: 1 expired, 2 expiring within 30 days");
    expect(mail.body).toContain("Open purchase orders: 3 (1 still drafts)");
    expect(mail.body).toContain("https://app.example");
  });
});

async function setup(flags: { digest?: boolean; email?: boolean; address?: boolean }) {
  const w = await seedWorld();
  const { t, a } = w;
  await insertResource(t, a.orgId, { name: "Urea", stockQuantity: 3 });
  await t.run((ctx) =>
    ctx.db.patch(a.orgId, {
      weeklyDigestEnabled: flags.digest,
      emailNotificationsEnabled: flags.email,
      notificationEmail: flags.address === false ? undefined : "boss@example.com",
    })
  );
  return w;
}

async function queued(t: Awaited<ReturnType<typeof seedWorld>>["t"]) {
  const rows = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  return rows.filter((r) => r.name.includes("sendAlertEmail"));
}

describe("sendWeeklyDigests", () => {
  it("mails an organization that opted in and has something to report", async () => {
    vi.useFakeTimers();
    const { t } = await setup({ digest: true, email: true });
    await t.mutation(internal.digest.sendWeeklyDigests, {});
    const jobs = await queued(t);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].args[0]).toMatchObject({ recipient: "boss@example.com", subject: expect.stringContaining("weekly stock summary") });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();
  });

  it("skips organizations that did not opt in, have email off, or have no address", async () => {
    for (const flags of [{ digest: false, email: true }, { digest: true, email: false }, { digest: true, email: true, address: false }, {}]) {
      const { t } = await setup(flags);
      await t.mutation(internal.digest.sendWeeklyDigests, {});
      expect(await queued(t), JSON.stringify(flags)).toHaveLength(0);
    }
  });

  it("sends nothing when there is nothing to report", async () => {
    const { t, a } = await seedWorld();
    await t.run((ctx) => ctx.db.patch(a.orgId, { weeklyDigestEnabled: true, emailNotificationsEnabled: true, notificationEmail: "boss@example.com" }));
    await t.mutation(internal.digest.sendWeeklyDigests, {});
    expect(await queued(t)).toHaveLength(0);
  });
});

describe("turning the digest on", () => {
  it("only an admin can, and it is saved", async () => {
    const { t, a } = await seedWorld();
    await expectConvexError(a.as.MANAGER.mutation(api.organizations.updateOrganization, { id: a.orgId, weeklyDigestEnabled: true }));
    await a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, weeklyDigestEnabled: true });
    expect((await t.run((ctx) => ctx.db.get(a.orgId)))?.weeklyDigestEnabled).toBe(true);
  });
});
