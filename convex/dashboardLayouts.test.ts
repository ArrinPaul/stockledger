import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, seedWorld } from "./test.setup";

describe("dashboardLayouts & savedViews", () => {
  it("enforces resolution order (user > role > org > null), permission filtering, and reset", async () => {
    const { a, b } = await seedWorld();

    // Initially null (frontend falls back to industry preset)
    expect(
      await a.as.OPERATOR.query(api.dashboardLayouts.getDashboardLayout, { organizationId: a.orgId })
    ).toBeNull();

    // OPERATOR cannot save layouts (ADMIN/MANAGER only)
    await expectConvexError(
      a.as.OPERATOR.mutation(api.dashboardLayouts.saveDashboardLayout, {
        organizationId: a.orgId,
        scope: "org",
        widgets: [{ id: "w1", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1 }],
      }),
      /Permission denied/
    );

    // ADMIN saves org-level layout including saved_report (MANAGER/ADMIN only)
    await a.as.ADMIN.mutation(api.dashboardLayouts.saveDashboardLayout, {
      organizationId: a.orgId,
      scope: "org",
      widgets: [
        { id: "w1", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1 },
        { id: "w2", type: "saved_report", x: 0, y: 1, w: 2, h: 2 },
      ],
    });

    // ADMIN sees saved_report, OPERATOR has it filtered out by server
    const adminOrgView = await a.as.ADMIN.query(api.dashboardLayouts.getDashboardLayout, {
      organizationId: a.orgId,
    });
    expect(adminOrgView?.widgets.map((w) => w.type)).toEqual(["kpi_strip", "saved_report"]);

    const opOrgView = await a.as.OPERATOR.query(api.dashboardLayouts.getDashboardLayout, {
      organizationId: a.orgId,
    });
    expect(opOrgView?.widgets.map((w) => w.type)).toEqual(["kpi_strip"]);

    // Role-level layout overrides org-level for MANAGER
    await a.as.ADMIN.mutation(api.dashboardLayouts.saveDashboardLayout, {
      organizationId: a.orgId,
      scope: "role",
      scopeId: "MANAGER",
      widgets: [{ id: "w-m", type: "open_orders", x: 0, y: 0, w: 1, h: 2 }],
    });
    const mgrRoleView = await a.as.MANAGER.query(api.dashboardLayouts.getDashboardLayout, {
      organizationId: a.orgId,
    });
    expect(mgrRoleView?.scope).toBe("role");
    expect(mgrRoleView?.widgets.map((w) => w.type)).toEqual(["open_orders"]);

    // User-level layout overrides role-level for MANAGER
    await a.as.MANAGER.mutation(api.dashboardLayouts.saveDashboardLayout, {
      organizationId: a.orgId,
      scope: "user",
      widgets: [{ id: "w-u", type: "expiring_lots", x: 0, y: 0, w: 1, h: 2 }],
    });
    const mgrUserView = await a.as.MANAGER.query(api.dashboardLayouts.getDashboardLayout, {
      organizationId: a.orgId,
    });
    expect(mgrUserView?.scope).toBe("user");
    expect(mgrUserView?.widgets.map((w) => w.type)).toEqual(["expiring_lots"]);

    // Resetting user-level falls back to role-level
    await a.as.MANAGER.mutation(api.dashboardLayouts.resetDashboardLayout, {
      organizationId: a.orgId,
      scope: "user",
    });
    const afterReset = await a.as.MANAGER.query(api.dashboardLayouts.getDashboardLayout, {
      organizationId: a.orgId,
    });
    expect(afterReset?.scope).toBe("role");

    // Unknown widget type rejected
    await expectConvexError(
      a.as.ADMIN.mutation(api.dashboardLayouts.saveDashboardLayout, {
        organizationId: a.orgId,
        scope: "org",
        widgets: [{ id: "bad", type: "nonexistent_widget", x: 0, y: 0, w: 1, h: 1 }],
      }),
      /Unknown dashboard widget/
    );

    // Cross-org isolation: org B cannot read or write org A layout
    await expectConvexError(
      b.as.ADMIN.query(api.dashboardLayouts.getDashboardLayout, { organizationId: a.orgId })
    );
    expect(
      await b.as.ADMIN.query(api.dashboardLayouts.getDashboardLayout, { organizationId: b.orgId })
    ).toBeNull();
  });

  it("a manager's save keeps admin-only widgets and never touches the Admin layout", async () => {
    const { a, b } = await seedWorld();
    const kpi = { id: "k", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1 };
    const save = (as: typeof a.as.ADMIN, args: object) =>
      as.mutation(api.dashboardLayouts.saveDashboardLayout, { organizationId: a.orgId, scope: "org", widgets: [kpi], ...args } as never);
    await save(a.as.ADMIN, { widgets: [{ ...kpi, id: "s", type: "setup_hub" }, kpi] });
    await save(a.as.MANAGER, {});
    const seen = await a.as.ADMIN.query(api.dashboardLayouts.getDashboardLayout, { organizationId: a.orgId });
    expect(seen?.widgets.map((w) => w.type).sort()).toEqual(["kpi_strip", "setup_hub"]);

    await expectConvexError(save(a.as.MANAGER, { scope: "role", scopeId: "ADMIN" }), /only an admin/);
    await expectConvexError(a.as.MANAGER.mutation(api.dashboardLayouts.resetDashboardLayout, { organizationId: a.orgId, scope: "role", scopeId: "ADMIN" }), /only an admin/);
    await expectConvexError(save(a.as.ADMIN, { widgets: [kpi, kpi] }), /its own id/);
    await expectConvexError(save(a.as.ADMIN, { scope: "user", scopeId: "nobody" }), /not in this organization/);
    await expectConvexError(save(a.as.ADMIN, { scope: "user", scopeId: b.userIds.ADMIN }), /not in this organization/);
  });

  it("manages savedViews with personal vs org-shared visibility and tenancy isolation", async () => {
    const { a, b } = await seedWorld();

    const privateId = await a.as.OPERATOR.mutation(api.savedViews.createSavedView, {
      organizationId: a.orgId,
      entity: "items",
      name: "My Stored Items",
      filters: { statusFilter: "STORED" },
      shared: false,
    });

    await a.as.MANAGER.mutation(api.savedViews.createSavedView, {
      organizationId: a.orgId,
      entity: "items",
      name: "Team Shared View",
      filters: { statusFilter: "PLANTED" },
      shared: true,
    });

    // OPERATOR sees both their private view and MANAGER's shared view
    const opViews = await a.as.OPERATOR.query(api.savedViews.listSavedViews, {
      organizationId: a.orgId,
      entity: "items",
    });
    expect(opViews.map((v) => v.name).sort()).toEqual(["My Stored Items", "Team Shared View"]);

    // MANAGER only sees the shared view, not OPERATOR's private view
    const mgrViews = await a.as.MANAGER.query(api.savedViews.listSavedViews, {
      organizationId: a.orgId,
      entity: "items",
    });
    expect(mgrViews.map((v) => v.name)).toEqual(["Team Shared View"]);

    // Org B sees nothing and cannot delete Org A's view
    expect(
      await b.as.ADMIN.query(api.savedViews.listSavedViews, {
        organizationId: b.orgId,
        entity: "items",
      })
    ).toEqual([]);
    await expectConvexError(b.as.ADMIN.mutation(api.savedViews.deleteSavedView, { id: privateId }));
  });
});

