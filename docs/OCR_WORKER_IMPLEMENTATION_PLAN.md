# 24/7 document OCR worker — implementation plan

**Status:** Owner-directed add-on; planned, not implemented  
**Initial scope:** Receiving & Shipping → Receiving Documents only  
**Target worker:** One always-on Windows laptop, CPU-first, outbound internet access  
**System of record:** Hosted Supabase project `qa-forms` (`fhmcntcvvcwxmikipjgu`)  
**Last updated:** 2026-12-03

**Update 2026-12-29:** result storage and admin/MCP display now exist in a simpler form (`attachment_extractions`, see `docs/ARCHITECTURE.md`), including field extraction by a local vision model at the owner's request. The job queue, automatic pickup and always-on worker below are still not built.

## Instructions to the builder

This document is the implementation handoff. Before changing code, read `CLAUDE.md`, `docs/FEATURE_MAP.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/BUILD_PLAN.md`, and the newest entries in `docs/CHANGELOG.md`.

Follow these rules:

1. Extend the existing application; do not replace its frontend, admin browser, attachment flow, or MCP server.
2. Work through the phases below in order. At the end of each phase, update the shared documentation, report actual verification, and stop for owner approval.
3. Use migrations for committed schema changes and test locally before changing hosted Supabase.
4. Do not commit or print secrets, production images, extracted production text, personal data, or raw MCP image content.
5. Do not put a Supabase secret/service-role key, database password, or admin bridge key on the OCR laptop.
6. Treat OCR output as derived machine data, not as the official record and not as a verified transcription.
7. Never modify `log_records`, `record_attachments`, the original Storage object, regulated revisions, signatures, reviews, or audit events as a result of OCR.
8. Do not add an LLM, cloud OCR provider, automatic field extraction, or human correction workflow in the first slice.
9. Do not claim FDA, FSIS, or Part 11 compliance. Receiving Documents remains the internal-tracking exception described by A013–A015.
10. Verify current Supabase and PaddleOCR documentation and pin exact dependency versions at implementation time.

## Outcome

When a new Receiving Documents image becomes an immutable `record_attachments` row, the backend creates one OCR job. The Windows laptop claims the job through a narrow authenticated Edge Function, downloads a fresh private signed URL, verifies the bytes against the stored size and SHA-256, extracts text locally, and returns the result. Supabase stores the extraction as immutable derived data.

The completed record page shows extraction status and text. The admin MCP lets an agent read that text directly without scraping the page or rerunning vision on the image.

## Non-goals for the first slice

- No OCR for the other 52 log types.
- No changes to whether a form is official, approved, signed, complete, or compliant.
- No automatic changes to form answers.
- No automatic identification of vendor, PO, invoice, BOL, lot, date, quantity, or certificate fields.
- No semantic document classification.
- No human correction screen until the owner selects the login experience.
- No inbound port, VPN, tunnel, or public web server on the laptop.
- No local archive of document images.
- No GPU requirement.
- No external queue service, Redis, Kubernetes, or additional hosted application.

## Existing components that must be reused

- Original images remain in the private Supabase Storage bucket `qa-record-attachments`.
- `record_attachments` already provides the attachment id, record id, exact `field_path`, content type, byte size, SHA-256, and private storage path.
- `log_records` identifies the exact region, template, version, event time, source, and immutable saved answers.
- Receiving Documents commits the official snapshot and attachment metadata through the service-only `commit_receiving_documents` transaction.
- `admin-records` is the current server-only read bridge for the admin dashboard and MCP.
- The admin MCP already exposes `list_recorded_forms`, `get_recorded_form`, and `read_record_image` at `https://qa-forms-admin.vercel.app/api/mcp`.

The OCR worker must not use the public admin MCP as a write API. MCP remains a read surface for agents.

## Proposed architecture

```text
Receiving Documents submission
        |
        | commits log_records + record_attachments
        v
Postgres after-insert trigger
        |
        | inserts one idempotent ocr_job for eligible attachment
        v
ocr-worker Edge Function <----- outbound HTTPS polling ----- Windows laptop
        |                                                   |
        | claim job + short-lived signed image URL          | PaddleOCR locally
        |                                                   |
        | <--------- complete/fail + OCR result ------------|
        v
immutable document_text_extractions
        |
        +--> admin record page: status and extracted text
        |
        +--> admin-records bridge
                    |
                    +--> MCP read_record_text
```

