import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, seedWorld } from "./test.setup";

describe("organization settings validation", () => {
  it("rejects a notification address that is not an email, and stores a clean one", async () => {
    const { t, a } = await seedWorld();
    await expectConvexError(
      a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, notificationEmail: "not-an-email" }),
      /valid notification email/
    );
    await a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, notificationEmail: "  Ops@Farm.Test " });
    expect((await t.run(async (ctx) => ctx.db.get(a.orgId)))?.notificationEmail).toBe("ops@farm.test");
    // Clearing it stays possible.
    await a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, notificationEmail: "" });
    expect((await t.run(async (ctx) => ctx.db.get(a.orgId)))?.notificationEmail).toBeUndefined();
  });

  it("keeps the warning threshold below the critical threshold, whichever one changes", async () => {
    const { a } = await seedWorld();
    await a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, capacityWarningPct: 70, capacityCriticalPct: 90 });
    await expectConvexError(
      a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, capacityWarningPct: 95 }),
      /lower than the critical/
    );
    await expectConvexError(
      a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, capacityCriticalPct: 60 }),
      /lower than the critical/
    );
    await expectConvexError(
      a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, capacityWarningPct: 80, capacityCriticalPct: 80 }),
      /lower than the critical/
    );
  });

  it("limits the organization name length", async () => {
    const { a } = await seedWorld();
    await expectConvexError(
      a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, name: "x".repeat(101) }),
      /at most 100/
    );
  });
});
