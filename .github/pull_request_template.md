## What and why
<!-- One or two sentences. Link the audit finding, for example "Fixes finding 3 in docs/AUDIT-REPORT.md". -->

## How I checked it
- [ ] `npm run verify` passes locally
- [ ] I added or changed a test that FAILS without this change
- [ ] I tried it in the app (demo mode is fine for UI): `cd frontend && npm run demo`

## Safety checklist
- [ ] Every new Convex function uses `orgQuery` / `orgMutation` (or checks the user and organization itself)
- [ ] Every new table has `organizationId` and a `by_organization` index (or is on the allowlist in `convex/tenancyGuard.test.ts`)
- [ ] No secrets, tokens or real customer data in the diff
- [ ] User-controlled text is escaped where it is shown (HTML, email, CSV)
- [ ] No new unbounded `.collect()` on a table that grows (movements, audit logs, orders)
- [ ] New text uses i18n keys (`npm run i18n:check`)

## Rollout
- [ ] Needs a schema change or backfill? Describe it:
- [ ] Needs a new environment variable? Name it and add it to `.env.example`:
