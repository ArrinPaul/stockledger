import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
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

describe("the public API", () => {
  it("answers wrong input plainly, hides removed items and names nobody", async () => {
    const { t, a } = await seedWorld();
    const itemId = await insertItem(t, a.orgId, { name: "Kept" });
    await insertItem(t, a.orgId, { name: "Removed" });
    const make = (scopes: string[]) => a.as.ADMIN.mutation(api.integrations.createApiKey, { organizationId: a.orgId, name: "ERP", scopes });
    const { rawKey, id } = await make(["items:read", "movements:read"]);
    const get = (path: string, key = rawKey, word = "Bearer") => t.fetch(path, { headers: { Authorization: `${word} ${key}` } });

    const all = (await (await get("/api/v1/items", rawKey, "bearer")).json()) as { items: { _id: Id<"items"> }[] };
    expect(all.items.length).toBeGreaterThan(0);
    await t.run((ctx) => ctx.db.patch(all.items[0]._id, { deletedAt: 1 }));
    const left = (await (await get("/api/v1/items")).json()) as { items: unknown[] };
    expect(left.items).toHaveLength(all.items.length - 1);

    for (const q of ["limit=", "limit=0", "limit=-1", "limit=1.7", "limit=201"]) expect((await get(`/api/v1/items?${q}`)).status).toBe(400);
    expect((await get("/api/v1/items?limit=1")).status).toBe(200);

    await t.run((ctx) => ctx.db.insert("stockMovements", { organizationId: a.orgId, entityType: "item", entityId: itemId, type: "IN", delta: 1, balanceAfter: 1, reason: "test", performedBy: a.userIds.ADMIN, createdAt: 1 }));
    const moved = await (await get("/api/v1/stock-movements?limit=1")).text();
    expect(moved).toContain("balanceAfter");
    expect(moved).not.toContain("performedBy");

    expect((await get("/api/v1/items", (await make(["movements:read"])).rawKey)).status).toBe(403);
    expect((await get("/api/v1/items", "sl_wrong")).status).toBe(401);
    await a.as.ADMIN.mutation(api.integrations.revokeApiKey, { id });
    const first = (await t.run((ctx) => ctx.db.get(id)))?.revokedAt;
    await a.as.ADMIN.mutation(api.integrations.revokeApiKey, { id });
    expect((await t.run((ctx) => ctx.db.get(id)))?.revokedAt).toBe(first);
    expect((await get("/api/v1/items")).status).toBe(401);
  });

  it("sends no webhooks while the module is off", async () => {
    const { t, a } = await seedWorld();
    await a.as.ADMIN.mutation(api.integrations.createWebhook, { organizationId: a.orgId, url: "https://example.com/hook", events: ["*"] });
    const active = () => t.query(internal.integrations.getActiveWebhooksForEvent, { organizationId: a.orgId, event: "CREATE_ITEM" });
    expect(await active()).toHaveLength(1);
    await t.run((ctx) => ctx.db.patch(a.orgId, { enabledModules: ["lots"] }));
    expect(await active()).toHaveLength(0);
  });
});
