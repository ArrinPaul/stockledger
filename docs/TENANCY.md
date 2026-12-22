# Multi-Tenancy & Authorization Architecture

Stockwell enforces strict organization-level isolation across every Convex table and public function.

## 1. Schema Rules

Every business table in `convex/schema.ts` must carry:
- `organizationId` (`v.id("organizations")`)
- `.index("by_organization", ["organizationId"])`

**Allowlist** (enforced by `convex/tenancyGuard.test.ts`):
- `users`: root user directory (`organizationId` is optional on legacy records; new sign-ups always get a personal organization; indexed by `by_organization`).
- `organizations`: root tenant table.
- `rateLimits`: global per-user/action rate-limit buckets (`by_key`).

## 2. Function Wrappers (`convex/lib/orgFunctions.ts`)

All business Convex queries and mutations use `orgQuery` and `orgMutation` instead of raw `query` / `mutation`.

Before any handler executes, the wrapper:
1. Verifies the signed access token via `requireUser(ctx)` (the token subject is the Convex user id) (rejects unauthenticated callers).
2. Verifies `user.organizationId` is present (rejects users without an organization).
3. If `args.organizationId` is supplied, verifies `args.organizationId === user.organizationId` (never trusts client-supplied `organizationId` alone).
4. Checks `roles` (default `ALL_ROLES`, or `MANAGE_ROLES` / `["ADMIN"]`).
5. Loads `warehousePermissions` once for non-`ADMIN` users and attaches:
   - `ctx.orgId`, `ctx.user`, `ctx.role`
   - `ctx.getOrgDoc(table, id, label)` — loads a document and verifies `doc.organizationId === ctx.orgId`
   - `ctx.canAccessWarehouse(warehouseId, mode)` / `ctx.requireWarehouse(warehouseId, mode)`

**Allowlist for raw `query`/`mutation`:**
- `convex/auth.ts` (current-user and role queries; credentials are never returned)
- `convex/authApi.ts` (public sign-up, sign-in, refresh, reset actions; run before any organization exists)
- `convex/organizations.ts` (`createOrganization`, `listOrganizations`)
- `convex/rateLimiting.ts` (`getRateLimitStatus`)
- `convex/http.ts` (public JWKS route & Bearer API key HTTP endpoints)

## 3. Automated Verification

`convex/tenancyGuard.test.ts` and `convex/tenancy.test.ts` verify:
- Every non-allowlisted table has `organizationId` and `by_organization`.
- Every business module uses `orgQuery` / `orgMutation`.
- Unauthenticated and no-org callers are rejected.
- Cross-organization `get`, `list`, `update`, and `delete` calls never leak data or counts.
- Warehouse-restricted users cannot read or write unauthorized warehouses.

## Credential tables

`authSessions` and `authTokens` hold hashed refresh, verification and reset tokens keyed by `userId`. They are not tenant data: only the internal functions in `convex/authInternal.ts` read or write them, they are never returned to a client, and `tenancyGuard.test.ts` allowlists them explicitly. Any query that returns user documents must pass them through `toPublicUser` (`convex/lib/auth.ts`) so `passwordHash`, `failedLoginCount` and `lockedUntil` never leave the server.
