# Thumbnail Preview TDD Evidence

## User journey

As an admin reviewer, I want the record list to load lightweight image previews while keeping the original image available on click, so that browsing documents is faster without changing stored image quality.

## RED/GREEN evidence

| Guarantee | Test or validation | Result |
|---|---|---|
| Escaped signed image URLs are normalized, deduplicated, and limited for the local preview page | `npm test -- thumbnail-source.test.ts` before implementation | RED: module not found |
| The same URL extraction behavior works after implementation | `npm test -- thumbnail-source.test.ts` | GREEN: 1 test passed |
| Preview URLs use Supabase image transformation while the anchor keeps the original URL | `src/lib/admin/image-url.test.ts` | GREEN in full suite |
| Local preview page renders transformed previews and original links | `Invoke-WebRequest http://localhost:3000/admin/thumbnail-preview` | PASS: 48 previews, both URL forms present |

## Final validation

- `npm test` — 11 test files and 42 tests passed.
- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run build` — passed.

## Coverage and known gaps

Coverage was not run because the repository has no Vitest coverage provider installed and no coverage script configured. Browser-level E2E automation is also not configured. The local preview page is development-only and reads the current public testing page; it was not deployed.

## Checkpoint note

Checkpoint commits were not created because the active branch already contains unrelated uncommitted application changes. Creating commits would risk capturing work outside this TDD cycle.
