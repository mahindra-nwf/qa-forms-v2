# Architecture

## Transition layout

The repository intentionally separates the approved interface from the backend foundation during the rebuild:

- **Approved frontend (repo root):** dependency-free Node server, plain HTML, and JSON form definitions. It remains the product UI baseline at port 8080 locally. Vercel runs `build-static.js` and serves `_site/`. `public/form-data.js` collects a backend-ready snapshot without changing the approved rendering; regulated persistence remains intentionally disconnected.
- **Backend foundation (`app/`):** Next.js App Router, strict TypeScript, and Supabase SSR clients. During Phase 1 it exposes backend routes at port 3000 and intentionally has no replacement home page.
- **Admin browser and MCP (`app/`):** the Next.js page mirrors the approved frontend hierarchy as region → log type → recorded forms → completed form. The same deployment exposes a read-only MCP endpoint at `/api/mcp` for direct record and image access by agents. It is deployed as a separate Vercel project, so the public form site remains unchanged. Vercel Authentication is temporarily disabled at the owner's request during MVP development; both surfaces are therefore public and must be protected again before broader or production use.

This separation prevents backend work from changing the approved interface. Integration must preserve the existing frontend design and behavior while replacing its local JSON persistence in planned phases. Form definitions remain at the repo root until Phase 3 creates the validated form engine and an explicit import path.

## Production request path

1. The approved frontend remains the user-facing application while backend routes are developed separately.
2. Next.js `proxy.ts` refreshes Supabase Auth cookies with a request-scoped client.
3. Server Components, Server Actions, and Route Handlers create a new server Supabase client for each request.
4. Browser Components use the publishable key only. Secret/service-role keys are never exposed to the browser.
5. Postgres Row Level Security is the final authorization boundary. Application checks supplement RLS; they never replace it.

## Environments

- **Local development:** Docker-backed Supabase configured by `supabase/config.jsonc`. QA Forms uses the isolated `56420–56429` port range so it does not conflict with the existing NutriLabel local stacks. Optional local analytics collection is disabled because Docker Desktop does not expose the log socket Vector expects; core services are unaffected.
- **Hosted MVP backend:** the dedicated Northwest Frozen Supabase project `qa-forms` (`fhmcntcvvcwxmikipjgu`) in `us-west-1`. Tenancy, the complete five-region/53-form catalog, immutable record storage, private attachments, and the Receiving Documents submission path are deployed there. `app/.env.local` points to its Data API using a publishable client key. The unrelated NutriLabel projects are outside this application's boundary.
- **Application hosting:** Vercel project `qa-forms` (`prj_cLFUB1IynTO2U5g8jpXBo9DYlmfq`) hosts the approved root frontend only at `https://nwf-qa-forms.vercel.app`; the prior `qa-forms-khaki.vercel.app` address is disconnected. Production deployment `dpl_HzK2vKB8jiPzYxaSBfezbBEUjGHj` is a direct static deployment of `_site/` and contains canonical submission snapshots plus stable catalog identity. Automatic deployment from GitHub `main` is pending installation of the Vercel GitHub integration. Receiving Documents can persist through its exception flow; all regulated forms remain disconnected from persistence until the owner-selected login and workflow screens exist. A separate staging Supabase project is deferred until release preparation.
- **Admin hosting:** Vercel project `qa-forms-admin` (`prj_4KCJAozmESzk9RMoSmaN1qOA7x8Y`) serves `https://qa-forms-admin.vercel.app` from `app/`, including the MCP endpoint at `/api/mcp`. Vercel Authentication is temporarily disabled for owner-directed MVP testing, so dashboard pages, MCP record enumeration, MCP image responses, and short-lived image links are reachable by anyone with the URL. Both surfaces call the `admin-records` Supabase Edge Function server-to-server with a randomly generated bridge key held only in Vercel encrypted environment variables. Supabase stores only the key hash in deployed function code; the function uses its built-in server secret to read one facility. The public testing posture and temporary bridge must be replaced by owner-approved application authentication before broader or production use.
- **Staging:** added in Phase 8, before cutover.

