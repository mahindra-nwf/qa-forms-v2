# Feature map

Status values: `working-demo`, `foundation`, `planned`, `blocked`, `retired`.

| Area | Feature | Status | Current implementation | Planned phase |
|---|---|---:|---|---:|
| Navigation | Region and line selection | working-demo | Root `public/index.html` reads region JSON through `server.js`; GitHub Pages uses generated static JSON. | 3 |
| Hosting | Vercel frontend | foundation | The approved root interface is live only at `https://nwf-qa-forms.vercel.app`; the prior `qa-forms-khaki.vercel.app` address is disconnected. Production deployment `dpl_HzK2vKB8jiPzYxaSBfezbBEUjGHj` includes canonical submission snapshots and stable catalog identity. Automatic deployment from `main` is pending installation of the Vercel GitHub integration. | 3 |
| Forms | Existing JSON form definitions | working-demo | Real forms live under `regions/*/logs`, `plant/`, and `forms/samples/`. | 3 |
| Forms | Paper-sheet and card rendering | working-demo | Root demo renders the approved layouts and can collect canonical scalar, table, matrix, and attachment snapshots without changing the design. Only Receiving Documents persists; regulated Save remains disabled pending login and workflow UI. | 3 |
| Forms | Validated, versioned form schema | working-demo | One strict Zod schema validates all 13 field types and all 53 current log definitions, including table-layout references. Supabase stores one immutable published version per current template; Receiving Documents also preserves retired versions 1 and 2. | 3 |
| Forms | Reproducible form catalog import | foundation | `scripts/generate-form-catalog.mjs` deterministically generates the region/template/version/assignment migration from `regions/*/logs/*.json`; the generated migration publishes 52 regulated templates without changing Receiving Documents. | 3 |
| Forms | Stable frontend catalog identity | foundation | One shared key rule maps every regional JSON file to its Supabase template. All 53 live log listings carry unique `templateKey` values, and each regional form's internal submission snapshot includes its region code and template key. | 3–4 |
| Forms | Receiving Documents definition | working-demo | Published version 3 is assigned to Receiving & Shipping, classified as internal tracking, saves without approval, and accepts the required typed uploader name without login. It requires 1–10 JPEG, PNG, HEIC, or HEIF photos up to 6 MB each. | 3–4 |
| Backend | Next.js backend foundation | foundation | `app/` contains Supabase clients, the health route, tests, and CI. The temporary replacement frontend shell was removed. | 1 |
| Backend | Local Supabase stack | foundation | `supabase/config.jsonc` is initialized; startup verification is tracked in the phase report/change log. | 1 |
| Backend | Hosted Supabase project | foundation | Dedicated `qa-forms` project `fhmcntcvvcwxmikipjgu` is active in `us-west-1`; Phase 2 tenancy migration and RLS are deployed. | 2 |
| Identity | Organizations, facilities, profiles, memberships | foundation | Migration, RLS, and explicit grants are deployed locally and to hosted `qa-forms`; two-tenant isolation tests pass locally. Hosted production identities remain empty because login design is deferred. | 2 |
| Identity | Configurable regions and assignments | foundation | Regions are rows, not separate databases or tables. All five frontend regions and all 53 form assignments are represented in the catalog; operators can read only assigned regions. | 2 |
| Identity | Shared-device login | planned | The owner deferred the login experience. Existing username/PIN routes are provisional, disconnected, and must not be treated as final. | 2 |
| Identity | QA/admin authentication and MFA | planned | Database MFA enforcement exists locally, but enrollment and sign-in design are deferred with the overall login decision. | 2 |
| Identity | Admin-created users | planned | Server-side provisioning scaffolding exists, but first-admin setup and user-management UI are deferred with login. | 2 |
| Records | Draft save and resume | foundation | Hosted `regulated-records` version 3 authenticates the Supabase user, derives facility/form identity on the server, and creates or updates attributable non-official drafts through service-only `save_regulated_draft`. It rejects stale revisions. Creator-only list/get actions return private draft metadata, answers, and the exact immutable form definition for resume. The approved frontend builds the payload but remains disconnected until login is selected. Receiving Documents completes immediately and does not use drafts. | 4 |
| Records | Human approval gate | foundation | Service-only review transactions require QA/admin membership and fresh server-validated reauthentication. A revision creator cannot review it; a correction made by an approver must be approved by another authorized person. | 4 |
| Records | Submit, append-only revisions, signatures, audit events | foundation | Transactional submit/correct/review functions create immutable revisions, per-revision signatures, append-only reviews/audit events, idempotency controls, optimistic concurrency, and a verifiable SHA-256 chain. Database triggers reject incomplete or version-mismatched submitted answers and attachments assigned to non-photo fields. No public route is open yet. | 4 |
| Records | Photo and document attachments | foundation | Receiving Documents uses signed private uploads end to end. The shared frontend collector keeps files outside answer JSON and produces exact attachment paths; sparse browser rows are compacted to the same zero-based rows as the canonical answer snapshot. Hosted `regulated-uploads` verifies the authenticated actor, byte-level image signature, size, and SHA-256 and prevents replay. Regulated upload wiring waits for login; final D18 rules remain unfinished. | 4 |
| Records | Immutable recorded-form index | foundation | `log_records` preserves the exact region, template version, answers, attribution, event/receipt times, source, and idempotency key. Regulated approval atomically creates this official snapshot from the approved revision and copies its attachment metadata; records remain immutable. | 4 |
| Admin | Recorded-form browser | working-demo | `https://qa-forms-admin.vercel.app` mirrors the existing region/log folders, shows record-count badges on every region and log-type card, renders each snapshot using its exact form version, displays private attachment previews through 10-minute signed links, and shows the full regulated revision, review, signature, hash, and audit history when present. Vercel Authentication is temporarily disabled for owner-directed MVP testing, so the dashboard is public until access control is restored. | 4 |
| QA | Review, deviations, corrective actions | planned | Not implemented. | 5 |
| Scheduling | Requirements and expected checks | planned | Not implemented. | 5 |
| Audit | Search, lot history, PDF/CSV/audit package export | planned | Not implemented. | 6 |
| Offline | Per-user local drafts and sync states | planned | D3 is conservatively assumed unreliable; target is immediately after Phase 4. | 7 |
| Operations | Backups, restore test, monitoring, staging, cutover | planned | Not implemented. | 8 |
| Documentation | Cross-agent project memory and change history | foundation | `CLAUDE.md`, this feature map, architecture, decisions, and change log are required maintenance artifacts. | 1 |

## Dependency order

`foundation → identity/tenancy → form engine → immutable records → scheduling/QA → audit exports → offline → release readiness`
