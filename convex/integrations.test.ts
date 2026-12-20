import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { expectConvexError, seedWorld } from "./test.setup";

describe("integrations: API keys & outgoing webhooks", () => {
  it("creates, verifies, and revokes API keys without exposing keyHash", async () => {
    const { t, a } = await seedWorld();

    // Non-admin cannot create API keys
    await expectConvexError(
      a.as.MANAGER.mutation(api.integrations.createApiKey, {
        organizationId: a.orgId,
        name: "ERP Sync",
        scopes: ["items:read"],
      }),
      /Permission denied/
    );

    const created = await a.as.ADMIN.mutation(api.integrations.createApiKey, {
      organizationId: a.orgId,
      name: "ERP Sync",
      scopes: ["items:read", "stock:read"],
    });
    expect(created.rawKey.startsWith("sl_")).toBe(true);

    const listed = await a.as.ADMIN.query(api.integrations.listApiKeys, {
      organizationId: a.orgId,
    });
    expect(listed).toHaveLength(1);
    expect("keyHash" in listed[0]).toBe(false);

    const verified = await t.query(internal.integrations.verifyApiKey, {
      rawKey: created.rawKey,
    });
    expect(verified?.organizationId).toBe(a.orgId);
    expect(verified?.scopes).toEqual(["items:read", "stock:read"]);

    await a.as.ADMIN.mutation(api.integrations.revokeApiKey, { id: created.id });
    const afterRevoke = await t.query(internal.integrations.verifyApiKey, {
      rawKey: created.rawKey,
    });
    expect(afterRevoke).toBeNull();
  });

  it("validates webhook URLs, hides secrets on list, and supports toggle/delete", async () => {
    const { a } = await seedWorld();

    await expectConvexError(
      a.as.ADMIN.mutation(api.integrations.createWebhook, {
        organizationId: a.orgId,
        url: "http://insecure.example.com/hook",
        events: ["ALLOCATION_CREATED"],
      }),
      /must use HTTPS/
    );

    const created = await a.as.ADMIN.mutation(api.integrations.createWebhook, {
      organizationId: a.orgId,
      url: "https://hooks.example.com/stockledger",
      events: ["ALLOCATION_CREATED", "SHIP_SALES_ORDER"],
    });
    expect(created.secret.startsWith("whsec_")).toBe(true);

    const listed = await a.as.ADMIN.query(api.integrations.listWebhooks, {
      organizationId: a.orgId,
    });
    expect(listed).toHaveLength(1);
    expect("secret" in listed[0]).toBe(false);
    expect(listed[0].enabled).toBe(true);

    await a.as.ADMIN.mutation(api.integrations.toggleWebhook, {
      id: created.id,
      enabled: false,
    });
    await a.as.ADMIN.mutation(api.integrations.deleteWebhook, { id: created.id });
    const afterDelete = await a.as.ADMIN.query(api.integrations.listWebhooks, {
      organizationId: a.orgId,
    });
    expect(afterDelete).toHaveLength(0);
  });
});
