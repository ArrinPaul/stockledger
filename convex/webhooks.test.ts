import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { ALL_EVENTS, NOT_WEBHOOK_EVENTS, WEBHOOK_EVENTS } from "./lib/webhookEvents";
import { expectConvexError, seedWorld, type World } from "./test.setup";

// Webhooks used to be saved and never called: nothing in the app sent them. These tests are the proof they are.

const URL_A = "https://hooks.example.com/in";

async function hmacHex(secret: string, body: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

describe("webhook events list", () => {
  const sources = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
  const written = new Set<string>();
  for (const [file, text] of Object.entries(sources)) {
    if (file.includes(".test.") || file.includes("test.setup")) continue;
    // `action: "X",` and `action: cond ? "X" : "Y",`
    for (const m of text.matchAll(/\baction:\s*([^,\n]+),/g)) {
      for (const lit of m[1].matchAll(/"([A-Z][A-Z_]{3,})"/g)) written.add(lit[1]);
    }
  }

  it("covers every audit action the app writes, in exactly one of the two lists", () => {
    const listed = new Set<string>([...WEBHOOK_EVENTS, ...NOT_WEBHOOK_EVENTS]);
    expect([...written].filter((a) => !listed.has(a)).sort()).toEqual([]);
    expect(WEBHOOK_EVENTS.filter((e) => (NOT_WEBHOOK_EVENTS as readonly string[]).includes(e))).toEqual([]);
  });

  it("lists no event that the app never writes", () => {
    expect([...WEBHOOK_EVENTS, ...NOT_WEBHOOK_EVENTS].filter((e) => !written.has(e)).sort()).toEqual([]);
  });
});

describe("webhooks", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const hook = (a: World["a"], events: string[], url = URL_A) =>
    a.as.ADMIN.mutation(api.integrations.createWebhook, { organizationId: a.orgId, url, events });
  const makeItem = (a: World["a"], name = "Bolts") =>
    a.as.MANAGER.mutation(api.items.createItem, { organizationId: a.orgId, name, quantity: 5 });

  it("rejects event names that nothing sends, and cleans up the ones it accepts", async () => {
    const { t, a } = await seedWorld();
    await expectConvexError(hook(a, ["ITEM_CREATED"]), /Unknown webhook event: ITEM_CREATED/);
    await hook(a, [" create_item ", "CREATE_ITEM", "*"]);
    const [row] = await t.run(async (ctx) => ctx.db.query("webhooks").collect());
    expect(row.events).toEqual(["CREATE_ITEM", "*"]);
  });

  it("sends a signed call when a subscribed event happens", async () => {
    const { t, a } = await seedWorld();
    const { secret } = await hook(a, ["CREATE_ITEM"]);
    const itemId = await makeItem(a);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string; headers: Record<string, string> }];
    expect(url).toBe(URL_A);
    expect(init.headers["X-Stockwell-Event"]).toBe("CREATE_ITEM");
    expect(init.headers["X-StockLedger-Event"]).toBe("CREATE_ITEM"); // legacy name still sent
    const ts = init.headers["X-Stockwell-Timestamp"];
    expect(init.headers["X-StockLedger-Timestamp"]).toBe(ts);
    expect(Math.abs(Number(ts) - Date.now() / 1000)).toBeLessThan(5);
    // the signature covers "<timestamp>.<body>", so an old captured call cannot be replayed with a new timestamp
    expect(init.headers["X-Stockwell-Signature"]).toBe(`sha256=${await hmacHex(secret, `${ts}.${init.body}`)}`);
    expect(init.headers["X-StockLedger-Signature"]).toBe(init.headers["X-Stockwell-Signature"]);
    expect(init.headers["X-Stockwell-Signature"]).not.toBe(`sha256=${await hmacHex(secret, init.body)}`);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ event: "CREATE_ITEM", organizationId: a.orgId, entityType: "item", entityId: itemId });
    expect(body.id).toBeTruthy();
    expect(body.data).toMatchObject({ name: "Bolts" });
  });

  it("does not call a hook for an event it did not ask for, a disabled hook, or another organization's event", async () => {
    const { t, a, b } = await seedWorld();
    await hook(a, ["SHIP_SALES_ORDER"]); // wants something else
    const off = await hook(a, ["CREATE_ITEM"], "https://off.example.com/in");
    await a.as.ADMIN.mutation(api.integrations.toggleWebhook, { id: off.id, enabled: false });
    await makeItem(b, "Other org's item"); // happens in organization B
    await makeItem(a);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("'*' gets business events but never management changes", async () => {
    const { t, a } = await seedWorld();
    await hook(a, [ALL_EVENTS]);
    await makeItem(a);
    // A management change: creating an API key must not be announced.
    await a.as.ADMIN.mutation(api.integrations.createApiKey, { organizationId: a.orgId, name: "ci", scopes: ["items:read"] });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0] as unknown[])[1]).toMatchObject({ headers: { "X-Stockwell-Event": "CREATE_ITEM", "X-StockLedger-Event": "CREATE_ITEM" } });
  });

  it("a receiver that is down does not break the action that caused the event", async () => {
    const { t, a } = await seedWorld();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchMock.mockRejectedValue(new Error("connection refused"));
    await hook(a, ["CREATE_ITEM"]);
    await expect(makeItem(a)).resolves.toBeTruthy();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
