# Releasing to production

A release is something you start by hand, after the tests have passed. Nothing deploys by itself.

## How a release runs

Open **Actions, Release to production, Run workflow**, choose branch `master`.

```mermaid
flowchart LR
  A["1. Tests are green<br/>CI succeeded on this exact commit"] --> B["2. Re-check<br/>npm run verify on this commit"]
  B --> C{{"3. Your approval<br/>production environment"}}
  C --> D["4. Deploy Convex"]
  D --> E["Smoke test<br/>sign-in keys are published"]
```

Each stage starts only when the one before it passed, and any red stage stops the release before anything is deployed.

| Stage | What it checks | Stops the release when |
| --- | --- | --- |
| 1. Tests are green | The run is on `master`, and the **CI** workflow has a successful run for this exact commit. | You started it from another branch, or CI on that commit is red, still running, or missing. |
| 2. Re-check | `npm run verify`: i18n, palette, types, lint, build and every unit and backend test. | Anything fails. |
| 3. Approval | GitHub pauses until a required reviewer approves the `production` environment. | Nobody approves, or you reject. |
| 4. Deploy and smoke test | `npx convex deploy`, then it fetches `/.well-known/jwks.json` from the live deployment and expects the published keys. | The key is missing, the deploy fails, or the keys are not served. |

CI already runs the browser tests (demo mode) and the security scans on every pull request and on every push to `master`, and stage 1 refuses to continue unless that run passed.

## One-time setup (yours, in GitHub)

1. **Settings, Environments, New environment** named `production`. Tick **Required reviewers** and add yourself.
2. In that environment add the **secret** `CONVEX_DEPLOY_KEY` (Convex dashboard, the production deployment, Settings, Deploy keys).
3. In that environment add the **variable** `CONVEX_SITE_URL`, for example `https://your-deployment.convex.site`. Without it the smoke test is skipped with a warning.
4. On the **production Convex deployment** set `JWT_PRIVATE_KEY`, `SITE_URL`, `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (see the README, Configuration). Use a different `JWT_PRIVATE_KEY` from development. Leave `AUTH_REQUIRE_EMAIL_VERIFICATION` and `AUTH_LOG_LINKS` unset.
5. In **Vercel**, set `VITE_CONVEX_URL` to the production URL and Production Branch to `master`.

## Order of a release

1. Merge to `master` and wait for the **CI** run on that merge commit to go green.
2. Run **Release to production**. Approve it when it pauses.
3. Wait for the Vercel deployment of the same commit to finish. Vercel deploys on every push to `master` by itself, so the frontend can be live a little before the backend is. A release adds tables and fields in a backwards-compatible way, so that is safe, but do not announce it until both are done.
4. Sign in once on production. If the **auth setup** screen appears, `JWT_PRIVATE_KEY` or `SITE_URL` is wrong.

## If a release goes wrong

- The stages stop on the first failure, and Convex deploys are not partial: a failed deploy leaves the previous version running.
- To go back, revert the commit on `master`, wait for CI, and run the release again.
- Convex does not undo data changes. Releases here only add fields and tables, so reverting code does not need a data rollback.
