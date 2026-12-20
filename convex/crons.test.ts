import { describe, expect, it } from "vitest";
import crons from "./crons";

// A cron that is deleted by accident fails silently: nothing runs and nothing complains.
describe("scheduled jobs", () => {
  it("registers every maintenance job", () => {
    expect(Object.keys(crons.crons).sort()).toEqual(
      [
        "cleanup expired AI cache",
        "cleanup expired auth sessions and tokens",
        "cleanup expired rate limits",
        "delete old error reports",
        "reconcile warehouse capacity",
        "scan expiring allocations",
      ].sort(),
    );
  });
});
