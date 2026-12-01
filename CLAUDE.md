# QA Forms v2 — shared project memory

This file is the entry point for every AI agent and human contributor. Claude reads it automatically; Codex is directed here by `AGENTS.md`.

## Required workflow

1. Read this file, `docs/FEATURE_MAP.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, and the newest entries in `docs/CHANGELOG.md` before changing the project.
2. Read `docs/BUILD_PLAN.md` before starting a new phase. Work on one phase at a time and stop for owner approval at the phase boundary.
3. Extend the existing implementation. Do not silently replace working features or invent food-safety limits, schedules, corrective actions, or compliance claims.
4. For every meaningful change, update in the same commit:
   - `docs/FEATURE_MAP.md` when feature status or scope changes.
   - `docs/CHANGELOG.md` with the date, agent, reason, files/schema affected, and actual verification performed.
   - `docs/DECISIONS.md` when an assumption or architectural/product decision changes.
   - `docs/ARCHITECTURE.md` when data flow, boundaries, deployment, security, or dependencies change.
5. Never commit passwords, API secrets, service-role keys, production data, staff PINs, or personal data. Commit only `.env.example` placeholders.
6. Report tests honestly. A test is not passing unless it was run and its actual result was observed.

## Current state

- Current phase: **Phase 3 in progress — Receiving & Shipping / Receiving Documents is the pilot versioned form; login design remains deferred by the owner**.
- Approved frontend: root `server.js` + `public/` + JSON files under `regions/`, `plant/`, and `forms/`. This is the product UI baseline and must be extended, not visually replaced.
- Backend foundation: `app/`, a Next.js App Router service with strict TypeScript, Supabase clients, health/auth/admin routes, and no replacement home page.
- Backend platform: Supabase. Local development configuration is under `supabase/`. Hosted project: `qa-forms`, reference `fhmcntcvvcwxmikipjgu`, region `us-west-1`. Do not use or modify the unrelated NutriLabel projects for this application.
- Frontend hosting: Vercel builds the approved root interface with `node build-static.js` and publishes `_site/`. GitHub Pages may remain available during the transition, but Vercel is the owner-selected frontend host.
- Canonical feature status: `docs/FEATURE_MAP.md`.
- Chronological project record: `docs/CHANGELOG.md`.
- Regulatory design baseline: `docs/REGULATORY_FOUNDATION.md`.
- Login rule: do not connect, expand, or treat the provisional login routes as final until the owner selects the login experience.
- Form-engine pilot: hosted Receiving Documents template `receiving-documents`, immutable version 1 retired and version 2 published, assigned to `RECEIVING-SHIPPING`, classified as `internal_tracking`, configured to save without approval, and accepts a required typed uploader name without login. Version 2 requires at least one delivery-document photo.
- Hybrid rollout rule: every digital form with a paper counterpart requires at least one clear photo of the completed paper log. Forms explicitly marked `noPaper`, including Receiving Documents, do not require a separate paper-log photo. Published definitions are immutable; changes create a new version.

## Phase boundary rule

At the end of a phase, document files changed, migrations, working features, actual test results, known gaps, open decisions, and the next phase. Then stop and wait for the owner to approve the next phase.
