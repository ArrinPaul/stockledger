import { describe, expect, it } from "vitest";
import { describeAction, detailSummary } from "./activityText";

describe("activity text", () => {
  it("turns action codes into readable words", () => {
    expect(describeAction("UPDATE_ITEM")).toBe("Update item");
    expect(describeAction("created item")).toBe("Created item");
  });
  it("shows plain details only, at most three", () => {
    expect(detailSummary({ quantity: 40, ok: true, nested: { a: 1 }, name: "Bolt", extra: 1 })).toBe("quantity: 40 · ok: true · name: Bolt");
    expect(detailSummary(null)).toBe("");
    expect(detailSummary("text")).toBe("");
  });
});
