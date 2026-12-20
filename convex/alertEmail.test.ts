import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { seedWorld, type World } from "./test.setup";

// Email alerts used to be scaffolding: nothing sent an email when an alert was raised.

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("RESEND_API_KEY", "re_test");
  fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const lowStock = (a: World["a"]) =>
  a.as.MANAGER.mutation(api.resources.createResource, { name: "Labels", type: "PACKAGING", stockQuantity: 3, organizationId: a.orgId });

describe("alert emails", () => {
  it("sends one email to the organization's address when an alert is raised", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.organizations.updateOrganization, {
      id: a.orgId, notificationEmail: "Ops@Example.com", emailNotificationsEnabled: true,
    });
    await lowStock(a);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.to).toEqual(["ops@example.com"]);
    expect(body.subject).toContain("Labels");
    const log = await t.run((ctx) => ctx.db.query("notificationDeliveries").collect());
    expect(log).toHaveLength(1);
    expect(log[0].status).toBe("SENT");
  });

  it("sends nothing when email notifications are off", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.organizations.updateOrganization, { id: a.orgId, notificationEmail: "ops@example.com" });
    await lowStock(a);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