The laptop initiates every connection. Plant firewall changes and inbound exposure are unnecessary.

## Data model

The builder must create a migration with the following concepts. Names may change only if the shared documentation is updated with the reason.

### `ocr_jobs`

This is mutable operational state, not an official record.

Required fields:

- `id uuid primary key`
- `organization_id uuid not null`
- `facility_id uuid not null`
- `record_attachment_id uuid not null`
- `pipeline_key text not null` — for example `paddleocr-english-v1`
- `state text not null` — `pending`, `leased`, `retry_wait`, `succeeded`, or `dead_letter`
- `attempt_count integer not null default 0`
- `available_at timestamptz not null default now()`
- `leased_by text null`
- `leased_until timestamptz null`
- `last_error_code text null`
- `last_error_at timestamptz null`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

Constraints and indexes:

- Unique `(record_attachment_id, pipeline_key)` to make enqueueing idempotent.
- Foreign key to the exact attachment/facility/organization boundary.
- Index claim order by `(state, available_at, created_at)`.
- Validate state and nonnegative attempts.
- No grants to `anon` or `authenticated` in the first slice.
- Service-only transaction functions perform claim, complete, retry, and dead-letter changes.

### `document_text_extractions`

Each row is an immutable OCR attempt outcome. Successful reprocessing creates a new row; it never overwrites an older result.

Required fields:

- `id uuid primary key`
- `organization_id uuid not null`
- `facility_id uuid not null`
- `record_attachment_id uuid not null`
- `ocr_job_id uuid not null`
- `attempt_number integer not null`
- `outcome text not null` — `succeeded` or `failed`
- `source_sha256 text not null`
- `engine_name text not null`
- `engine_version text not null`
- `model_name text not null`
- `model_version text not null`
- `language text not null`
- `raw_text text null`
- `lines jsonb null` — ordered recognized lines with bounding boxes and confidence
- `average_confidence numeric null`
- `duration_ms integer null`
- `error_code text null`
- `worker_id text not null`
- `started_at timestamptz not null`
- `completed_at timestamptz not null`
- `created_at timestamptz not null default now()`

Rules:

- Database triggers block update and delete.
- The source SHA must match `record_attachments.sha256` at completion time.
- A success requires nonblank `raw_text`; a failure requires a bounded, non-sensitive `error_code`.
- Do not store stack traces, credentials, signed URLs, local paths, or raw image bytes.
- Limit result sizes server-side. Reject unexpectedly large text/JSON payloads.
- No client grants in the first slice. The admin bridge reads through its server credential.

### `ocr_workers`

Mutable operational heartbeat data:

- Stable `worker_id`
- Human-friendly label
- Worker software version
- OCR engine/model versions
- `last_seen_at`
- `last_success_at`
- Current job id, if any
- Status: `online`, `idle`, `processing`, or `error`

Do not store the laptop user name, Windows account, serial number, IP history, or secrets unless the owner explicitly approves that inventory data.

## Eligibility and enqueueing

The first release enqueues only attachments whose parent record resolves to:

- region code `RECEIVING-SHIPPING`
- template key `receiving-documents`
- attachment `field_path = 'documents'`
- supported image type already accepted by Receiving Documents

Add an `AFTER INSERT` trigger on `record_attachments`. The trigger calls a narrowly scoped function that checks the parent record/template and inserts the idempotent job in the same database transaction. It must make no network or external-service call. Test that the laptop and Edge Function being offline do not affect form submission; ordinary database transaction failures must still fail honestly rather than being swallowed.

Provide a service-only backfill command or script that enqueues existing eligible attachments that do not already have a job for the active `pipeline_key`. It must support dry-run and report counts before writing. Do not run the hosted backfill without owner approval.

## Service-only database transactions

Implement and test database functions for:

