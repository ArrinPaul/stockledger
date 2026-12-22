import { describe, expect, it } from "vitest";
import { formatDate } from "./formatDate";

describe("formatDate", () => {
  it("writes day, short month and year, the same way everywhere", () => {
    expect(formatDate(Date.UTC(2026, 11, 22, 12), "en")).toBe("22 Dec 2026");
    expect(formatDate(new Date(Date.UTC(2026, 0, 3, 12)), "en")).toBe("3 Jan 2026");
  });
  it("gives an empty string for a bad date instead of 'Invalid Date'", () => {
    expect(formatDate("not a date", "en")).toBe("");
  });
});
