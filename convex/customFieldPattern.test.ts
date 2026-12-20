import { describe, expect, it } from "vitest";
import { patternProblem } from "./customFields";

describe("custom field patterns (finding 12)", () => {
  it("refuses shapes that can freeze the server", () => {
    for (const bad of ["(a+)+$", "(a*)*b", "(.*)+", "(a|aa)+$", "(x+x+)+y", "(a)\\1", "(\\w+\\s?)*$"]) {
      expect(patternProblem(bad), bad).not.toBeNull();
    }
  });
  it("accepts ordinary formats", () => {
    for (const ok of ["^[A-Z]{3}-\\d{4}$", "^\\d+$", "^(AB|CD)-\\d+$", "^[a-z0-9._-]+@[a-z0-9.-]+$", "^\\(\\d+\\)$"]) {
      expect(patternProblem(ok), ok).toBeNull();
    }
  });
  it("refuses invalid and over-long patterns", () => {
    expect(patternProblem("(")).toMatch(/Invalid/);
    expect(patternProblem("a".repeat(201))).toMatch(/at most/);
  });
});
