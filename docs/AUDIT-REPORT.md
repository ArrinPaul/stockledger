# Stockwell audit report

*Written before the project was renamed from StockLedger; the findings are unchanged.*

Date: 2026-12-20. Branch: `audit/full-repo-report`. This report changes no code.

**What this repo does:** Stockwell is a multi-tenant inventory and warehouse app. Each customer is an
"organization". Staff sign in, manage warehouses, items, supplies, lots, orders and stock counts.
The backend is Convex (`convex/`), the app is React (`frontend/`), plus a static marketing site.
**Load I assumed:** small and mid-size companies, 5 to 50 users each, thousands of items and movement rows
per organization, and a public internet that includes people who try to abuse sign-up and forms.

How this was done: I read the auth system, the tenant and role checks, the HTTP routes, API keys, invites,
webhooks, and the stock logic (allocations, transfers, sales orders, work orders, cycle counts), plus the
frontend token handling, CI and deploy config. Findings 3 and 4 were **reproduced by running them** in a
temporary test (deleted afterwards). The rest come from reading the code and tracing a concrete case.

## Progress (updated after every phase)

Last update: 2026-12-21. Everything in this report is merged into `master` (PRs #1 to #30), CI is green, and nothing is deployed. Full check: 57 files, 652 tests. A second, line-by-line audit is in the last section.

| Phase | Days | Status | What happened |
|---|---|---|---|
| 0. Housekeeping | 1 | DONE | Unused files and dead code removed (branch `chore/cleanup`). The `orchids-sync` remote is removed. WAITING ON YOU: rotate the token in Orchids, because it was exposed in plain text. |
| 1. CI/CD and PR checks | 2-3 | DONE | Branch `ci/pipeline`: CI gate, dependency and secret scans, CodeQL, gated deploy, PR template, code owners. WAITING ON YOU: turn on branch protection (steps in `CONTRIBUTING.md`). Not yet run on GitHub. |
| 2. Stock-logic bugs | 4-8 | DONE | Branch `fix/stock-logic`: six findings fixed. 16 new tests failed before the fix and pass now. Full check: 37 test files, 572 tests, all green. Not tried on a real Convex deployment. |
| 3. Security | 9-13 | DONE, with gaps | Branch `fix/security`: findings 2, 5, 8, 9, 12 (patterns), 13, 14, 17, 18 and 19 (addresses and timeout) fixed with tests. Still open: 10 (sign-up flooding, spoofable address header, cleanup batches), the unique-field scan in 12, and unpaged API plus key expiry in 19. These move to Phase 4. |
| 4. Scale and cleanup | 14-16 | DONE (gap-fix branch `fix/gaps` adds more) | Branch `fix/scale`: reservation check no longer reads every sales line ever made (11, partly); unique-field check stops at the first match (12, partly); 9 new tests for purchase orders and lots; probing the untested modules found 4 new bugs (21 to 24), now fixed. Still open: the other unbounded reads in reports, alerts, export and AI cache (11), finding 10, API paging and key expiry (19). 12 files still have no tests (listed below). |
| 5. UI, UX, landing page | 17-21 | STARTED, small | Branch `feat/ui-rework`: sidebar list now has a thin themed scrollbar, a fade where items continue, and tighter spacing on short windows (checked in Chrome, light and dark). The landing page was redesigned earlier and not touched again. Second UI pass (`feat/ui-rework-2`): in light mode the accent text colour was identical to the error colour, so every link, label and highlight that used it looked like an error (for example "1 linked" on the items page); it is now amber-brown with contrast 5.98 to 1 on its tinted background. All 15 desktop pages and the main pages at phone width (390px) were checked in Chrome. Phone fixes: stat cards on items, warehouses and reports show two per row instead of one tall card each, and AI insight cards no longer squeeze their text into a one-word column. Not fixed: the red "Deallocate" button on every allocation row is loud for a routine action (left as is, your call). Final full re-audit NOT STARTED. |

| Finding | Status |
|---|---|
| 1 Leaked token in git config | Remote removed (DONE). Token rotation WAITING ON YOU, only the Orchids account owner can do it |
| 2 Account pre-hijack | DONE |
| 3 Supplies return too much after transfer or shipment | DONE |
| 4 Cycle count approval breaks totals | DONE |
| 5 Invitation email HTML | DONE |
| 6 Shipping recalled or expired lots | DONE |
| 7 Transfers lose lot, batch, expiry | DONE |
| 8 Organization deletion | DONE |
| 9 Shared invite-preview limit | DONE |
| 10 Sign-up and form flooding, header trust, cleanup batches | DONE for header trust (last address is used) and cleanup (indexed, repeats until empty). DECISION, not changed: no global sign-up or error-report cap, because anyone could use one to block everybody else; per-email limits stay |
| 12 Custom-field patterns | DONE for patterns; the unique-field check now stops at the first match but is still linear (a value lookup table is the real fix, NOT STARTED) |
| 13 CSV formulas | DONE |
| 14 Page security policy | DONE |
| 17 Warehouse restrictions | DONE |
| 18 Removing a member | DONE |
| 19 Webhooks and API keys | DONE: addresses, redirects, timeout, key expiry (default 1 year), known scopes only, items list paged. Also fixed: the dashboard default scope `movements:read` could never read movements. Keys made before this have no expiry |
| 11 Unbounded reads | Fixed for reservations, audit log lists, stock movement lists, retention purge (batched). NOT fixed: reports and AI cache read whole current-state tables; fine up to tens of thousands of rows, needs stored totals beyond that |
| 25 A supplier on an open purchase order could be deleted | DONE (new) |
| 26 Two bins with the same code in one warehouse | DONE (new) |
| 15 Duplicate order numbers, over-reserving | DONE |
| 16 Work-order cancel | DONE |
| 20 Dead code | DONE |
| 21 A bin holding stock could be deleted (stock pointed at a missing bin) | DONE (new) |
| 22 A warehouse with a transfer in transit could be deleted (stock stuck) | DONE (new) |
| 23 An item on an open sales order, transfer or work order could be deleted | DONE (new) |
| 24 A resource on an open purchase order could be deleted | DONE (new) |

Files still without their own tests: alerts, crons, http (routes), organizations, rateLimiting, resourceTracking, seed, stockMovements. Suppliers, units, categories, saved views, bins, resources, items, warehouses, purchase orders and lots now have tests.

## Must fix

1. **A deploy token sits in your git config** (`.git/config`, remote `orchids-sync`)
   - **What this is:** A second git remote that points at orchids.code.storage.
   - **Problem:** Its URL has an access token inside it. Anyone who reads that file, a backup, or a shell history can push to that remote.
   - **Fix:** Run `git remote remove orchids-sync`, then revoke and rotate that token in the Orchids account.
   - **If we skip it:** Your source code can be read or overwritten by whoever finds the token.

2. **Someone can pre-register your email and own your account** (`convex/authApi.ts:104-109`)
   - **What this is:** Sign-up for an email that already exists but is not verified just sends that address a new verify link.
   - **Problem:** An attacker signs up as `victim@company.com` with the attacker's password and never verifies. The victim later signs up, gets a verify link, clicks it, and the account becomes verified, but still with the attacker's password. The attacker can now sign in to the victim's workspace.
   - **Fix:** When the existing account is unverified, replace its password hash with the new sign-up's password (and drop its old sessions and tokens) before sending the link.
   - **If we skip it:** Account takeover that needs no hacking, only timing.

3. **Transfer, then deallocate, creates stock out of nothing** (`convex/transfers.ts:87-100` with `convex/allocations.ts:218-226`) — reproduced
   - **What this is:** Allocating an item uses up supplies (for example steel) and records exactly how much. Deallocating gives that amount back.
   - **Problem:** A transfer shrinks the allocation but leaves the usage record at the full amount. I allocated 100 units (100 steel used), transferred 60, then deallocated the remaining 40. Steel went back to 1000 (should be 940). 60 units appeared from nothing. Shipping a sales order deletes allocations the same way.
   - **Fix:** When an allocation is reduced or deleted by a transfer or a shipment, scale its `resourceUsageHistory` rows by the same fraction (or move them to the new allocation).
   - **If we skip it:** Supply stock drifts upward with every transfer. Reorder alerts and valuation are wrong.

4. **Approving a cycle count makes the books disagree with themselves** (`convex/cycleCounts.ts:177-188`) — reproduced
   - **What this is:** A cycle count compares what the warehouse holds with what staff counted, then fixes the difference.
   - **Problem:** The expected number comes from that warehouse's allocations, but approval changes the item's total `quantity` and leaves the allocations alone. I counted 90 of 100: item quantity became 90, allocations stayed 100, so "unallocated" is -10. The next count in that warehouse shows the same shortage again.
   - **Fix:** On approval, change the allocations in that warehouse by the variance (delete or reduce on a shortage, add on a surplus), then change the item total by the same amount.
   - **If we skip it:** Every count with a difference corrupts item totals, and the same difference comes back each time.

5. **Invitation emails can carry an attacker's HTML** (`convex/authEmail.ts:30,46`)
   - **What this is:** The app emails invitations from your own sender address.
   - **Problem:** The inviter's name (set at sign-up) and the organization name go into the email HTML without escaping. A throwaway account can name itself with a link, invite any address, and the phishing mail arrives from your real domain. Any verified account can send 30 per hour.
   - **Fix:** HTML-escape `intro`, `organizationName` and `inviterName` before building the HTML (a five-line helper).
   - **If we skip it:** Your domain gets used for phishing and gets blocked by mail providers.

6. **Shipping can send expired, recalled or on-hold stock** (`convex/salesOrders.ts:305-313`)
   - **What this is:** Shipping an order line without a chosen lot takes stock "oldest expiry first".
   - **Problem:** It ignores the lot's status. Lots marked QA hold, recalled or expired are picked first, because their expiry date is the earliest. The check for lot status exists only in allocate.
   - **Fix:** Skip allocations whose lot is not `ACTIVE`, or whose `expiresAt` is in the past, before sorting.
   - **If we skip it:** A recalled batch ships to a customer.

7. **Transfers lose lot, batch and expiry** (`convex/transfers.ts:191-199, 266-273`)
   - **What this is:** A transfer moves stock between warehouses by deleting the old allocation and creating a new one.
   - **Problem:** The new allocation has no `lotId`, `batchNumber` or `expiresAt`. After one transfer the stock cannot be traced to a lot, expiry alerts stop, and a recall lookup misses it.
   - **Fix:** Store lot, batch and expiry on the transfer when it is created, and copy them onto the allocation when received or cancelled. Split by lot when the source has several.
   - **If we skip it:** Traceability (a main selling point) breaks on the first transfer.

8. **"Delete my organization" does not delete everything and cannot finish for a real company** (`convex/governance.ts:176-251`)
   - **What this is:** An admin-only GDPR deletion that wipes the organization.
   - **Problem:** It leaves 5 tables behind: `orgInvites` (holds invitee emails), `itemResources`, `aiCache`, `dashboardLayouts`, `savedViews`. It also runs as one transaction, so past roughly 16,000 rows Convex stops it and nothing is deleted. It asks only for the organization name, so a stolen session can erase a company.
   - **Fix:** Add the missing tables, delete in batches with a scheduled follow-up function, and require the admin's password again.
   - **If we skip it:** Deletion requests are not really honoured, and one hijacked session can wipe a customer.

## Should fix

9. **Anyone can block invitation previews for everyone** (`convex/invites.ts:71`)
   - **What this is:** A rate limit on the invite-preview step.
   - **Problem:** It uses one shared bucket, `invite-preview`, 120 per hour for all callers. Sending 120 junk tokens makes every real invitee see "too many attempts". This is the same flaw I removed from the verify and reset steps earlier.
   - **Fix:** Delete the limit (tokens are 32 random bytes and cannot be guessed), or key it per caller.
   - **If we skip it:** A cheap script can stop all new team members from joining.

10. **Sign-up and public forms are easy to flood** (`convex/rateLimiting.ts:40`, `convex/authInternal.ts:324`, `convex/http.ts:118,174`)
    - **What this is:** Rate limits and cleanup jobs for abuse.
    - **Problem:** Limits are per email, so a script with unlimited new emails creates unlimited accounts, organizations and rate-limit rows. The cleanup jobs delete only 500 rows per run (every hour or 6 hours), so the tables grow without bound. The IP limits on `/contact` and `/errors` trust the first `x-forwarded-for` value, which a caller can fake. A global cap of 600 error reports per hour lets anyone starve real reports.
    - **Fix:** Add a bot check (Turnstile or similar) on sign-up. Loop the cleanup until a batch comes back empty. Use the last proxy hop (or Convex's real IP header) for IP limits.
    - **If we skip it:** Database bloat, a bill, and real error reports dropped.

11. **Many screens read whole tables** (about 150 `.collect()` calls; for example `convex/salesOrders.ts:34-37`, `convex/governance.ts:51-139`, `convex/allocations.ts:296`)
    - **What this is:** Lists, reports and the data export read every row of a table in one go.
    - **Problem:** Convex stops a function at about 16,000 documents or 8 MB. A stock-movement or audit table passes that in months. Reserving a sales order line also reads every order line of the organization, once per line. Export and reports then fail with an error, not slowly.
    - **Fix:** Page the lists (`.paginate`), cap reports with a date range, and give reservation a per-item index instead of scanning all lines.
    - **If we skip it:** Reports, export and orders stop working for the biggest (best-paying) customers first.

12. **A custom-field pattern can freeze writes, and "unique" scans the whole table** (`convex/customFields.ts:189, 317, 394, 209-221`)
    - **What this is:** Admins define fields with an optional regular-expression format and a "must be unique" option.
    - **Problem:** The pattern is only checked for syntax, then run on every save. A pattern like `(a+)+$` hangs on a short input and stalls that organization's writes. The unique check reads every row of the table on every save.
    - **Fix:** Limit the pattern length and refuse nested repeats (or drop regex and offer fixed formats). Check uniqueness through an index on the field value.
    - **If we skip it:** One bad field setting can lock the creating and editing of items.

13. **Excel formulas in exported CSV files** (`frontend/src/utils/exportUtils.ts:1-4`)
    - **What this is:** Every "Export CSV" button.
    - **Problem:** A cell that starts with `=`, `+`, `-` or `@` runs as a formula when opened in Excel. A member names an item `=HYPERLINK("http://evil",...)`; the admin exports and opens it.
    - **Fix:** If a cell starts with one of those four characters, put a single quote in front of it.
    - **If we skip it:** A low-role user can attack the admin's computer through a report.

14. **The security policy allows inline scripts, yet sign-in tokens sit in localStorage** (`vercel.json`, `frontend/src/auth/authClient.ts:4-7`)
    - **What this is:** The browser rules that stop injected code, and the place sign-in tokens are kept.
    - **Problem:** The code comment says "keep the CSP strict", but the policy has `script-src 'self' 'unsafe-inline'`. Any injected script can read the refresh token and sign in as the user for 30 days.
    - **Fix:** Remove `'unsafe-inline'` from `script-src` (move any inline script, such as the theme setup in `index.html`, into a file or give it a hash). Check the build still loads.
    - **If we skip it:** One XSS bug anywhere becomes a full account takeover.

15. **Sales orders can share a number, and one order can over-reserve** (`convex/salesOrders.ts:98-100, 187-209`)
    - **What this is:** Creating and reserving a sales order (work orders and purchase orders work the same way).
    - **Problem:** The order number is never checked for duplicates. When reserving, each line is checked alone. With 10 in stock, an order with two lines of 8 of the same item passes, and shipping then fails halfway.
    - **Fix:** Add a unique check on `(organizationId, orderNumber)`. When reserving, add up the lines for the same item and warehouse before comparing.
    - **If we skip it:** Two orders look identical on paperwork, and stuck orders appear at shipping.

16. **Cancelling a work order gives back the wrong supplies** (`convex/workOrders.ts:291-307`)
    - **What this is:** Cancelling an order that was already started returns the parts it used.
    - **Problem:** It recalculates from today's bill of materials, not from what was taken at start. If the recipe was edited in between, the wrong amount returns.
    - **Fix:** Record the quantities consumed at start (as allocations do) and return exactly those.
    - **If we skip it:** Supply stock drifts after any recipe change.

17. **Warehouse restrictions are not applied everywhere** (`convex/transfers.ts:245-256, 316-323`, `convex/allocations.ts:382-393`)
    - **What this is:** Admins can limit a user to certain warehouses.
    - **Problem:** Cancelling a transfer does not check write access to the source warehouse, and the transfer list and the allocation totals ignore the restriction. A restricted user sees and changes things in warehouses they were kept out of.
    - **Fix:** Call `ctx.requireWarehouse` in `cancelTransfer` and filter `listTransfers` and the summary with `canAccessWarehouse`.
    - **If we skip it:** The warehouse-permission feature gives a false sense of safety.

18. **Removing a team member deletes their whole account** (`convex/users.ts:59-72`)
    - **What this is:** The "remove user" button on the Team page.
    - **Problem:** It deletes the user row for good, not just the membership. People can be invited in from their own workspace, so an admin of one organization can erase someone's entire account. Their sessions, tokens and warehouse permissions stay behind as orphans, and audit entries point to nobody.
    - **Fix:** Remove them from the organization (or mark them disabled) and revoke their sessions. Delete the account only from the user's own settings.
    - **If we skip it:** Accidental or abusive loss of accounts and history.

19. **Webhooks and the public API trust too much** (`convex/integrations.ts:102-110, 123-138, 246-272`)
    - **What this is:** Admins can add webhook URLs and API keys for outside tools.
    - **Problem:** Any https address is accepted, including internal or metadata addresses (server-side request forgery). Webhooks are sent one after another with no time limit and no retry, so one slow endpoint delays the rest. The item list endpoint returns every item at once with no paging, and keys never expire or count their use.
    - **Fix:** Block private and loopback addresses, add `AbortSignal.timeout(5000)`, send in parallel, add paging (`?cursor=`) to the API, and record `lastUsedAt` on keys.
    - **If we skip it:** Probing of internal addresses, lost webhook events, and an API that breaks on big catalogs.

20. **Dead code that should go** (`convex/organizations.ts:10-26, 166-187`, `frontend/src/utils/offlineQueue.ts`)
    - **What this is:** Code that nothing can reach.
    - **Problem:** `deleteOrganization` can never succeed (the caller is always still a member, so "has users" always fails). `createOrganization` makes organizations nobody can use or delete. The offline queue has a flush function but nothing ever adds to it, so the offline banner checks an always-empty list.
    - **Fix:** Delete the three pieces and their i18n and test references.
    - **If we skip it:** Orphan rows pile up, and readers assume features exist that do not.

Lean: about -120 lines, -0 dependencies possible.

## Smaller items left out (8)

Account lockout lets anyone lock a known email for 15 minutes. Password-reset requests take longer for real emails than for unknown ones (timing leak). Item and organization settings accept unchecked values (`timezone`, `notificationEmail`, `expiresAt`, `NaN`). Float quantities can drift warehouse `usedCapacity` until the nightly fix. The service worker caches every static response and never prunes. The CI file has no dependency scan, no code scan and no deploy gate. `vercel.json` exists twice with two output paths. Your shell has `NODE_TLS_REJECT_UNAUTHORIZED=0` set, which switches off certificate checks for every Node program on that machine.

## Verdict

Fix 1 now (token), then 2, 3, 4, 5 and 8. They are the ones that lose accounts, money or data. 6 and 7 come next for the recall story.

## Not checked

Frontend pages line by line (only auth, storage, export, CSP and shared hooks); `convex/reports.ts`, `aiCache.ts`, `alerts.ts` email sending, `imports.ts`, `resourceTracking.ts` (no tests at all), `purchaseOrders.ts`, `lots.ts`, `suppliers.ts`, `notifications.ts`, `dashboardLayouts.ts`; the marketing site; how the live Convex deployment is configured; the real sign-in flow on a deployed backend (your step 2). I did not run load tests.

## Second audit (2026-12-20 and 21)

A line-by-line pass over auth, tenancy, features, scheduled jobs, the frontend and CI. Each fix has a test that fails on the old code.

| Area | Found | Result |
|---|---|---|
| Sign-in | The reply showed which emails have accounts; rate-limit cleanup never finished | Fixed (#10) |
| Access | An admin could delete another organization's warehouse restriction; permission changes not all logged; the data export could not run past about 16,000 documents; deleting a custom role left dangling references | Fixed (#11) |
| Webhooks | Saved but never sent; event names were free text | Now sent, signed, business events only (#12), signature covers a timestamp, see `docs/WEBHOOKS.md` |
| CSV export | Six pages skipped the spreadsheet-formula protection | Fixed, with a test that fails if a page builds CSV by hand (#12) |
| Daily jobs | Three read a whole table in one run | Paged, each schedules its next page (#13) |
| CSV import | Files over 200 rows failed completely | Sent in batches of 200 (#13) |
| Custom roles | Labels only, enforced nothing | Removed |
| Email alerts, export, delete organization | Backend existed, no screen, no sending | Built (Settings) |
| CI | Checks ran side by side; CodeQL failed on test files; gate failed on pushes | Three stages, each waits for the one before; CodeQL ignores tests; fixed |
| Dependencies | 13 Dependabot PRs | 10 merged, 3 closed with reasons (Vite 8 needed; Node 26 types) |
| Dead code | 8 backend functions with no caller | Removed |

Still open: reports and the AI cache aggregate whole tables (needs stored totals or Convex's aggregate component, a design change to test against a live deployment); API keys made before expiry existed never expire; webhooks have no retry; 30 more backend functions look unused but are used by tests or wait for a screen; eight modules without tests (alerts, http routes, organizations, rateLimiting, resourceTracking, seed, stockMovements, plus the scheduled jobs only partly).

Needs the owner: rotate the Orchids token, set `CONVEX_DEPLOY_KEY` and the `production` environment, set `RESEND_API_KEY` and `RESEND_FROM_EMAIL`, run `npx convex dev` once and compare `convex/_generated/api.d.ts`, then re-enable automatic deploys in `deploy.yml`.
