import { afterEach, describe, expect, it, vi } from "vitest";
import { internal } from "./_generated/api";
import { escapeHtml } from "./lib/escapeHtml";
import { newTest } from "./test.setup";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.RESEND_API_KEY;
});

describe("invitation email (finding 5)", () => {
  it("escapes the organization and inviter names in the HTML body", async () => {
    process.env.RESEND_API_KEY = "re_test";
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await newTest().action(internal.authEmail.sendAuthEmail, {
      to: "new@x.test",
      kind: "invite",
      link: "https://app.test/accept?token=a&b=\"><script>1</script>",
      organizationName: '<img src=x onerror=alert(1)>Acme',
      inviterName: '"><a href="https://evil.test">click</a>',
    });
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.html).not.toMatch(/<img|<script|<a href="https:\/\/evil/);
    expect(body.html).toContain("&lt;img src=x onerror=alert(1)&gt;Acme");
    expect(body.html.match(/<a /g)).toHaveLength(1); // only our own link
  });

  it("escapeHtml handles the five special characters", () => {
    expect(escapeHtml(`<>&"'`)).toBe("&lt;&gt;&amp;&quot;&#39;");
  });
});