1. **Claim:** atomically select the oldest available job using row locking, change it to `leased`, increment the attempt, set worker and lease expiry, and return the attachment metadata needed by the server. Concurrent workers must never claim the same active lease.
2. **Complete:** verify the worker, active lease, attachment identity, source hash, attempt number, and bounded result; insert one immutable success result and mark the job succeeded in the same transaction.
3. **Fail:** insert an immutable failed attempt, clear the lease, and schedule the next attempt with bounded exponential delay. After five failed attempts, move to `dead_letter` rather than retrying forever.
4. **Recover:** allow an expired lease to be reclaimed. A late completion from the expired lease must be rejected.
5. **Requeue:** provide an explicit service-only administrative operation that creates a new pipeline job or reopens a dead-letter job with a recorded reason. Do not expose it through the public admin UI during the MVP.

Revoke execution from `PUBLIC`, `anon`, and `authenticated`; grant only the server role used by the Edge Function. Test grants explicitly.

## `ocr-worker` Edge Function

Create one narrow Edge Function with these actions:

- `POST /claim`
- `POST /complete`
- `POST /fail`
- `POST /heartbeat`

The exact routing style may follow current project conventions, but the contract must remain explicit and versioned.

### Worker authentication

- Generate a random worker credential with at least 256 bits of entropy.
- Store the credential only in Windows Credential Manager or a protected machine-level environment secret.
- Store only a secure hash or an Edge Function secret needed to validate it; never commit the raw value.
- Use constant-time comparison.
- Support credential rotation with a short overlap period.
- Rate-limit failed authentication and log only safe identifiers.
- Never send the Supabase project secret, service-role key, database password, admin bridge key, or Vercel credential to the laptop.

### Claim response

Return only:

- protocol version
- job id and attempt number
- attachment id and record id
- filename, content type, expected byte size, and expected SHA-256
- a short-lived signed download URL
- lease expiry

Do not return a storage path, unrelated record answers, staff identity, or other facility records.

### Completion request

Accept bounded values for:

- job id, attempt number, worker id
- source SHA-256
- engine/model names and exact versions
- language
- raw text
- ordered line results with bounding boxes and confidence
- average confidence, start/end time, and duration

The server, not the worker, supplies authoritative receipt time and tenant identity.

## Windows OCR worker

Create a new top-level `ocr-worker/` folder. Recommended contents:

```text
ocr-worker/
  README.md
  pyproject.toml or requirements.lock
  .env.example
  src/qa_ocr_worker/
    main.py
    api.py
    config.py
    image.py
    ocr.py
    heartbeat.py
  tests/
  scripts/
    install-windows-task.ps1
    uninstall-windows-task.ps1
    check-health.ps1
```

Implementation requirements:

- Use a supported Python version and pin every direct dependency exactly.
- Start with PaddleOCR's current CPU-friendly English mobile model. Confirm the exact supported package/model names from official documentation during implementation.
- Benchmark the mobile and server models on representative Northwest Frozen document photos before selecting the final production model.
- Apply EXIF orientation and model-supported orientation correction. Do not perform destructive enhancement that makes text appear where the source image does not support it.
- Support the existing JPEG, PNG, HEIC, and HEIF inputs. Verify actual decoded content rather than trusting extensions.
- Download into memory when practical; never retain production images after the job.
- Recompute byte size and SHA-256 before OCR. On mismatch, fail with a safe code and do not process.
- Use request timeouts, retry network failures, and honor lease expiry.
- Emit structured logs without text content, filenames, signed URLs, or credentials.
- Poll every 10 seconds while idle. Use randomized backoff when the backend is unavailable.
- Handle Ctrl+C and Windows shutdown cleanly.
- Report heartbeat at startup, periodically, and after every job.

For the MVP, install the worker as a Windows Scheduled Task that runs at computer startup whether or not a user is logged in, restarts after failure, and uses a dedicated least-privilege local account. Do not require Docker Desktop to remain open. The runbook must also instruct the owner to disable sleep while plugged in and confirm automatic restart after Windows Update.

## OCR quality gate

Before hosted processing, create a local evaluation set using copies or purpose-made samples that contain no secrets or unnecessary personal information. Do not commit production images.

The builder must define and report:

