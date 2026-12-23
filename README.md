<div align="center">

# Stockwell

**Inventory and warehouse software for small operators.**
Pick a template, switch on the modules you need, shape the dashboard, and give every organization its own look. Every record belongs to one organization, and nobody can see another organization's data.

![A tour of Stockwell: dashboard, customize mode, templates, modules, branding, announcements, insights, dark theme and Hindi](docs/img/tour.gif)

<sub>The tour above is made from the screenshots below. Click any image to see it full size.</sub>

</div>

*Formerly called StockLedger. Old links and clones keep working.*

**Stack:** React 19, Vite, Tailwind 4 (`frontend/`) · Convex backend (`convex/`) · built-in email and password sign-in with short-lived JWTs · Vitest and convex-test for the backend · Playwright for end-to-end tests · a static marketing site (`marketing-site/`).

## Contents

[What it does](#what-it-does) · [See it](#see-it) · [Templates](#templates) · [How it fits together](#how-it-fits-together) · [Who can do what](#who-can-do-what) · [Quick start](#quick-start) · [Demo mode](#demo-mode-no-backend) · [Everyday commands](#everyday-commands) · [How changes are checked](#how-changes-are-checked) · [Configuration](#configuration) · [Layout](#layout) · [Deploying](#deploying)

## What it does

| | |
| --- | --- |
| **Operations** | Items, warehouses and bins, allocations, transfers, lots and serials, sales and purchase orders, cycle counts and work orders, with an audit log of every change. |
| **Templates and modules** | Start from a ready-made template, then switch whole modules (lots, sales orders, work orders, cycle counts, insights, webhooks) on or off. A template can be reverted. |
| **First-run setup** | A new organization stays on a five-step setup (name, template, modules, branding, finish) until an admin completes it. Members wait on a screen that opens by itself, and the app opens for everyone after 3 days so an absent admin cannot lock the team out. |
| **Dashboard builder** | Admins add, remove, resize, reorder and colour widgets, with undo and redo. Layouts can be exported and imported. |
| **Branding** | Logo, brand colour (eight presets or any hex) and default theme per organization. Light or dark per person. |
| **Announcements** | Admins post a message for everyone or only managers, with an importance level and an optional expiry. It shows as a dashboard banner and in the bell, and each person dismisses it for themselves. |
| **Reorder and expiry** | One button drafts a purchase order for every low-stock item that has no open order, and an Expiry page lists active lots soonest first with the one to use first for each item. |
| **Stock-take on a phone** | "Count on phone" on an open cycle count opens a big-button screen, one line at a time, with the expected quantity hidden. Each line is saved as you go, so a locked screen loses nothing. |
| **Weekly summary** | Optional Monday email (low stock, lots about to expire, open purchase orders) to the alert address. Off by default, and nothing is sent in a quiet week. Needs `RESEND_API_KEY`. |
| **Item history** | Each item page lists what the audit log recorded for it, newest first. |
| **Alerts** | Capacity, low-stock, expiry and overdue-order alerts in the bell, with email delivery when Resend is set. |
| **Insights** | Capacity balance, depletion timelines and a six-month demand estimate worked out from your own allocations. This is plain arithmetic, not an AI model: [METHODOLOGY.md](METHODOLOGY.md) lists every rule and its limits. |
| **Undo** | Changes to modules, branding and similar settings offer an undo toast. |
| **Languages** | English and Hindi, including the built-in statuses and terms. PDF reports stay English. |
| **Integrations** | API keys and signed webhooks ([docs/WEBHOOKS.md](docs/WEBHOOKS.md)). |

## See it

Everything below comes from [demo mode](#demo-mode-no-backend), so you can reproduce each screen yourself.

[![Dashboard](docs/img/dashboard.jpg)](docs/img/dashboard.jpg)

<details>
<summary><b>Customize the dashboard</b>: drag, resize, colour, undo</summary>

[![Dashboard in customize mode](docs/img/customize.jpg)](docs/img/customize.jpg)

Admins edit the organization default; anyone can preview as another role before saving.
</details>

<details>
<summary><b>Templates and modules</b>: set up a workspace in one step</summary>

[![Template gallery](docs/img/templates.jpg)](docs/img/templates.jpg)
[![Modules](docs/img/modules.jpg)](docs/img/modules.jpg)

Preview shows exactly what a template changes before you apply it.
</details>

<details>
<summary><b>First-run setup</b>: nothing opens until the admin finishes</summary>

[![First-run setup](docs/img/onboarding.jpg)](docs/img/onboarding.jpg)
</details>

<details>
<summary><b>Expiry and first out, and counting on a phone</b></summary>

[![Expiry page](docs/img/expiry.jpg)](docs/img/expiry.jpg)

<img src="docs/img/stock-take.jpg" alt="Stock-take screen on a phone" width="280">

The expiry page lists active lots soonest first and marks the one to use first. The phone screen counts one line at a time with the expected quantity hidden.
</details>

<details>
<summary><b>Branding, announcements and insights</b></summary>

[![Branding](docs/img/branding.jpg)](docs/img/branding.jpg)
[![Announcements](docs/img/announcements.jpg)](docs/img/announcements.jpg)
[![Insights](docs/img/insights.jpg)](docs/img/insights.jpg)
</details>

<details>
<summary><b>Dark theme, Hindi and phones</b></summary>

[![Dark theme](docs/img/dashboard-dark.jpg)](docs/img/dashboard-dark.jpg)
[![Hindi interface](docs/img/hindi.jpg)](docs/img/hindi.jpg)

<img src="docs/img/mobile.jpg" alt="Phone layout" width="280">
</details>

## Templates

| Template | For |
| --- | --- |
| General warehouse | A neutral start for any stock: items, supplies, orders and a balanced dashboard. |
| Agriculture and agribusiness | Crops from planting to storage, silos and cold stores, fertilizer and pesticide supplies. |
| Retail and distribution | Products, customer orders and fast restocking, with open orders front and centre. |
| Manufacturing | Raw materials, work in progress and finished goods, with supply levels and work orders in view. |
| Cold chain and perishables | Temperature-sensitive stock with expiry dates, cold rooms and lot tracking. |
| Pharmacy and clinic | Medicines and consumables with batches, expiry tracking and early low-stock warnings. |
| Restaurant and cloud kitchen | Ingredients with short shelf lives, par levels and waste, with expiry and low stock up front. |
| Spare-parts garage | Parts, consumables and suppliers, with work orders and open orders in view. |
| Construction site store | Materials and tools issued to crews and returned, with a record of who took what. |
| School, lab or office supplies | Simple consumables in one store room: paper, stationery, cleaning and lab supplies. |
| E-commerce seller | Products sold on several channels, with open orders, returns to inspect and a small warehouse. |

Each template sets the names for things, the dashboard, starter categories, units, item fields, alert rules and a suggested brand colour. Templates are data: they live in `convex/lib/templates.ts` (what the server applies) and `frontend/src/config/dashboardTemplates.ts` (widget titles and descriptions).

## How it fits together

```mermaid
flowchart LR
  subgraph Browser
    App["React app<br/>(frontend/)"]
    Demo["Demo mode<br/>fixtures, no backend"]
  end
  subgraph Convex["Convex deployment (convex/)"]
    Auth["Sign-in<br/>JWT sessions"]
    Fn["Queries and mutations<br/>org-scoped wrappers"]
    Http["HTTP routes<br/>/contact, /errors, webhooks"]
    DB[("Tables<br/>every row has organizationId")]
    Jobs["Scheduled jobs<br/>cleanup, alerts, reconcile"]
  end
  Site["Marketing site<br/>(static)"] --> Http
  App --> Auth
  App --> Fn
  Fn --> DB
  Jobs --> DB
  Fn -- "alert emails" --> Resend["Resend"]
  Fn -- "signed events" --> Hooks["Customer webhooks"]
  Demo -. "replaces convex/react" .-> App
```

Every business table has an `organizationId`, and every function checks it through the helpers in `convex/lib/orgFunctions.ts`. People join an organization only by invitation. More detail: [docs/TENANCY.md](docs/TENANCY.md), [docs/DESIGN.md](docs/DESIGN.md), [METHODOLOGY.md](METHODOLOGY.md).

## Who can do what

| Role | Can |
| --- | --- |
| **Admin** | Everything, including settings, templates, modules, branding, dashboard defaults, announcements, members and roles, and API keys and webhooks. |
| **Manager** | Everything an operator can, plus the actions marked manage-only in the code. Sees manager-only announcements. |
| **Operator** | Day-to-day recording of stock, orders and counts. |

Each function states which roles may call it (`convex/lib/orgFunctions.ts`). Custom roles and per-warehouse permissions narrow this further.

Every workspace has the same usage limits (members, warehouses, items, supplies, suppliers, API keys, webhooks, daily emails and API calls), and each person has an hourly limit on saves. All the numbers are in `convex/lib/usageLimits.ts`. Admins see their usage in Settings, Usage and limits.

## Quick start

You need Node 22 and a Convex account.

```bash
npm install                      # installs the root and frontend/ dependencies
npx convex dev                   # creates the dev deployment, writes convex/_generated; leave it running
node scripts/generate-auth-keys.mjs
npx convex env set JWT_PRIVATE_KEY "<printed value>"
npx convex env set SITE_URL http://localhost:5173
npx convex env set AUTH_LOG_LINKS true     # dev only: prints emailed links in the Convex logs
```

Create `frontend/.env.local` containing `VITE_CONVEX_URL=<your deployment URL>`, then:

```bash
cd frontend && npm run dev       # http://localhost:5173
```

For real emails also set `RESEND_API_KEY` and `RESEND_FROM_EMAIL`. If `JWT_PRIVATE_KEY` is missing, sign-in works but Convex rejects the token and the app shows an "auth setup" screen after about 8 seconds.

## Demo mode (no backend)

Demo mode runs the real app against fixture data with a fake signed-in session. Use it to work on screens without a deployment, and it is what the layout tests run against.

```bash
cd frontend && npm run demo      # http://localhost:5190/demo/index.html?path=/items
```

- `?path=/route` opens any page, for example `?path=/settings`.
- `?empty=1` shows a brand-new workspace (empty lists and the get-started checklist).
- Fixtures live in `frontend/demo/fixtures.ts`; unknown queries return empty lists. Most saving does nothing; module switches, finishing setup and announcements are kept in a small in-page store so those screens react.
- Switches in the URL: `?modules=items,reports` (enabled modules), `?brand=C8442B` (brand colour), `?empty=1` (a brand-new empty workspace), `?onboarding=1` (first-run setup not finished), `?signedout=1` (the sign-in screens), `?announce=0` (no announcements posted).
- It is a development tool: it is not part of the production build.

## Everyday commands

| Command | What it does |
| --- | --- |
| `npm run verify` (root) | The full gate: i18n check, palette check, Convex typecheck, lint, `tsc`, production build, all unit tests. Run it before calling a change done. |
| `npm test` (root) | Backend and helper tests (Vitest). |
| `npm run test:demo` (`frontend/`) | Layout and interaction tests against demo mode: every page in light and dark, on desktop and a phone. Also runs in CI. |
| `npm run test:e2e` (`frontend/`) | Tests against a real deployment. They need `E2E_TEST_EMAIL` and `E2E_TEST_PASSWORD` in `frontend/.env.local`. |
| `npm run palette` (root) | Writes `design/palette.json` into the app and marketing-site stylesheets. |
| `node scripts/check-i18n.mjs --list` | Lists UI strings that are not translated yet. |

**Colours** come from one file, `design/palette.json`. Edit it, run `npm run palette`, commit. `verify` fails if the app and the marketing site drift from it.

**Translations** live in `frontend/src/i18n/locales/` (`en.ts`, `hi.ts`). The i18n check fails on new hardcoded text in components, attributes and constants. A few data tables (industry vocabulary, PDF titles, dashboard templates) are held by a baseline in `frontend/i18n-baseline.json` and can only shrink.

## Marketing site

`marketing-site/` is plain HTML generated by `cd marketing-site && python build.py` (edit `build.py` and `site.css`, not the `.html` files). Serve it from any static host. The contact form posts to your Convex deployment (`/contact`); the build reads the URL from `frontend/.env.local`, or set `CONTACT_ENDPOINT` to override it.

## How changes are checked

Nothing goes straight to `master`: every change is a branch, a pull request and green checks. [CONTRIBUTING.md](CONTRIBUTING.md) has the full flow.

```mermaid
flowchart LR
  S["Safety checks<br/>secrets, dependencies"] --> V["verify<br/>types, lint, i18n, palette,<br/>tests, build"]
  V --> D["Browser tests (demo mode)<br/>every page, light and dark,<br/>desktop and phone"]
  V --> C["CodeQL"]
  V -.-> B["Backend browser tests<br/>(advisory)"]
  D --> G{{"CI gate"}}
  C --> G
  G --> M["Merge to master"]
  G --> R{{"On request: your approval"}}
  R --> DB["Deploy backend (Convex)"]
  DB --> DF["Deploy frontend (Vercel)"]
```


## Configuration

Set deployment variables with `npx convex env set NAME value` (they are per deployment). No real values belong in the repository; `.env.example` and `frontend/.env.example` list the names.

| Name | Where | Needed | Purpose |
| --- | --- | --- | --- |
| `JWT_PRIVATE_KEY` | Convex | Yes | Signs access tokens. Use a different key for production. |
| `SITE_URL` | Convex | Production | App origin, used in emailed links and to limit who may read error-report replies. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Convex | For email | Verification, reset, invite, alert, contact and error emails. |
| `CONTACT_TO_EMAIL` | Convex | Optional | Where marketing-site messages are emailed (they are always stored). |
| `CONTACT_ALLOWED_ORIGIN` | Convex | Optional | Marketing site origin allowed to post to `/contact`. |
| `ERROR_ALERT_EMAIL` | Convex | Optional | Where new error reports are emailed. Falls back to `CONTACT_TO_EMAIL`. |
| `AUTH_REQUIRE_EMAIL_VERIFICATION` | Convex | Dev only | Set to `false` to skip verification. Never on production. |
| `AUTH_LOG_LINKS` | Convex | Dev only | `true` prints emailed links in the Convex logs. |
| `VITE_CONVEX_URL` | `frontend/.env.local` | Yes | Deployment URL used by the app. |

## Error reporting

In production the browser sends uncaught errors, failed renders and rejected promises to `POST /errors` on your Convex site. Each report holds the message, stack, page path, browser and app version; it holds no user, organization or form data and drops the query string. Repeats are counted, not duplicated, and each distinct error is emailed at most every six hours (when `ERROR_ALERT_EMAIL` and Resend are set). Reports are always stored in the `errorReports` table and deleted after 30 days. Server-side failures are in the Convex dashboard logs.

## Layout

```
convex/          Backend: schema, functions, auth, HTTP routes, tests
frontend/src/    The app (pages/, components/, contexts/, hooks/, i18n/)
frontend/demo/   Demo mode (dev only)
frontend/e2e*/   Playwright tests (e2e = real deployment, e2e-demo = demo mode)
marketing-site/  Public site, generated by build.py
design/          palette.json, the shared colours
scripts/         i18n check, palette sync, auth key generator
docs/            Design, tenancy, webhooks and extension notes, plus docs/img (README images)
```

## Deploying

Production releases are the last two stages of the same CI run, started by hand and gated by every check before them: see [docs/RELEASING.md](docs/RELEASING.md) for the pipeline and the one-time GitHub and Vercel setup.

Development and production use separate Convex deployments and separate `JWT_PRIVATE_KEY`s.

1. `npx convex deploy`, then set `JWT_PRIVATE_KEY`, `SITE_URL`, `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (and optionally `CONTACT_TO_EMAIL`, `ERROR_ALERT_EMAIL`) on the production deployment. Leave `AUTH_REQUIRE_EMAIL_VERIFICATION` and `AUTH_LOG_LINKS` unset.
2. Open `https://<deployment>.convex.site/.well-known/jwks.json`. It must return a key.
3. Deploy `frontend/` to Vercel with `VITE_CONVEX_URL` set to the production URL. `vercel.json` builds `frontend/` and serves `frontend/dist` as a single-page app. The release pipeline does this for you after the backend deploy (see [docs/RELEASING.md](docs/RELEASING.md)); turn off Vercel's own Git deployments for the production branch when you use it.
4. Build the marketing site against production (`cd marketing-site && python build.py`) and upload `marketing-site/` to a static host.
5. Sign in once. If the "auth setup" screen appears, the key or `SITE_URL` is wrong.

Not covered: uptime monitoring and backups beyond what Convex provides.

## License

MIT. See [LICENSE](LICENSE).