## Security baseline

- Public clients receive only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- Server authorization will validate Supabase claims; server code must not trust an unverified session payload.
- Every exposed tenant table will have RLS and explicit grants. Tables are not assumed to be automatically exposed to the Data API.
- All tenant rows will carry `organization_id`, and facility-scoped rows will also carry `facility_id`.
- Submitted records, revisions, signatures, and audit events will be append-only and protected in the database.
- Secrets and production records are excluded from git.

## Current backend surface

- `GET /api/health` reports whether the Next.js application can reach the configured Supabase Data API. It never returns keys or internal errors.
- `GET|POST /api/mcp` is a stateless, read-only MCP server. `list_recorded_forms` returns record and attachment identifiers, `get_recorded_form` returns the exact saved answers/version/history, and `read_record_image` fetches one private attachment through the existing server bridge. Images up to 3,000,000 bytes are returned as base64 MCP image content; larger images return a 10-minute private `resource_link` so the response remains below Vercel's 4.5 MB body limit. Signed URLs and storage paths are never included in the list or record-detail tools.
- `POST /api/auth/operator-login` signs an operator in with a normalized username and 6–12 digit PIN. Five failed attempts create a durable 15-minute lockout.
- `POST /api/auth/logout` clears the current browser session.
- `GET /api/auth/me` returns only the profile, memberships, and regions allowed by RLS.
- `POST /api/admin/users` requires an active facility admin with an AAL2 session, creates a Supabase Auth user on the server, and provisions database access.
- Hosted Edge Function `regulated-uploads` requires a valid Supabase access token and an approved frontend origin. It derives the actor from `auth.getUser`, reserves only evidence the database authorizes for that actor/workflow/field, returns a short-lived private upload URL, then downloads and verifies the stored bytes before moving the object to its final private path. It does not expose draft submit, signature, review, or approval actions.
- Hosted Edge Function `regulated-records` version 3 requires a valid Supabase access token and an approved frontend origin. `save-draft` derives the actor with `auth.getUser`, verifies active facility membership, resolves a new draft's region/template/current published version on the server, reuses stored immutable identity for updates, and calls the service-only draft transaction with optimistic concurrency. Creator-only `list-drafts` and `get-draft` return private draft metadata and the exact saved form definition for resume. Submit, correction, review, approval, and signature actions remain closed pending the owner-selected login and server-verified reauthentication flow.
- `app/src/lib/supabase/client.ts` creates the browser client.
- `app/src/lib/supabase/server.ts` creates a request-scoped server client.
- `app/src/lib/supabase/admin.ts` creates a server-only client from `SUPABASE_SECRET_KEY`; it must never be imported by browser code.
- `app/src/lib/supabase/proxy.ts` refreshes authentication cookies without making Phase 1 pages private.

## Admin MCP image path

`MCP client → qa-forms-admin /api/mcp → loadAdminRecords → admin-records Edge Function → private Supabase Storage signed URL → MCP image content`

The MCP route reuses the dashboard's existing server-only bridge and does not add anonymous database or Storage policies. Each tool call loads current data and a fresh signed URL with `cache: no-store`. Tool annotations mark every operation read-only, non-destructive, and idempotent. Requests with an `Origin` header are limited to the same deployment origin or local development; normal non-browser MCP clients may omit `Origin`. The route and dashboard are intentionally unauthenticated only during owner-directed MVP testing. Because MCP makes systematic enumeration easier than HTML browsing, authentication must cover both surfaces before broader use.

## Receiving Documents scan (test)

