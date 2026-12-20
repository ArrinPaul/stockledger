import { describe, expect, it } from "vitest";
import { webhookUrlProblem } from "./integrations";

describe("webhook URLs (finding 19)", () => {
  it("refuses internal and metadata addresses", () => {
    for (const bad of [
      "https://169.254.169.254/latest/meta-data", "https://10.0.0.5/x", "https://192.168.1.2/x", "https://172.20.0.1/x",
      "https://127.0.0.1/x", "https://localhost/x", "https://[::1]/x", "https://db.internal/x", "https://printer.local/x",
      "https://0.0.0.0/x", "https://user:pw@example.com/x", "http://example.com/x", "ftp://example.com/x", "not a url",
    ]) {
      expect(webhookUrlProblem(bad), bad).not.toBeNull();
    }
  });
  it("accepts public https addresses and local http for development", () => {
    for (const ok of ["https://example.com/hook", "https://hooks.example.org:8443/a?b=1", "https://172.32.0.1/x", "http://localhost:3000/hook"]) {
      expect(webhookUrlProblem(ok), ok).toBeNull();
    }
  });
});
