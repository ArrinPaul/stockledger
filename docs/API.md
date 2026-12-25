# API

A small read-only API for other systems of your company, such as an ERP. Create a key in Settings, API and webhooks.
The key is shown once. Use it from a server, never from a web page: anyone who sees it can read your stock.

Address: `https://<your Convex deployment>.convex.site`

| Address | Scope | Gives |
|---|---|---|
| `GET /api/v1/items` | `items:read` | `{ items, nextCursor }` |
| `GET /api/v1/stock-movements` | `movements:read` | `{ movements, nextCursor }`, newest first |

    curl -H "Authorization: Bearer sl_..." "https://<deployment>.convex.site/api/v1/items?limit=50"

- `limit`: 1 to 200. Without it you get 100 items or 200 movements.
- `cursor`: the `nextCursor` of the previous page. Go on until `nextCursor` is `null`; a page can be shorter than `limit`.

| Answer | Meaning |
|---|---|
| 400 | `limit` or `cursor` is wrong |
| 401 | No key, or the key is unknown, revoked or expired |
| 403 | The key does not have the scope |
| 429 | The workspace used its calls for today. `Retry-After` gives the seconds to wait |

Errors are `{ "error": "..." }`. To be told about changes instead of asking, see [WEBHOOKS.md](WEBHOOKS.md).
