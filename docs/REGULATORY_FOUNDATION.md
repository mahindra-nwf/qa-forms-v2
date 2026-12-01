# Regulatory record foundation

Status: design baseline for development; not a compliance certification
Last reviewed: 2026-12-01

This document records the rules the application architecture must preserve as regions, forms, and workflows change. Facility QA or a qualified regulatory specialist must determine which requirements apply to each real record category before paper records are retired.

## Permanent system rules

1. Regions, products, equipment, forms, and requirements are configurable data. Adding or retiring them must not require separate databases or replacement record tables. Regions are never deleted; retirement only hides them from new work while preserving historical references.
2. Every saved draft is attributable and visibly non-official.
3. Submission creates a locked snapshot for review.
4. Only an authorized human approval can create an official record.
5. The creator cannot approve the same regulatory revision. Approval is limited to QA, admins, or a designated trained verifier.
6. Approved records are never overwritten or deleted through the application. Corrections create a new revision with a reason and require new approval.
7. An approver may correct a rejected submitted record. The original revision remains unchanged, and the corrected revision records the approver as the correcting person with the reason and changed fields. A different authorized person must approve that corrected revision.
8. Every official entry preserves facility, region, form version, product/lot when applicable, performer, event time, server receipt time, reviewer, signatures, and the complete revision history.
9. Retention is configured by record category. The application keeps the longest applicable period and performs no automatic regulatory-record deletion in version 1.
10. Records must remain searchable, human-readable, exportable, and available for official review within the applicable time limit.
11. Access control, release validation, training, change control, backup/restore evidence, and operating procedures are part of the system—not optional paperwork added at the end.
12. During the hybrid rollout, every digital form with a paper counterpart requires at least one clear photo of the completed paper log. The image preserves the parallel paper trail but does not replace required digital data, attribution, approval, or audit controls. Forms explicitly marked `noPaper` are excluded.

## Current federal baseline

- **FDA preventive controls, 21 CFR Part 117 Subpart F:** records may be electronic; they must contain actual values and observations, be accurate and legible, be created concurrently, and identify the facility, date/time, performer, and product/lot where appropriate. Required records are generally retained at least two years and must be promptly available for official review. Part 117-only electronic records are expressly exempt from Part 11, but a record required by another rule may still be subject to Part 11.
- **FDA Seafood HACCP, 21 CFR Part 123:** records include processor identity, date/time, performer signature or initials, and product/production code where appropriate; information is entered when observed. Computer records require controls protecting electronic data and signatures. Frozen-product records are generally retained at least two years and must be available for official review and copying.
- **FSIS HACCP, 9 CFR 417.5:** entries are made when events occur, include date/time and employee signature or initials, and computer records require electronic-data and signature integrity. Frozen-product HACCP records are retained at least two years and off-site records must be retrievable onsite within 24 hours when permitted.
- **FSIS Sanitation SOPs, 9 CFR 416.16:** daily implementation, monitoring, and corrective-action records are authenticated by responsible employees; computer records require integrity controls. These records are retained at least six months and must meet onsite/24-hour availability requirements.

## Applicability work still required

Before each form can become official, QA must record:

- governing program and citation;
- whether the record is HACCP, SSOP, preventive-control, traceability, quality-only, or another category;
- required fields, actual-value expectations, event timing, review timing, and signature meaning;
- approved limits, frequencies, deviations, and corrective-action text;
- retention period and official-review availability requirement;
- whether FDA Part 11 applies independently of Part 117;
- the qualified people assigned to the approved QA, admin, or designated-trained-verifier roles.

## Primary sources

- 21 CFR Part 11: https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11
- 21 CFR Part 117 Subpart F: https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-117/subpart-F
- 21 CFR Part 123: https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-123
- 9 CFR 417.5: https://www.ecfr.gov/current/title-9/chapter-III/subchapter-E/part-417/section-417.5
- 9 CFR 416.16: https://www.ecfr.gov/current/title-9/chapter-III/subchapter-E/part-416/section-416.16
- FDA Part 11 scope guidance: https://www.fda.gov/regulatory-information/search-fda-guidance-documents/part-11-electronic-records-electronic-signatures-scope-and-application
