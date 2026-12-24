import { describe, expect, it } from "vitest";
import repo from "../../../vercel.json";
import app from "../../vercel.json";

const header = (cfg: typeof app, key: string) =>
  cfg.headers.flatMap((h) => h.headers).find((h) => h.key === key)?.value ?? "";

// Demo and test servers send none of these headers, so a header that breaks a feature would first show in production.
describe("production headers", () => {
  it("let the features that need them work", () => {
    expect(header(app, "Permissions-Policy")).toContain("camera=()"); // nothing in the app uses it
    expect(header(app, "Content-Security-Policy")).toMatch(/img-src [^;]*https:\/\/\*\.convex\.cloud/); // workspace logos
  });

  it("are the same whichever folder Vercel builds from", () => {
    expect(repo.headers).toEqual(app.headers);
    expect(repo.rewrites).toEqual(app.rewrites);
  });
});
