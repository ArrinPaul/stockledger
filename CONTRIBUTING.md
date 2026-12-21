# Contributing

Nothing goes straight to `master`. Every change is a branch, a pull request, and green checks.

## The loop
1. `git checkout -b fix/short-name` (prefixes: `fix/`, `feat/`, `security/`, `chore/`, `ci/`, `docs/`).
2. Make the change. Add a test that fails without it.
3. `npm run verify` locally (type check, lint, i18n, palette, tests, build).
4. Push the branch and open a pull request. Fill in the template.
5. Wait for **CI gate** to go green, get the review, then squash-merge.

## What the checks do
- **verify**: types, lint, i18n gate, palette sync, all backend and unit tests, production build.
- **demo-e2e**: opens every page in a real browser, light and dark, desktop and phone (fixture data, no secrets).
- **dependency-audit**: fails on any high or critical known vulnerability in either `package-lock.json`.
- **secret-scan**: fails if a key or token appears anywhere in the code or its history.
- **dependency-review**: on pull requests, flags newly added vulnerable packages.
- **CodeQL**: separate workflow, scans the TypeScript for security bugs; also runs every Monday.
- **backend-e2e** is advisory (not required) until it has been green on GitHub for a while.
- **CI gate** is the single required check. It is red if any required job is red or was skipped by mistake.

## One-time GitHub setup (Settings of the repo)
Branch protection:
1. Settings, Branches, Add branch ruleset (or "Add classic branch protection rule") for `master`.
2. Turn on: *Require a pull request before merging* (1 approval, dismiss stale approvals, require review from Code Owners).
3. Turn on: *Require status checks to pass*, and add **CI gate** and **CodeQL / CodeQL (JavaScript and TypeScript)** as required. Turn on *Require branches to be up to date*.
4. Turn on: *Require conversation resolution*, *Block force pushes*, *Restrict deletions*. Turn on *Do not allow bypassing the above settings* (this applies it to admins too).
5. If you work alone, GitHub will not let you approve your own pull request. Keep "1 approval" and add a second account, or set approvals to 0 and keep every other rule; the checks still gate the merge.

Security features: Settings, Code security: turn on Dependabot alerts, Dependabot security updates, secret scanning and push protection.

Production deploys:
1. Settings, Environments, New environment `production`. Tick *Required reviewers* and add yourself.
2. In that environment add the secret `CONVEX_DEPLOY_KEY` (Convex dashboard, Settings, Deploy keys, production).
3. Deploys are manual: in the Actions tab run `Deploy backend` (it is not triggered by a merge). It runs `npm run verify` again, then waits for your approval before deploying. Add a push trigger back only once the `production` environment and key exist.
4. The frontend is deployed by Vercel's Git integration from `master`. In Vercel, turn on *Production Branch: master* and keep preview deployments for pull requests.
