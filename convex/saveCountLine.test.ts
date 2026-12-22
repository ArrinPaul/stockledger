import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { expectConvexError, insertResource, insertWarehouse, seedWorld } from "./test.setup";

async function openCount() {
  const w = await seedWorld();
  const { a, t } = w;
  const wh = await insertWarehouse(t, a.orgId, { totalCapacity: 500 });
  const r1 = await insertResource(t, a.orgId, { name: "Urea", stockQuantity: 60 });
  const r2 = await insertResource(t, a.orgId, { name: "Zinc", stockQuantity: 20 });
  const id = await a.as.OPERATOR.mutation(api.cycleCounts.createCycleCount, {
    organizationId: a.orgId, warehouseId: wh,
    targets: [{ entityType: "resource", entityId: r1 }, { entityType: "resource", entityId: r2 }],
  });
  const lines = await t.run((ctx) => ctx.db.query("cycleCountLines").collect());
  return { ...w, id, lines };
}

describe("saveCountLine", () => {
  it("saves a line as you go, works out its variance, and lets you correct it", async () => {
    const { a, t, id, lines } = await openCount();
    const urea = lines.find((l) => l.expectedQuantity === 60)!;
    await a.as.OPERATOR.mutation(api.cycleCounts.saveCountLine, { id, lineId: urea._id, countedQuantity: 55 });
    expect(await t.run((ctx) => ctx.db.get(urea._id))).toMatchObject({ countedQuantity: 55, variance: -5 });
    await a.as.OPERATOR.mutation(api.cycleCounts.saveCountLine, { id, lineId: urea._id, countedQuantity: 61, reason: " found one " });
    expect(await t.run((ctx) => ctx.db.get(urea._id))).toMatchObject({ countedQuantity: 61, variance: 1, reason: "found one" });
    expect((await t.run((ctx) => ctx.db.get(id)))?.status).toBe("OPEN"); // saving does not submit
  });

  it("saved lines carry into a normal submit", async () => {
    const { a, id, lines } = await openCount();
    for (const l of lines) await a.as.OPERATOR.mutation(api.cycleCounts.saveCountLine, { id, lineId: l._id, countedQuantity: l.expectedQuantity });
    await a.as.OPERATOR.mutation(api.cycleCounts.submitCycleCount, { id, counts: lines.map((l) => ({ lineId: l._id, countedQuantity: l.expectedQuantity })) });
    const list = await a.as.ADMIN.query(api.cycleCounts.listCycleCounts, { organizationId: a.orgId });
    expect(list[0].status).toBe("SUBMITTED");
  });

  it("rejects negative or non-numeric counts and a line from another count", async () => {
    const { a, t, id, lines } = await openCount();
    await expectConvexError(a.as.OPERATOR.mutation(api.cycleCounts.saveCountLine, { id, lineId: lines[0]._id, countedQuantity: -1 }), /negative/);
    await expectConvexError(a.as.OPERATOR.mutation(api.cycleCounts.saveCountLine, { id, lineId: lines[0]._id, countedQuantity: Number.NaN }), /negative/);
    const wh2 = await insertWarehouse(t, a.orgId, { totalCapacity: 100 });
    const res = await insertResource(t, a.orgId, { name: "Lime", stockQuantity: 9 });
    const second = await a.as.OPERATOR.mutation(api.cycleCounts.createCycleCount, { organizationId: a.orgId, warehouseId: wh2, targets: [{ entityType: "resource", entityId: res }] });
    const foreign = (await t.run((ctx) => ctx.db.query("cycleCountLines").collect())).find((l) => l.cycleCountId === second)!;
    await expectConvexError(a.as.OPERATOR.mutation(api.cycleCounts.saveCountLine, { id, lineId: foreign._id, countedQuantity: 1 }), /not found/);
  });

  it("refuses once the count is submitted, and for another organization", async () => {
    const { a, b, id, lines } = await openCount();
    await expectConvexError(b.as.ADMIN.mutation(api.cycleCounts.saveCountLine, { id, lineId: lines[0]._id, countedQuantity: 1 }));
    await a.as.OPERATOR.mutation(api.cycleCounts.submitCycleCount, { id, counts: lines.map((l) => ({ lineId: l._id, countedQuantity: 1 })) });
    await expectConvexError(a.as.OPERATOR.mutation(api.cycleCounts.saveCountLine, { id, lineId: lines[0]._id, countedQuantity: 2 }), /already submitted/);
  });
});
