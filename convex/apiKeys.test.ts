import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { expectConvexError, insertItem, seedWorld } from "./test.setup";

describe("API keys (finding 19)", () => {
  it("expire, and unknown scopes are refused", async () => {
    const { t, a } = await seedWorld();
    await expectConvexError(a.as.ADMIN.mutation(api.integrations.createApiKey, { organizationId: a.orgId, name: "k", scopes: ["everything"] }), /Scopes must be/);
    await expectConvexError(a.as.ADMIN.mutation(api.integrations.createApiKey, { organizationId: a.orgId, name: "k", scopes: ["items:read"], expiresInDays: 5000 }), /between 1 and/);
    const { rawKey, id } = await a.as.ADMIN.mutation(api.integrations.createApiKey, { organizationId: a.orgId, name: "k", scopes: ["items:read", "movements:read"] });
    expect(await t.query(internal.integrations.verifyApiKey, { rawKey })).not.toBeNull();
    await t.run((ctx) => ctx.db.patch(id, { expiresAt: Date.now() - 1 }));
    expect(await t.query(internal.integrations.verifyApiKey, { rawKey })).toBeNull();
  });

  it("keys made before expiry existed keep working", async () => {
    const { t, a } = await seedWorld();
    const { rawKey, id } = await a.as.ADMIN.mutation(api.integrations.createApiKey, { organizationId: a.orgId, name: "old", scopes: ["*"] });
    await t.run((ctx) => ctx.db.patch(id, { expiresAt: undefined }));
    expect(await t.query(internal.integrations.verifyApiKey, { rawKey })).not.toBeNull();
  });

  it("the items list is paged", async () => {
    const { t, a } = await seedWorld();
    for (let i = 0; i < 5; i++) await insertItem(t, a.orgId, { name: `Item ${i}` });
    const first = await t.query(internal.integrations.listItemsForApi, { organizationId: a.orgId, limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const seen = new Set(first.items.map((i) => i._id));
    let cursor = first.nextCursor;
    while (cursor) {
      const next = await t.query(internal.integrations.listItemsForApi, { organizationId: a.orgId, limit: 2, cursor });
      next.items.forEach((i) => seen.add(i._id));
      cursor = next.nextCursor;
    }
    expect(seen.size).toBe(5);
  });
});