- The scan button runs in the browser: `public/marker-crop.js` loads OpenCV.js 4.10 (`public/opencv-4.10.0.js`, with `docs.opencv.org` as the backup) and the page-turning model `public/doc_ori.onnx` from this site on first use. Cropping, turning and checking never send the image anywhere.
- Save adds the cleaned page to the Documents field and keeps the untouched camera file as its raw photo (re-saved as JPEG only when it is over 6 MB or an unsupported type). On submit, `receiving-documents-submit` takes up to 10 pages plus one raw photo per page (20 files); each raw photo carries `originalOf`, stored as `record_attachments.original_of`. `admin-records` returns pages only, each with `original_url` for its raw photo; deleting a page deletes its raw photo. Deployed 2026-12-18; a later change to this path deploys in the same order: migration, then both functions, then the frontend and the admin.
- A copy (photo, cleaned page, check results) also goes to the OCR test laptop at `OCR_BASE` (default `https://10.200.5.101:8443`, overridable with `localStorage.ocrBase`), which only works on the laptop's Wi-Fi and uses a locally issued certificate. A failed copy does not block the worker.

## Extracted information path

`OCR laptop → attachment-extractions Edge Function (own key, write-only) → store_attachment_extraction (SHA-256 must match) → attachment_extractions → admin-records ?extractionsFor= → record page and MCP get_recorded_form`

Results are derived data and never change records, attachments or stored images. They are loaded per record, not with the record list. If they cannot be loaded, the record still opens and says so.

## Planned OCR worker — not implemented

`docs/OCR_WORKER_IMPLEMENTATION_PLAN.md` defines a future Receiving Documents pilot in which a Windows laptop polls a narrow authenticated Edge Function, downloads one short-lived private image, verifies it against immutable attachment metadata, runs local OCR, and returns derived text. The proposed worker never receives a Supabase administrator key and accepts no inbound connection. OCR results remain separate from official answers and original evidence. No OCR table, function, worker, credential, admin view, or MCP text tool exists yet.

## Versioned form definitions

### Canonical browser submission snapshot

- `public/form-data.js` is the single browser-side translation layer between the approved renderer and future backend calls. Every rendered regional form receives `form.collectSubmission()`, which returns `{ answers, attachments, formIdentity }` without submitting anything. `formIdentity` contains the stable region code and template key generated by the same shared rule as the database catalog.
- `answers` contains only published answer fields: scalar values, compact table rows with optional `rowType`, and matrix cells normalized to `checked` or `attention`. Display-only fields and photo inputs are never embedded in answer JSON.
- Fixed table rows remain in their published order. Empty user-added rows and rows containing only false checkboxes are removed. If a table row contains a photo, that row remains in the answer snapshot even when its other values are empty.
- `attachments` carries the browser `File` plus its exact `fieldPath`. When sparse DOM rows are compacted, table photo paths are remapped to the corresponding canonical answer-row index, so database validation, immutable evidence, and admin display all address the same row.
- The collector is an internal integration boundary, not authorization. Regulated Save buttons remain disabled; the future authenticated API must still establish the actor, verify reauthentication, reserve and verify files, and call the service-only workflow transactions.

