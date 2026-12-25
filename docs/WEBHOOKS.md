# Webhooks

Settings, API and webhooks, creates a webhook: an HTTPS address (`http://localhost` also works, for development) and the events it wants (or `*` for all).
Events are the names of business actions, for example `CREATE_ITEM`, `ALLOCATION_CREATED`, `SHIP_SALES_ORDER`.
The full list is `WEBHOOK_EVENTS` in `convex/lib/webhookEvents.ts`. Management and security actions
(API keys, roles, permissions, settings) are never sent.

## What a call looks like

`POST` with a JSON body:

```json
{ "id": "…", "event": "CREATE_ITEM", "occurredAt": 1766000000000, "organizationId": "…",
  "entityType": "item", "entityId": "…", "data": { "name": "Bolts" } }
```

Headers: `X-Stockwell-Event`, `X-Stockwell-Timestamp` (seconds), `X-Stockwell-Signature`.

The same three are also sent under their old names (`X-StockLedger-Event`, `X-StockLedger-Timestamp`, `X-StockLedger-Signature`) so receivers written before the rename keep working. Switch to the new names; the old ones will be dropped in a later release.

## Check the signature

The signature is `sha256=` plus the hex HMAC-SHA256 of `"<timestamp>.<raw body>"`, keyed with the webhook's
secret (shown once when it was created). Refuse the call if the signature does not match, or if the
timestamp is more than five minutes old; the second check stops a captured call being replayed.

```js
const expected = "sha256=" + crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
const fresh = Math.abs(Date.now() / 1000 - Number(timestamp)) < 300;
const ok = fresh && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
```

Calls are sent once, with an 8 second limit, and redirects are not followed. A failed delivery is written
to the Convex log; there is no retry yet.
