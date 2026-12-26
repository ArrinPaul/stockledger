# Releasing to production

There is one pipeline, `ci.yml`. The checks run on every pull request and every push. The two deploy stages sit at the end of the same run, and they start only when you ask.

```mermaid
flowchart LR
  A["Safety checks<br/>secrets, vulnerable and new dependencies"] --> B["verify<br/>types, lint, i18n, palette,<br/>tests, build"]
  B --> C["Browser tests (demo)<br/>CodeQL scan"]
  B --> E["Browser tests against a backend<br/>(advisory)"]
  C --> G{{"CI gate"}}
  G --> H{{"Your approval<br/>production environment"}}
  H --> I["Deploy backend<br/>Convex + smoke test"]
  I --> J["Deploy frontend<br/>Vercel + smoke test"]
```

On a pull request or an ordinary push the last three boxes show as skipped. Nothing is ever deployed by a push.

## How to release

1. Merge to `master` and wait for the **CI** run on that commit to go green.
2. **Actions, CI, Run workflow**, branch `master`, tick **Deploy to production after the checks pass**, Run.
3. The run repeats every check on that commit. When the gate is green it pauses and asks for your approval of the `production` environment. Approve it.
4. **Deploy backend (Convex)** runs `npx convex deploy`, then fetches `/.well-known/jwks.json` from the live deployment and expects the published keys.
5. **Deploy frontend (Vercel)** starts only after the backend succeeded, so the new screens are never live before the functions they call. It builds the production site, deploys it and checks that it answers.
6. Sign in once on production. If the **auth setup** screen appears, `JWT_PRIVATE_KEY` or `SITE_URL` is wrong.

Any red stage stops everything after it. A failed Convex deploy leaves the previous version running.

## One-time setup (yours, in GitHub and Vercel)

1. **Settings, Environments**: open `Production` (it already exists, made by Vercel; the name is not case sensitive). Tick **Required reviewers** and add yourself **before** adding any secret. Without a reviewer a release does not stop to ask you.
2. In that environment add these **secrets**:
   - `CONVEX_DEPLOY_KEY` (Convex dashboard, the production deployment, Settings, Deploy keys).
   - `VERCEL_TOKEN` (Vercel, Account Settings, Tokens), `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` (both are in `.vercel/project.json` after running `npx vercel link` once in the repo, or in the project settings).
3. In that environment add the **variable** `CONVEX_SITE_URL`, for example `https://your-deployment.convex.site`. Without it the backend smoke test is skipped with a warning.
4. In **Vercel**, set `VITE_CONVEX_URL` to the production Convex URL for the Production environment. Then turn **off** automatic Git deployments for the production branch (Project, Settings, Git, Ignored Build Step set to `exit 0`, or disconnect Production Branch), because this pipeline now does that deploy. Left on, Vercel would deploy on every push to `master` ahead of the backend.
5. On the **production Convex deployment** set `JWT_PRIVATE_KEY`, `SITE_URL`, `RESEND_API_KEY` and `RESEND_FROM_EMAIL` (see the README, Configuration). Use a different `JWT_PRIVATE_KEY` from development. Leave `AUTH_REQUIRE_EMAIL_VERIFICATION` and `AUTH_LOG_LINKS` unset.

The pipeline checks for each secret and fails with a plain message naming the missing one, before anything is deployed.

## Before the first public release

- Fill in `entity` and the other `[bracketed]` details in `frontend/src/legal/documents.json`, have a lawyer review the text, then set `reviewed` to `true`. The app and the marketing site both read this file.
- Replace the placeholder address in `frontend/public/.well-known/security.txt` and `marketing-site/.well-known/security.txt`.
- Check what backups your Convex plan keeps, and restore one into a test deployment.
- Try these by hand on production: sign-up, the emailed link, an invite, uploading a logo, export, and deleting a test workspace.

## Marketing site

It is a separate static site and is not part of the pipeline. Rebuild it against production first, or its contact form keeps posting to the development backend:

```
cd marketing-site
MARKETING_URL=https://<your-domain> CONTACT_ENDPOINT=https://<production-deployment>.convex.site/contact python build.py
```

Commit the result, then create a second Vercel project with the root directory `marketing-site`. Its `vercel.json` sets clean URLs and security headers. Set `CONTACT_ALLOWED_ORIGIN` on the production Convex deployment to the site's address.

## If a release goes wrong

- Stages stop on the first failure. Convex deploys are not partial.
- To go back, revert the commit on `master`, wait for CI, and run the release again.
- Convex does not undo data changes. Releases here only add fields and tables, so reverting code does not need a data rollback.
