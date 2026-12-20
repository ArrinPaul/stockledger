import { describe, expect, it } from "vitest";
import { internal } from "./_generated/api";
import { clientAddress } from "./lib/rateLimit";
import { newTest } from "./test.setup";

describe("finding 10: caller address and cleanup", () => {
  it("uses the address the proxy added (last), not one the caller wrote (first)", () => {
    expect(clientAddress("6.6.6.6, 203.0.113.9")).toBe("203.0.113.9");
    expect(clientAddress("203.0.113.9")).toBe("203.0.113.9");
    expect(clientAddress(null)).toBe("unknown");
    expect(clientAddress("  ")).toBe("unknown");
  });

  it("removes expired sessions and tokens even when many unexpired rows come first", async () => {
    const t = newTest();
    const now = Date.now();
    await t.run(async (ctx) => {
      const org = await ctx.db.insert("organizations", { name: "o", createdAt: now, updatedAt: now });
      const userId = await ctx.db.insert("users", { email: "a@b.test", name: "A", role: "ADMIN", organizationId: org, createdAt: now, updatedAt: now });
      for (let i = 0; i < 600; i++) await ctx.db.insert("authSessions", { userId, refreshTokenHash: `live${i}`, createdAt: now, expiresAt: now + 1e9 });
      await ctx.db.insert("authSessions", { userId, refreshTokenHash: "old", createdAt: now - 10, expiresAt: now - 5 });
    });
    await t.mutation(internal.authInternal.cleanupAuthRecords, {});
    const left = await t.run((ctx) => ctx.db.query("authSessions").collect());
    expect(left).toHaveLength(600);
    expect(left.some((s) => s.refreshTokenHash === "old")).toBe(false);
  });
});