- character error rate on representative printed text
- percentage of document pages with nonblank output
- orientation success for portrait, landscape, and rotated photos
- processing time on the actual laptop CPU
- peak memory
- behavior for blur, glare, shadows, cropped pages, handwriting, and low contrast

Initial recommendation, subject to measured results:

- English printed documents only.
- PaddleOCR mobile model for the first CPU benchmark.
- Show a `Needs attention` status when extraction fails or confidence is below a documented operational threshold.
- Do not invent a confidence threshold in code without documenting the benchmark evidence and owner approval.

## Admin dashboard changes

On each recorded attachment, show:

- `Pending`, `Processing`, `Extracted`, `Needs attention`, or `Not requested`
- engine/model version
- extraction completion time
- average confidence when provided
- extracted text in a clearly labeled **Machine-extracted text** section
- a Copy button

Do not mix OCR text into the official saved form answers. Do not make machine text look like a human-approved transcription. Human editing remains disabled until authenticated attribution is available.

Add an admin worker-health view showing last heartbeat, software/model version, last success, current job, pending count, retry count, and dead-letter count. Do not expose credentials or machine-private details.

## Admin bridge and MCP changes

Extend `admin-records` to return extraction summaries and the latest successful immutable result for each attachment. Continue removing storage paths and signed URLs from non-image results.

Update the admin Zod schema and tests. Then:

- Add extraction status to `list_recorded_forms` attachment descriptors.
- Include extraction metadata in `get_recorded_form`.
- Add a new read-only MCP tool:

```text
read_record_text(recordId, attachmentId)
```

The tool returns plain text plus structured metadata: attachment id, source SHA-256, engine/model versions, language, confidence, completion time, and extraction id. It must return an honest `pending`, `failed`, or `not_available` result instead of rerunning OCR on demand.

Keep `read_record_image` unchanged so an agent can compare machine text against the original evidence.

## Failure behavior

- Laptop offline: jobs stay pending; form submission and admin record viewing continue.
- Worker crash during OCR: lease expires and the job becomes claimable again.
- Duplicate completion: the database transaction is idempotent and does not create two success rows for one job attempt.
- Hash mismatch: reject the result, record a safe failure, and do not OCR the bytes.
- Unsupported or corrupt image: record a bounded failure and retry only if the error is considered transient.
- Backend unavailable: worker backs off; it never discards a claimed job intentionally.
- Five failed attempts: move to dead-letter and display `Needs attention`.
- OCR returns no text: store a failed outcome such as `no_text_detected`; do not claim success.
- Model upgrade: use a new `pipeline_key`, enqueue explicitly, preserve prior results, and display which result is current.

## Security and privacy checklist

- No public OCR write endpoint.
- No service-role or Supabase secret key on the laptop.
- No browser or MCP tool can submit OCR results.
- Signed image URLs expire quickly and are never logged.
- Worker receives only one claimed attachment at a time.
- Original object and immutable attachment metadata remain unchanged.
- OCR text is treated as sensitive record data and follows the same facility boundary as its source image.
- RLS is enabled and forced on any table in `public`, with explicit grants.
- Any `SECURITY DEFINER` function has an empty search path, explicit qualification, revoked public execution, and a documented reason.
- Admin dashboard and MCP authentication must be restored before broader or production use; OCR increases the amount of searchable data available through those surfaces.
- Run Supabase database lint/advisors and review Storage, RLS, function grants, and indexes before deployment.

## Phased build

### Phase 0 — baseline and proof set

- Confirm the laptop's Windows version, CPU, RAM, disk, Python support, power settings, and network reliability.
- Create non-production OCR evaluation images.
- Benchmark the candidate PaddleOCR models locally.
- Write the result and recommended model into this document and `docs/DECISIONS.md`.
- No database or hosted changes.

**Exit:** Owner approves the selected model and measured accuracy/speed.

### Phase 1 — database job and extraction foundation

- Add `ocr_jobs`, `document_text_extractions`, and `ocr_workers` through a migration.
- Add eligibility/enqueue trigger and service-only claim/complete/fail transactions.
- Add pgTAP coverage for tenancy, grants, idempotency, leases, retries, immutability, hash binding, and concurrent claim behavior.
- Add a dry-run backfill utility but do not run it against hosted data.

