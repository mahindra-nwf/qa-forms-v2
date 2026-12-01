# Feature map

Status values: `working-demo`, `foundation`, `planned`, `blocked`, `retired`.

| Area | Feature | Status | Current implementation | Planned phase |
|---|---|---:|---|---:|
| Navigation | Region and line selection | working-demo | Root `public/index.html` reads region JSON through `server.js`; GitHub Pages uses generated static JSON. | 3 |
| Hosting | Vercel frontend | foundation | The approved root interface is live as a read-only static site at `https://qa-forms-khaki.vercel.app`. Automatic deployment from `main` is pending installation of the Vercel GitHub integration. | 3 |
| Forms | Existing JSON form definitions | working-demo | Real forms live under `regions/*/logs`, `plant/`, and `forms/samples/`. | 3 |
| Forms | Paper-sheet and card rendering | working-demo | Root demo renders the approved layouts; entries are not persisted. | 3 |
| Forms | Validated, versioned form schema | foundation | Receiving Documents is the pilot: version 1 remains immutable and retired; version 2 requires a delivery-document photo. Other field types and forms remain to be added. | 3 |
| Forms | Receiving Documents definition | foundation | Published version 2 is assigned to Receiving & Shipping, classified as internal tracking, configured to save without approval, and accepts the required typed uploader name without login. At least one delivery-document photo is required; accepted formats and limits remain to be selected. | 3–4 |
| Backend | Next.js backend foundation | foundation | `app/` contains Supabase clients, the health route, tests, and CI. The temporary replacement frontend shell was removed. | 1 |
| Backend | Local Supabase stack | foundation | `supabase/config.jsonc` is initialized; startup verification is tracked in the phase report/change log. | 1 |
| Backend | Hosted Supabase project | foundation | Dedicated `qa-forms` project `fhmcntcvvcwxmikipjgu` is active in `us-west-1`; Phase 2 tenancy migration and RLS are deployed. | 2 |
| Identity | Organizations, facilities, profiles, memberships | foundation | Migration, RLS, and explicit grants are deployed locally and to hosted `qa-forms`; two-tenant isolation tests pass locally. Hosted production identities remain empty because login design is deferred. | 2 |
| Identity | Configurable regions and assignments | foundation | Regions are rows, not separate databases or tables; operators can read only assigned regions. The hosted database now contains the Receiving & Shipping region. | 2 |
| Identity | Shared-device login | planned | The owner deferred the login experience. Existing username/PIN routes are provisional, disconnected, and must not be treated as final. | 2 |
| Identity | QA/admin authentication and MFA | planned | Database MFA enforcement exists locally, but enrollment and sign-in design are deferred with the overall login decision. | 2 |
| Identity | Admin-created users | planned | Server-side provisioning scaffolding exists, but first-admin setup and user-management UI are deferred with login. | 2 |
| Records | Draft save | planned | Demo inputs are temporary and the Save button is disabled. | 4 |
| Records | Human approval gate | planned | Drafts will save immediately but become immutable official records only after authorized human approval. | 4 |
| Records | Submit, append-only revisions, signatures, audit events | planned | Not implemented; Phase 4 will preserve rejected and corrected revisions. | 4 |
| Records | Photo and document attachments | planned | During the hybrid rollout, forms with a paper counterpart require at least one clear completed-paper-log photo. `noPaper` forms are excluded; Receiving Documents instead requires a delivery-document photo. The demo can preview local images, but private Supabase Storage is not connected. | 4 |
| Records | Immutable recorded-form index | foundation | `log_records` preserves the exact region, template version, answers, attribution, event/receipt times, source, and idempotency key. Records and attachment metadata cannot be updated or deleted. Submission transactions and revision chains remain Phase 4 work. | 4 |
| Admin | Protected recorded-form browser | foundation | `https://qa-forms-admin.vercel.app` mirrors the existing region/log folders and renders each stored snapshot using its exact form version. Vercel Authentication protects every URL; the verified current state is empty because public saving is not connected. | 4 |
| QA | Review, deviations, corrective actions | planned | Not implemented. | 5 |
| Scheduling | Requirements and expected checks | planned | Not implemented. | 5 |
| Audit | Search, lot history, PDF/CSV/audit package export | planned | Not implemented. | 6 |
| Offline | Per-user local drafts and sync states | planned | D3 is conservatively assumed unreliable; target is immediately after Phase 4. | 7 |
| Operations | Backups, restore test, monitoring, staging, cutover | planned | Not implemented. | 8 |
| Documentation | Cross-agent project memory and change history | foundation | `CLAUDE.md`, this feature map, architecture, decisions, and change log are required maintenance artifacts. | 1 |

## Dependency order

`foundation → identity/tenancy → form engine → immutable records → scheduling/QA → audit exports → offline → release readiness`
