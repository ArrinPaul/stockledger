import { describe, expect, it } from "vitest";
import { changedFields } from "./changes";

describe("changedFields", () => {
  it("leaves out what was not touched, and sends a cleared field as null", () => {
    const before = { name: "Bolt", quantity: 5, sku: "B-1", unitCost: 12, extra: "not in the form" };
    expect(changedFields(before, { name: "Bolt M8", quantity: 5, sku: undefined, unitCost: 0 })).toEqual({ name: "Bolt M8", sku: null, unitCost: 0 });
  });
  it("sees no change between a missing and an empty value", () => {
    expect(changedFields({}, { sku: undefined, note: "" })).toEqual({});
  });
});
