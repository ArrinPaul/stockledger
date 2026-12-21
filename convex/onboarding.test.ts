import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, seedWorld } from "./test.setup";

describe("onboarding", () => {
  it("only an admin can finish it, and finishing twice is safe", async () => {
    const { t, a } = await seedWorld();
    await t.run((ctx) => ctx.db.patch(a.orgId, { onboardingStatus: "PENDING" }));
    await expectConvexError(a.as.MANAGER.mutation(api.onboarding.completeOnboarding, { organizationId: a.orgId }), /Permission denied/);
    expect((await t.run((ctx) => ctx.db.get(a.orgId)))?.onboardingStatus).toBe("PENDING");
    await a.as.ADMIN.mutation(api.onboarding.completeOnboarding, { organizationId: a.orgId });
    await a.as.ADMIN.mutation(api.onboarding.completeOnboarding, { organizationId: a.orgId });
    expect((await t.run((ctx) => ctx.db.get(a.orgId)))?.onboardingStatus).toBe("DONE");
    const logs = await t.run((ctx) => ctx.db.query("auditLogs").collect());
    expect(logs.filter((l) => l.action === "COMPLETE_ONBOARDING")).toHaveLength(1);
  });
});
