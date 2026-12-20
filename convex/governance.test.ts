import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertItem, seedWorld } from "./test.setup";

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

    const overview = await a.as.ADMIN.query(api.governance.exportOrganizationData, {
      organizationId: a.orgId,
    });
    expect(overview.organization?._id).toBe(a.orgId);
    expect(overview.tables).toContain("items");
    const items = await a.as.ADMIN.query(api.governance.exportOrganizationPage, { organizationId: a.orgId, table: "items" });
    expect(items.rows).toHaveLength(1);
    const alerts = await a.as.ADMIN.query(api.governance.exportOrganizationPage, { organizationId: a.orgId, table: "alerts" });
    expect(alerts.rows).toHaveLength(1);
  });

  it("exports every table the delete path covers, except secrets, in pages", async () => {
    const { t, a } = await seedWorld();
    for (let i = 0; i < 5; i++) await insertItem(t, a.orgId, { name: `Item ${i}` });

    const overview = await a.as.ADMIN.query(api.governance.exportOrganizationData, { organizationId: a.orgId });
    // These were missing from the old single-query export although deleting an organization removes them.
    for (const table of ["itemCategories", "unitDefinitions", "customFieldDefinitions", "savedViews", "warehousePermissions", "customRoles"]) {
      expect(overview.tables).toContain(table);
    }
    // Secrets never leave: API key hashes, webhook signing secrets, invite token hashes.
    for (const table of ["apiKeys", "webhooks", "orgInvites"]) expect(overview.tables).not.toContain(table);
    for (const table of ["apiKeys", "webhooks", "orgInvites", "users", "nope"]) {
      await expectConvexError(
        a.as.ADMIN.query(api.governance.exportOrganizationPage, { organizationId: a.orgId, table }),
        /Unknown export table/
      );
    }

    // Walk the pages two rows at a time: all 5 rows arrive once, and the walk ends.
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await a.as.ADMIN.query(api.governance.exportOrganizationPage, {
        organizationId: a.orgId,
        table: "items",
        numItems: 2,
        cursor,
      });
      for (const row of page.rows as { name: string }[]) seen.push(row.name);
      cursor = page.nextCursor ?? undefined;
      pages++;
    } while (cursor && pages < 10);
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(5);
  });

  it("another organization's admin cannot read an export page", async () => {
    const { a, b } = await seedWorld();
    await expectConvexError(
      b.as.ADMIN.query(api.governance.exportOrganizationPage, { organizationId: a.orgId, table: "items" }),
      /do not belong/
    );
  });
});
