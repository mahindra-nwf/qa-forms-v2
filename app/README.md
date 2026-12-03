# QA Forms v2 backend foundation

Read the repository-root `CLAUDE.md` before making changes. The root document is the shared handoff point for Codex, Claude, and human contributors.

## Run locally

1. Start the repository-root Supabase stack:

   ```powershell
   npm run supabase:start
   ```

2. Copy `.env.example` to `.env.local` and replace the publishable-key placeholder with the local `PUBLISHABLE_KEY` printed by `npm run supabase:status`.
3. Start the app:

   ```powershell
   npm run dev
   ```

4. Check http://127.0.0.1:3000/api/health. The approved frontend remains the repository-root application at http://127.0.0.1:8080; this service intentionally has no replacement home page.

Server routes that create users or enforce operator lockout also require the server-only `SUPABASE_SECRET_KEY` from `npm run supabase:status`. Never expose it to browser code or commit a real value.

## Phase 2 backend routes

- `POST /api/auth/operator-login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `POST /api/admin/users` (active facility admin with MFA)
- `GET|POST /api/mcp` (read-only recorded-form and image access for MCP clients)

The MCP endpoint exposes `list_recorded_forms`, `get_recorded_form`, and
`read_record_image`. Small attachments are returned as MCP image content; larger
attachments use a new short-lived private link to stay below the hosting response
limit. The endpoint shares the admin dashboard's temporary public-testing posture
and must be protected before broader or production use.

## Verify

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm run db:test
npm run db:lint
npm run db:advisors
```

Windows Application Control on the owner’s machine blocks Vitest’s downloaded native bundler. The committed test suite is therefore also verified in a clean Node 24 Linux container, which matches GitHub Actions. Do not weaken Windows security or commit a platform-specific binary workaround.
