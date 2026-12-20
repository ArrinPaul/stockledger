import { describe, expect, it } from "vitest";
import { importInBatches } from "./importBatches";

const ok = (n: number) => ({ imported: n, skipped: 0, errors: [] });

describe("importInBatches", () => {
  it("splits 450 rows into batches of at most 200 and adds the results", async () => {
    const sizes: number[] = [];
    const res = await importInBatches(Array.from({ length: 450 }, (_, i) => i), async (b) => { sizes.push(b.length); return ok(b.length); });
    expect(sizes).toEqual([200, 200, 50]);
    expect(res).toEqual({ imported: 450, skipped: 0, errors: [] });
  });

  it("points an error at the row of the whole file, not of its batch", async () => {
    const res = await importInBatches([1, 2, 3, 4, 5], async (b) =>
      b.includes(4) ? { imported: 1, skipped: 1, errors: [{ row: 2, message: "bad" }] } : ok(b.length), 3);
    expect(res.errors).toEqual([{ row: 5, message: "bad" }]);
    expect(res).toMatchObject({ imported: 4, skipped: 1 });
  });

  it("says how far it got when a batch throws", async () => {
    let call = 0;
    await expect(importInBatches([1, 2, 3, 4], async (b) => { if (++call === 2) throw new Error("Too many requests"); return ok(b.length); }, 2))
      .rejects.toThrow("2 of 4 rows were imported before an error at row 3: Too many requests");
  });

  it("an empty list sends nothing", async () => {
    expect(await importInBatches([], async () => { throw new Error("no"); })).toEqual(ok(0));
  });
});
