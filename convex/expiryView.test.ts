import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertItem, seedWorld } from "./test.setup";

const DAY = 86_400_000;

async function world() {
  const w = await seedWorld();
  const { t, a } = w;
  const milk = await insertItem(t, a.orgId, { name: "Milk" });
  const eggs = await insertItem(t, a.orgId, { name: "Eggs" });
  const lot = (itemId: typeof milk, lotNumber: string, over: Record<string, unknown>) =>
    t.run((ctx) => ctx.db.insert("lots", { organizationId: a.orgId, itemId, lotNumber, quantity: 10, status: "ACTIVE", createdAt: Date.now(), updatedAt: Date.now(), ...over } as never));
  return { ...w, milk, eggs, lot };
}

describe("lots.listByExpiry", () => {
  it("orders soonest first, bands them, and flags the lot to use first per item", async () => {
    const { a, milk, eggs, lot } = await world();
    const now = Date.now();
    await lot(milk, "M-OLD", { expiresAt: now - 2 * DAY });
    await lot(milk, "M-B", { expiresAt: now + 20 * DAY });
    await lot(milk, "M-A", { expiresAt: now + 3 * DAY });
    await lot(eggs, "E-1", { expiresAt: now + 90 * DAY });
    const r = await a.as.OPERATOR.query(api.lots.listByExpiry, { organizationId: a.orgId });
    expect(r.rows.map((x) => x.lotNumber)).toEqual(["M-OLD", "M-A", "M-B", "E-1"]);
    expect(r.rows.map((x) => x.band)).toEqual(["expired", "week", "month", "later"]);
    expect(r.rows.filter((x) => x.useFirst).map((x) => x.lotNumber)).toEqual(["M-A", "E-1"]); // never an expired lot
    expect(r.counts).toEqual({ expired: 1, week: 1, month: 1, later: 1, noExpiry: 0 });
  });

  it("lists held and recalled lots without offering them, leaves out empty ones, and counts lots with no date", async () => {
    const { a, b, milk, lot } = await world();
    const soon = Date.now() + DAY;
    await lot(milk, "HOLD", { expiresAt: soon, status: "QA_HOLD" });
    await lot(milk, "RECALLED", { expiresAt: soon, status: "RECALLED" });
    await lot(milk, "EMPTY", { expiresAt: soon, quantity: 0 });
    await lot(milk, "NODATE", {});
    const r = await a.as.ADMIN.query(api.lots.listByExpiry, { organizationId: a.orgId });
    expect(r.rows.map((x) => [x.lotNumber, x.status, x.useFirst]).sort()).toEqual([["HOLD", "QA_HOLD", false], ["RECALLED", "RECALLED", false]]);
    expect(r.counts.noExpiry).toBe(1);
    await expectConvexError(b.as.ADMIN.query(api.lots.listByExpiry, { organizationId: a.orgId }));
  });
});
