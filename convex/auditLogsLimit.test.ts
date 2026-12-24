import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { seedWorld } from "./test.setup";

describe("audit log list (finding 11)", () => {
  it("returns the newest matches first, applies filters, and respects the limit", async () => {
    const { t, a } = await seedWorld();
    await t.run(async (ctx) => {
      for (let i = 0; i < 30; i++) {
        await ctx.db.insert("auditLogs", {
          action: "X", entityType: i % 2 ? "item" : "warehouse", entityId: String(i),
          performedBy: a.userIds.ADMIN, organizationId: a.orgId, timestamp: 1000 + i,
        });
      }
    });
    const all = await a.as.ADMIN.query(api.auditLogs.listAuditLogs, { organizationId: a.orgId, limit: 10 });
    expect(all).toHaveLength(10);
    expect(all[0].timestamp).toBe(1029);
    const items = await a.as.ADMIN.query(api.auditLogs.listAuditLogs, { organizationId: a.orgId, entityType: "item" });
    expect(items).toHaveLength(15);
    expect(items.every((l) => l.entityType === "item")).toBe(true);
    const every = await a.as.ADMIN.query(api.auditLogs.listAuditLogs, { organizationId: a.orgId, limit: 30 });
    const ranged = await a.as.ADMIN.query(api.auditLogs.listAuditLogs, { organizationId: a.orgId, startDate: every[19]._creationTime, endDate: every[10]._creationTime });
    expect(ranged.map((l) => l.timestamp)).toEqual([1019, 1018, 1017, 1016, 1015, 1014, 1013, 1012, 1011, 1010]);
  });
});
