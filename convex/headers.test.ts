import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Finding 14: the page may run only scripts that come from its own files. Tokens live in
// localStorage, so one injected inline script could read them.
describe("security headers in both vercel.json files", () => {
  for (const file of ["vercel.json", "frontend/vercel.json"]) {
    it(`${file}: script-src has no 'unsafe-inline' or 'unsafe-eval'`, () => {
      const cfg = JSON.parse(readFileSync(file, "utf8"));
      const all = cfg.headers.flatMap((h: { headers: { key: string; value: string }[] }) => h.headers);
      const csp: string = all.find((h: { key: string }) => h.key === "Content-Security-Policy").value;
      const script = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src"))!;
      expect(script).toBe("script-src 'self'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
    });
  }

  it("the built page needs no inline script", () => {
    const html = readFileSync("frontend/index.html", "utf8");
    const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(
      (m) => !/\bsrc=/.test(m[1]) && m[2].trim() !== ""
    );
    expect(inline).toHaveLength(0);
  });
});
