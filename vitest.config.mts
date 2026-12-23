import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "edge-runtime",
    // Some tests make over 100 calls and take 1 to 5 seconds on a slow machine, right at the 5 second default.
    testTimeout: 20_000,
    include: ["convex/**/*.test.ts", "frontend/src/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
  },
});