**Exit:** Clean local reset, all database tests, lint, and advisors pass. Owner approves hosted migration.

### Phase 2 — authenticated Edge Function

- Implement worker credential validation and claim/complete/fail/heartbeat actions.
- Test wrong credentials, token rotation, bounds, stale leases, cross-attachment attempts, and safe errors.
- Deploy only after local verification and owner approval.

**Exit:** Hosted function is active; no production job has been processed unless the owner authorizes one test attachment.

### Phase 3 — Windows worker

- Implement download, verification, decoding, OCR, result submission, retry, heartbeat, and safe logging.
- Package the startup Scheduled Task and operational scripts.
- Test restart during a job, network loss, corrupted image, HEIC/HEIF decoding, hash mismatch, and laptop reboot.

**Exit:** One owner-approved test attachment processes end to end and no document image remains on disk.

### Phase 4 — admin and MCP visibility

- Extend `admin-records`, the admin schema, completed-record UI, worker health view, and tests.
- Add `read_record_text` and update MCP documentation.
- Verify an MCP client can list the record, read extracted text, and separately read the source image.

**Exit:** Admin and MCP deployments are healthy and show correct extraction provenance.

### Phase 5 — pilot and operations

- Owner explicitly approves backfill of existing Receiving Documents images.
- Run dry-run, record counts, then enqueue the approved set.
- Monitor pending, retry, dead-letter, latency, accuracy, laptop heartbeat, CPU, memory, and disk for an agreed pilot period.
- Document start/stop, credential rotation, model upgrade, requeue, backup, incident recovery, and laptop replacement.

**Exit:** Owner decides whether to keep the pilot, adjust it, or expand OCR eligibility. Expansion to other forms requires a new decision and scope review.

## Required verification

The builder must run and record actual results for:

- Existing application unit tests, ESLint, TypeScript, and production build.
- Clean local Supabase reset and all pgTAP suites.
- Database lint and warning-level advisors.
- New transaction concurrency and idempotency tests.
- Edge Function authentication and payload-boundary tests.
- Worker unit tests with no production data.
- End-to-end local flow: attachment → job → claim → hash verification → OCR → completion → admin/MCP result.
- Hosted smoke test only with an owner-approved attachment.
- Vercel and Supabase runtime/error logs after deployment.

Never report an OCR accuracy number without the evaluation set size, document types, and measurement method.

## Definition of done

- A newly saved Receiving Documents image creates exactly one eligible OCR job.
- The always-on laptop processes it without inbound network access.
- The laptop holds no Supabase administrator credential.
- The source bytes and SHA-256 are verified before OCR.
- The original image and official record remain immutable.
- A crash or reboot does not lose the job.
- Duplicate requests do not duplicate the accepted extraction.
- Failures are visible and bounded rather than silently discarded.
- The admin page clearly labels and displays machine-extracted text.
- MCP returns stored extraction text and provenance without scraping HTML.
- All shared project documentation describes the deployed behavior and known limits.

## Open decisions for the owner

These do not block Phase 0, but must be resolved before the named phase:

1. Exact laptop and Windows version — needed in Phase 0.
2. Whether documents are English-only — needed before model selection.
3. Minimum acceptable OCR accuracy and processing time — needed at the Phase 0 exit.
4. Whether existing images should be backfilled — needed before Phase 5.
5. Who may correct OCR text and whether correction needs approval — deferred until login is selected.
6. How long extracted text and failed-attempt metadata must be retained — needed before production release.
7. Whether OCR should later expand beyond Receiving Documents — separate owner decision after the pilot.

## Reference material

- Project memory: `CLAUDE.md`
- Current architecture: `docs/ARCHITECTURE.md`
- Current decisions: `docs/DECISIONS.md`
- Supabase Queues overview, evaluated but not selected for the first slice: <https://supabase.com/docs/guides/queues>
- Supabase Edge Function authentication: <https://supabase.com/docs/guides/functions/auth>
- PaddleOCR installation: <https://www.paddleocr.ai/main/en/version3.x/installation.html>
- PaddleOCR Windows and model guidance: <https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/FAQ.en.md>

