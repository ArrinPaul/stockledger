import { describe, expect, it } from "vitest";
import { emptyHistory, mark, push, redo, replace, undo } from "./draftHistory";

describe("draft history", () => {
  it("undoes and redoes changes in order, back to the untouched state", () => {
    let h = emptyHistory<string[]>();
    h = push(h, ["a"]);
    h = push(h, ["a", "b"]);
    expect(h.present).toEqual(["a", "b"]);
    h = undo(h);
    expect(h.present).toEqual(["a"]);
    h = undo(h);
    expect(h.present).toBeNull();
    expect(undo(h)).toBe(h); // nothing left to undo
    h = redo(h);
    h = redo(h);
    expect(h.present).toEqual(["a", "b"]);
    expect(redo(h)).toBe(h);
  });

  it("a new change after undo drops the redo steps", () => {
    let h = push(push(emptyHistory<number>(), 1), 2);
    h = undo(h);
    h = push(h, 3);
    expect(h.future).toEqual([]);
    expect(h.present).toBe(3);
  });

  it("a whole drag is one undo step", () => {
    let h = push(emptyHistory<number[]>(), [1, 2, 3]);
    h = mark(h);
    h = replace(h, [2, 1, 3]);
    h = replace(h, [2, 3, 1]);
    expect(undo(h).present).toEqual([1, 2, 3]);
  });

  it("keeps only the last 50 steps", () => {
    let h = emptyHistory<number>();
    for (let i = 1; i <= 80; i++) h = push(h, i);
    expect(h.past).toHaveLength(50);
  });
});