- `form_templates` stores stable form identity, descriptive metadata, an explicit `record_classification` of `regulated_record` or `internal_tracking`, whether approval is required, whether attribution comes from an authenticated user or a provided name, and whether the form requires a completed-paper-log photo during hybrid operation. These controls are required rather than inferred from region or form name.
- `form_versions` stores the complete JSON definition for each numbered version. A database trigger prevents editing or deleting a published version; publishing a change requires a new row and version number. A published version may only transition to retired without changing its definition.
- `region_form_assignments` attaches a stable template to one or more configurable regions without creating region-specific tables.
- Authenticated users receive read-only access through RLS: operators see forms for assigned regions; QA, admins, and auditors require an AAL2 session. Draft form versions are server-only.
- `app/src/lib/forms/schema.ts` is the trust boundary for the current frontend definitions. It recognizes the 13 field types in use, validates nested table, row, cluster, matrix, note, and information structures, rejects unknown keys/types, and verifies that table layouts reference real columns. Its acceptance test loads every file under `regions/*/logs/*.json` and fixes the expected catalog size at 53.
- `scripts/generate-form-catalog.mjs` converts those source definitions into a deterministic SQL catalog migration. The database contains five region rows, 53 stable templates and assignments, and one current immutable published version per template. The existing Receiving Documents key/version history is not regenerated.
- Root `form-identity.js` is the single naming rule used by both `server.js` and the catalog generator. Regional API listings publish `templateKey`, and the renderer attaches it with the region code to the internal submission snapshot. Display labels, filenames guessed in the browser, and product-specific filled definitions are never used as database identity.
- Receiving Documents is the first published template. Immutable versions 1 and 2 are retired; published version 3 requires 1–10 JPEG, PNG, HEIC, or HEIF delivery-document photos up to 6 MB each. The template is classified as internal tracking, has `approval_required = false`, uses `submission_identity = provided_name`, and has `paper_photo_required = false` because it is explicitly a `noPaper` form. A successful save is complete immediately; it does not enter the regulated QA approval workflow. The uploader name is attribution only, not verified identity or an electronic signature.
- The other 52 current templates are conservatively cataloged as `regulated_record`, `approval_required = true`, `submission_identity = authenticated_user`, and `paper_photo_required = true`. This prevents the internal Receiving Documents exception from leaking into future workflows. It is a safe implementation default, not a claim that every form is governed by the same regulation; formal per-record applicability remains required before release.
- During the hybrid rollout, every digital form that has a paper counterpart sets `paper_photo_required = true` and must include at least one clear photo of the completed paper log. This parallel image does not replace the digital entry's required values, identity, approval, or audit history. The reservation foundation temporarily uses the private bucket's JPEG, PNG, HEIC, and HEIF allowlist and 6 MB object limit (A023); future form-specific rules remain versioned and D18 remains open.

## Recorded forms and admin browsing

- `log_records` stores an immutable submitted snapshot linked to the exact organization, facility, region, form template, and form version. It keeps JSON answers plus typed attribution, event time, server receipt time, source, status, and an idempotency key.
- `record_attachments` stores immutable attachment metadata, field identity, and SHA-256 hashes. Files live in the private `qa-record-attachments` Storage bucket. Receiving Documents uses short-lived signed upload URLs and the submission service independently downloads and hashes each upload before committing the record. The admin bridge issues 10-minute signed viewing URLs and never exposes storage paths.
- Every upload reservation, regulated revision attachment, and official attachment stores both a root `field_id` for grouping and an exact `field_path`. Top-level/paper photos use paths such as `documents` or `paperLog`; photos inside a repeating table use `tableId.zeroBasedRow.columnId` (for example `checks.3.labelPhoto2`). Database validation proves the table and photo column exist in the immutable form version. Approval preserves the same path, and the admin record displays it beside the file.
- Database triggers block update and delete on both tables. Authenticated QA, admin, and auditor roles require an AAL2 session and active facility membership to read records through RLS. Anonymous clients receive no table access.
- The public frontend calls `receiving-documents-submit` only from the approved Vercel or local origins. The function rate-limits a secret-salted IP fingerprint, creates time-limited upload links, verifies file type, size, and checksum, moves verified files from a pending prefix, and calls a service-role-only transaction that writes the record and attachment rows together. Anonymous and authenticated clients cannot call that transaction or read records directly.
- The temporary dashboard reads through the server-only `admin-records` Edge Function. The bridge returns only the fixed facility's forms and records, resolves actor display names through active facility memberships, and attaches full regulated revisions, reviews, signatures, hashes, and audit events to the official snapshot. The dashboard itself is temporarily public for MVP testing even though direct database reads and Storage objects remain private. Receiving Documents is the only user-connected saving flow. The regulated database transactions exist, but login, verified uploads, API authorization, and workflow screens remain Phase 4 work.

## Regulated record workflow foundation