describe("widget settings", () => {
  const base = { id: "w1", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1 };
  const save = (a: Awaited<ReturnType<typeof seedWorld>>["a"], config: unknown) =>
    a.as.ADMIN.mutation(api.dashboardLayouts.saveDashboardLayout, {
      organizationId: a.orgId, scope: "org", widgets: [{ ...base, config }],
    });

  it("keeps a short custom title and rejects oversized or malformed settings", async () => {
    const { a } = await seedWorld();
    await expect(save(a, { title: "Cold rooms" })).resolves.toBeDefined();
    await expectConvexError(save(a, { title: "x".repeat(61) }), /at most 60/);
    await expectConvexError(save(a, { title: 5 }), /at most 60/);
    await expectConvexError(save(a, { note: Array.from({ length: 5 }, () => "y".repeat(450)) }), /too large/);
    await expectConvexError(save(a, ["nope"]), /must be an object/);
  });
});

describe("widget colour", () => {
  it("accepts an offered colour and refuses anything else", async () => {
    const { a } = await seedWorld();
    const save = (accent: unknown) =>
      a.as.ADMIN.mutation(api.dashboardLayouts.saveDashboardLayout, {
        organizationId: a.orgId,
        scope: "org",
        widgets: [{ id: "w1", type: "kpi_strip", x: 0, y: 0, w: 2, h: 1, config: { accent } }],
      });
    await save("blue");
    await expectConvexError(save("#ff0000"), /offered colours/);
    await expectConvexError(save("constructor"), /offered colours/);
    await expectConvexError(save(7), /offered colours/);
  });
});
