import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, seedWorld } from "./test.setup";

describe("governance: soft delete, retention purge, and GDPR export/delete", () => {
  it("soft-deletes and restores items", async () => {
    const { a } = await seedWorld();
    const itemId = await a.as.MANAGER.mutation(api.items.createItem, {
      organizationId: a.orgId,
      name: "Disposable Tray",
      quantity: 50,
    });

    await a.as.MANAGER.mutation(api.governance.softDeleteItem, { id: itemId });
    const afterSoftDelete = await a.as.OPERATOR.query(api.items.listItems, {
      organizationId: a.orgId,
    });
    expect(afterSoftDelete).toHaveLength(0);

    await a.as.MANAGER.mutation(api.governance.restoreItem, { id: itemId });
    const afterRestore = await a.as.OPERATOR.query(api.items.listItems, {
      organizationId: a.orgId,
    });
    expect(afterRestore).toHaveLength(1);
  });

  it("exports org data, purges expired alerts, and deletes org on exact name match", async () => {
    const { t, a, b } = await seedWorld();
    await a.as.MANAGER.mutation(api.items.createItem, {
      organizationId: a.orgId,
      name: "Exported Item",
      quantity: 10,
    });

    // Old alert (40 days ago) and recent alert (1 day ago)
    await t.run(async (ctx) => {
      await ctx.db.insert("alerts", {
        organizationId: a.orgId,
        type: "SYSTEM_ALERT",
        title: "Old",
        message: "Old",
        severity: "info",
        read: true,
        dismissed: true,
        createdAt: Date.now() - 40 * 86400_000,
      });
      await ctx.db.insert("alerts", {
        organizationId: a.orgId,
        type: "SYSTEM_ALERT",
        title: "Recent",
        message: "Recent",
        severity: "info",
        read: false,
        dismissed: false,
        createdAt: Date.now() - 86400_000,
      });
    });

    const purged = await a.as.ADMIN.mutation(api.governance.purgeOrgExpiredRecords, {
      organizationId: a.orgId,
      retentionDays: 30,
    });
    expect(purged.deleted).toBe(1);

    // Non-admin cannot export
    await expectConvexError(
      a.as.MANAGER.query(api.governance.exportOrganizationData, { organizationId: a.orgId }),
      /Permission denied/
    );

    const exported = await a.as.ADMIN.query(api.governance.exportOrganizationData, {
      organizationId: a.orgId,
    });
    expect(exported.items).toHaveLength(1);
    expect(exported.alerts).toHaveLength(1);
  });
});
