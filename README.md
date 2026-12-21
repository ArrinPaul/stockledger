# StockLedger

Inventory and warehouse software for small operators. Organizations pick an industry profile and track items, warehouses and bins, allocations, lots and serials, sales and purchase orders, cycle counts and work orders. Every record belongs to one organization, and nobody can see another organization's data.

**Stack:** React 19, Vite, Tailwind 4 (`frontend/`) · Convex backend (`convex/`) · built-in email and password sign-in with short-lived JWTs · Vitest and convex-test for the backend · Playwright for end-to-end tests · a static marketing site (`marketing-site/`).

## What it does

- **Workspace templates and modules.** Start from a ready-made template (industry vocabulary, dashboard and suggested brand colour), then switch whole modules on or off for the organization. A template can be reverted.
- **Gated first-run setup.** A new organization stays on a setup flow (template, modules, branding) until an admin finishes it. Members see a waiting screen that opens by itself when setup is done, and the app opens for everyone anyway after 3 days so an absent admin cannot lock the team out.
- **Dashboard builder.** Admins add, remove, resize, reorder and colour widgets, with undo and redo. Layouts can be exported and imported.
- **Branding.** Logo, brand colour (eight presets or any hex) and default theme per organization, light or dark per person.
- **Announcements.** Admins post a message for everyone or only for managers, with an importance level and an optional expiry. It shows as a banner on each person's dashboard until they dismiss it, and read state is kept per person. Posting and deleting are audit-logged.
- **Alerts and notifications.** The bell shows capacity, low-stock, expiry and overdue alerts, with email delivery when Resend is set.
- **Insights.** Capacity balance, depletion timelines and a six-month demand estimate worked out from your own allocations. This is arithmetic, not an AI model; [METHODOLOGY.md](METHODOLOGY.md) lists every rule and limit.
- **Undo for settings.** Changes to modules, branding and similar settings offer an undo toast.
- **English and Hindi**, including built-in statuses and terms. PDF reports stay English.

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
docs/            Design, tenancy and extension notes
```

Every business table has an `organizationId`, and every function checks it through the helpers in `convex/lib/auth.ts`. People join an organization only by invitation. Roles are `ADMIN`, `MANAGER` and `OPERATOR`. More detail: [docs/TENANCY.md](docs/TENANCY.md), [docs/DESIGN.md](docs/DESIGN.md), [docs/EXTENDING.md](docs/EXTENDING.md), [METHODOLOGY.md](METHODOLOGY.md).

## Contributing and checks

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the branch and pull request flow and what each check does.

## Deploying

Development and production use separate Convex deployments and separate `JWT_PRIVATE_KEY`s.

1. `npx convex deploy`, then set `JWT_PRIVATE_KEY`, `SITE_URL`, `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (and optionally `CONTACT_TO_EMAIL`, `ERROR_ALERT_EMAIL`) on the production deployment. Leave `AUTH_REQUIRE_EMAIL_VERIFICATION` and `AUTH_LOG_LINKS` unset.
2. Open `https://<deployment>.convex.site/.well-known/jwks.json`. It must return a key.
3. Deploy `frontend/` to Vercel with `VITE_CONVEX_URL` set to the production URL. `vercel.json` builds `frontend/` and serves `frontend/dist` as a single-page app. To ship backend and frontend together, add a Convex deploy key to Vercel as `CONVEX_DEPLOY_KEY` and use `npx convex deploy --cmd "npm run build"` as the build command.
4. Build the marketing site against production (`cd marketing-site && python build.py`) and upload `marketing-site/` to a static host.
5. Sign in once. If the "auth setup" screen appears, the key or `SITE_URL` is wrong.

Not covered: uptime monitoring and backups beyond what Convex provides.

## License

MIT. See [LICENSE](LICENSE).
