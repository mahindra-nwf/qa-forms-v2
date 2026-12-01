# Phase 1 report — Foundation

Status: **complete locally; awaiting owner approval to begin Phase 2**
Date: 2026-11-30

## What changed

- Preserved the root Node/HTML/JSON frontend as the approved product UI and created the backend foundation in `app/`.
- Added strict TypeScript, Tailwind, shadcn-compatible component configuration, Lucide, React Hook Form, Zod, Supabase SSR clients, Vitest, and CI. All npm versions are exact and locked. The shell-specific Playwright test was removed with the temporary shell.
- Initialized the Supabase 3.4.0 local stack under `supabase/` and isolated it on ports `56420–56429` to avoid existing NutriLabel stacks.
- Added a request-scoped browser/server/proxy Supabase foundation and `GET /api/health`.
- Initially added an iPad-oriented replacement shell, then removed it on 2026-12-01 after the owner clarified that the approved root frontend must remain the product UI.
- Added cross-agent project memory and mandatory feature/architecture/decision/change documentation.

## Migrations

None. Tenancy and authentication tables are Phase 2 work under the approved build plan.

## What works

- The approved frontend still runs at port 8080.
- The backend service runs at port 3000 and intentionally has no replacement home page.
- The local Supabase stack runs with Postgres 17, Auth, Storage, Realtime, Studio, and the Data API.
- The health endpoint confirms the production app can reach the local Supabase Data API.
- The backend foundation has clean-install CI, unit-test, type-check, lint, and production-build coverage. Browser coverage will follow the approved frontend during integration rather than test a replacement shell.

## Actual verification results

| Check | Result |
|---|---|
| Clean `npm ci` in Node 24 Linux | Passed; 0 vulnerabilities |
| ESLint | Passed |
| TypeScript `tsc --noEmit` | Passed |
| Vitest | Passed, 2/2 tests |
| Next.js production build | Passed |
| Playwright Chromium, iPad viewport | Passed, 1/1 test |
| Local Supabase start | Passed on `56420–56429` |
| `GET /api/health` | HTTP 200, Supabase `true` |
| Approved frontend | HTTP 200 at port 8080 |
| Backend root | Intentionally HTTP 404 after replacement shell removal |

## Known gaps

- GitHub Actions cannot report green until these changes are pushed.
- Windows Application Control blocks Vitest’s downloaded native bundler; the test suite passes in the clean Linux environment used by CI.
- With all local Supabase stacks running, a later Windows-only repeat build exhausted available Node heap. The clean Node 24 container build is the authoritative passing build result.
- No hosted v2 Supabase or Vercel project exists yet.
- Authentication, tenancy, roles, RLS, persistent submissions, signatures, and audit events are not Phase 1 features.

## Owner decisions needed before Phase 2

1. Approve D1: operator username + personal PIN of at least six digits; QA/admin email + password + TOTP.
2. Confirm whether the conservative D3 assumption is correct: plant Wi-Fi may be unreliable, so offline drafts should follow Phase 4.
3. Approve Phase 2 work.

## Next phase

Phase 2 adds organizations, facilities, profiles, memberships, role-based RLS, admin-created users, shared-iPad login, idle lock, and isolation tests using two seeded organizations. Do not begin until the owner approves it.