- `record_workflows` is the mutable lifecycle header for one regulated record. It contains the attributable non-official draft, optimistic draft revision, exact form version, current submitted revision, and eventual official `log_records` snapshot.
- `record_revisions` is append-only. Initial submission and every rejected-record correction create a full snapshot with an origin, actor, reason where required, prior revision id/hash, and `sha256(previous_hash || canonical_revision_json)`. `verify_regulated_revision_chain` recomputes the full chain.
- `record_signatures`, `record_reviews`, `regulated_record_attachments`, and `record_audit_events` are append-only evidence. Database triggers reject update/delete even for accidental server writes. Attachments are bound to the exact revision; templates requiring a hybrid paper log cannot submit without a `paper_log` attachment.
- `regulated_upload_reservations` is server-only operational state. `regulated-uploads` reserves one workflow/actor/field/file tuple with an idempotency key and a 30-minute pending path, then independently downloads the uploaded object, checks its byte-level JPEG/PNG/HEIC/HEIF signature, byte count, and SHA-256 hash, and marks that exact reservation verified. Submission accepts only verified reservation ids, copies their server-owned metadata into immutable revision attachments, and atomically marks them attached. Changed idempotent retries, raw browser metadata, cross-workflow ids, expired/unverified ids, and reuse after attachment are rejected.
- `save_regulated_draft`, `submit_regulated_draft`, `submit_regulated_correction`, and `review_regulated_revision` are transactional and service-role-only. Browser roles have no execute privilege. Every operation has an organization-scoped idempotency key; draft saves and corrections also enforce an expected revision number so stale writes fail instead of overwriting newer work.
- `regulated-records` is the authenticated API boundary for private draft save and resume. Browser saves provide the facility, stable region/template keys for a create, the answer snapshot, event time, expected revision, and idempotency key. The service derives organization, actor, database ids, and current published version; an update uses the workflow's stored ids so a browser cannot replace record identity. Reads filter by the verified creator and return the workflow's exact immutable definition, not a possibly newer published version. This service does not make regulated Save visible in the frontend.
- Answer validation is enforced by database triggers, not trusted to the browser. Drafts may be incomplete but must contain only fields and value types from their exact `form_version_id`. A submitted or corrected revision must also contain every required value and every fixed inspection row. Scalar formats, published select/pass-fail options, table columns and row types, canonical matrix marks, and attachment-to-photo-field bindings are checked before evidence is inserted. Top-level photo files remain separate verified attachment records rather than JSON answer data.
- Initial submission creates a `performed_by` signature. A rejected revision keeps its review and `verified_by` signature. A correction creates a new revision and `corrected_by` signature without changing the original. Approval creates an `approved_by` signature and an immutable `log_records` snapshot. The revision creator is forbidden from reviewing their own revision, so an approver who corrects a rejected record requires a different QA/admin approver, implementing D9 and D10.
- Signature/review transactions accept only a reauthentication time within 60 seconds of the server transaction. Because the write functions are service-only, the future login/API layer must verify the user's PIN or password itself and pass the server-observed reauthentication time; a browser-supplied timestamp is never sufficient.
- Approved records cannot yet be amended. D12 remains open, so the model implements pre-approval corrections only and never edits an approved snapshot.
- RLS lets a creator read their own workflow and lets QA/admin/auditor roles read facility workflows only at AAL2. Direct client writes remain revoked. Upload reservation and verification functions are service-role-only. Login, signed-URL/object verification orchestration, and frontend workflow screens are still required before these functions are reachable by users.

## Phase 2 identity and region model

- `organizations` and `facilities` establish the tenant boundary.
- `regions` stores work areas as configurable rows. Adding or retiring a region does not require a new table or migration; historical records will continue referencing the stable region id.
- `profiles` extends `auth.users` without using editable user metadata for authorization.
- `facility_memberships` stores the per-facility role: operator, QA, admin, or auditor.
- `region_assignments` limits operators to assigned regions. QA, admins, and auditors require an MFA-authenticated (`aal2`) session and can read their facility's regions.
- `operator_login_states` is server-only lockout state. It has no client grants or client-readable policy.

All client-facing Phase 2 tables have RLS, explicit least-privilege grants, and indexed foreign keys. Two-tenant pgTAP tests verify cross-organization denial and MFA enforcement.

Record tables and official-record write APIs begin in Phase 4, following `docs/BUILD_PLAN.md` and `docs/REGULATORY_FOUNDATION.md`.
