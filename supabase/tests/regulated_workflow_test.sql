BEGIN;
SELECT plan(53);

SELECT has_table('public', 'record_workflows', 'record workflows table exists');
SELECT has_table('public', 'record_revisions', 'record revisions table exists');
SELECT has_table('public', 'record_signatures', 'record signatures table exists');
SELECT has_table('public', 'record_reviews', 'record reviews table exists');
SELECT has_table('public', 'regulated_record_attachments', 'regulated attachments table exists');
SELECT has_table('public', 'record_audit_events', 'record audit events table exists');

SELECT ok(
  (
    SELECT bool_and(class.relrowsecurity)
    FROM pg_class class
    JOIN pg_namespace namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'public'
      AND class.relname IN (
        'record_workflows',
        'record_revisions',
        'record_signatures',
        'record_reviews',
        'regulated_record_attachments',
        'record_audit_events'
      )
  ),
  'RLS is enabled on every regulated workflow table'
);

SELECT ok(
  NOT has_function_privilege('authenticated', 'public.save_regulated_draft(uuid,uuid,uuid,uuid,uuid,uuid,uuid,timestamptz,jsonb,integer,uuid)', 'EXECUTE'),
  'authenticated clients cannot call draft save directly'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.submit_regulated_draft(uuid,uuid,integer,uuid,timestamptz,jsonb)', 'EXECUTE'),
  'authenticated clients cannot call regulated submit directly'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.submit_regulated_correction(uuid,uuid,integer,timestamptz,jsonb,text,uuid,timestamptz,jsonb)', 'EXECUTE'),
  'authenticated clients cannot call correction directly'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.review_regulated_revision(uuid,uuid,uuid,text,text,uuid,timestamptz)', 'EXECUTE'),
  'authenticated clients cannot call review directly'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.verify_regulated_revision_chain(uuid)', 'EXECUTE'),
  'authenticated clients cannot call chain verification directly'
);
SELECT ok(
  has_function_privilege('service_role', 'public.save_regulated_draft(uuid,uuid,uuid,uuid,uuid,uuid,uuid,timestamptz,jsonb,integer,uuid)', 'EXECUTE'),
  'service role can save a validated draft'
);
SELECT ok(
  has_function_privilege('service_role', 'public.submit_regulated_draft(uuid,uuid,integer,uuid,timestamptz,jsonb)', 'EXECUTE'),
  'service role can submit a validated revision'
);
SELECT ok(
  has_function_privilege('service_role', 'public.submit_regulated_correction(uuid,uuid,integer,timestamptz,jsonb,text,uuid,timestamptz,jsonb)', 'EXECUTE'),
  'service role can submit a validated correction'
);
SELECT ok(
  has_function_privilege('service_role', 'public.review_regulated_revision(uuid,uuid,uuid,text,text,uuid,timestamptz)', 'EXECUTE'),
  'service role can perform a validated review'
);
SELECT ok(
  has_function_privilege('service_role', 'public.verify_regulated_revision_chain(uuid)', 'EXECUTE'),
  'service role can verify the revision hash chain'
);

INSERT INTO auth.users (
  id, aud, role, email, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, is_sso_user, is_anonymous
)
VALUES
  ('31000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'workflow-operator@example.invalid', '{}', '{}', now(), now(), false, false),
  ('31000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'workflow-qa1@example.invalid', '{}', '{}', now(), now(), false, false),
  ('31000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'workflow-qa2@example.invalid', '{}', '{}', now(), now(), false, false),
  ('31000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'workflow-other@example.invalid', '{}', '{}', now(), now(), false, false);

INSERT INTO public.profiles (id, username, display_name, auth_mode)
VALUES
  ('31000000-0000-0000-0000-000000000001', 'workflow-operator', 'Workflow Operator', 'operator_pin'),
  ('31000000-0000-0000-0000-000000000002', null, 'Workflow QA One', 'email_password'),
  ('31000000-0000-0000-0000-000000000003', null, 'Workflow QA Two', 'email_password'),
  ('31000000-0000-0000-0000-000000000004', 'workflow-other', 'Other Operator', 'operator_pin');

INSERT INTO public.facility_memberships (organization_id, facility_id, user_id, role)
VALUES
  ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', '31000000-0000-0000-0000-000000000001', 'operator'),
  ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', '31000000-0000-0000-0000-000000000002', 'qa'),
  ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', '31000000-0000-0000-0000-000000000003', 'qa'),
  ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', '31000000-0000-0000-0000-000000000004', 'operator');

INSERT INTO public.region_assignments (organization_id, facility_id, region_id, user_id)
SELECT
  region.organization_id,
  region.facility_id,
  region.id,
  '31000000-0000-0000-0000-000000000001'::uuid
FROM public.regions region
WHERE region.organization_id = '10000000-0000-0000-0000-000000000001'
  AND region.code = 'RM1';

CREATE TEMPORARY TABLE workflow_test_state (
  workflow_id uuid,
  initial_revision_id uuid,
  correction_revision_id uuid
);

INSERT INTO workflow_test_state (workflow_id)
SELECT public.save_regulated_draft(
  null,
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000010',
  (SELECT id FROM public.regions WHERE organization_id = '10000000-0000-0000-0000-000000000001' AND code = 'RM1'),
  (SELECT id FROM public.form_templates WHERE key = 'rm1-walmart-packaging-xray-060'),
  (
    SELECT version.id
    FROM public.form_versions version
    JOIN public.form_templates template ON template.id = version.form_template_id
    WHERE template.key = 'rm1-walmart-packaging-xray-060'
      AND version.status = 'published'
  ),
  '31000000-0000-0000-0000-000000000001',
  now(),
  '{"temperature":40}'::jsonb,
  0,
  '41000000-0000-0000-0000-000000000001'
);

SELECT ok((SELECT workflow_id IS NOT NULL FROM workflow_test_state), 'draft save creates a workflow');
SELECT is(
  (SELECT status FROM public.record_workflows WHERE id = (SELECT workflow_id FROM workflow_test_state)),
  'draft',
  'new workflow is visibly a draft'
);
SELECT is(
  (SELECT draft_revision FROM public.record_workflows WHERE id = (SELECT workflow_id FROM workflow_test_state)),
  1,
  'new workflow starts at draft revision 1'
);
SELECT is(
  public.save_regulated_draft(
    null,
    '10000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000010',
    (SELECT id FROM public.regions WHERE organization_id = '10000000-0000-0000-0000-000000000001' AND code = 'RM1'),
    (SELECT id FROM public.form_templates WHERE key = 'rm1-walmart-packaging-xray-060'),
    (
      SELECT version.id FROM public.form_versions version
      JOIN public.form_templates template ON template.id = version.form_template_id
      WHERE template.key = 'rm1-walmart-packaging-xray-060' AND version.status = 'published'
    ),
    '31000000-0000-0000-0000-000000000001',
    now(),
    '{"temperature":999}'::jsonb,
    0,
    '41000000-0000-0000-0000-000000000001'
  ),
  (SELECT workflow_id FROM workflow_test_state),
  'duplicate draft create returns the original workflow'
);
SELECT is(
  (SELECT count(*) FROM public.record_audit_events WHERE idempotency_key = '41000000-0000-0000-0000-000000000001'),
  1::bigint,
  'duplicate draft create writes one audit event'
);

SELECT throws_ok(
  format(
    'select public.save_regulated_draft(%L,%L,%L,%L,%L,%L,%L,now(),%L::jsonb,99,%L)',
    (SELECT workflow_id FROM workflow_test_state),
    '10000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000010',
    (SELECT id FROM public.regions WHERE organization_id = '10000000-0000-0000-0000-000000000001' AND code = 'RM1'),
    (SELECT id FROM public.form_templates WHERE key = 'rm1-walmart-packaging-xray-060'),
    (
      SELECT version.id FROM public.form_versions version
      JOIN public.form_templates template ON template.id = version.form_template_id
      WHERE template.key = 'rm1-walmart-packaging-xray-060' AND version.status = 'published'
    ),
    '31000000-0000-0000-0000-000000000001',
    '{"temperature":41}',
    '41000000-0000-0000-0000-000000000002'
  ),
  '40001',
  'stale draft revision',
  'stale draft saves are rejected'
);

SELECT public.save_regulated_draft(
  (SELECT workflow_id FROM workflow_test_state),
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000010',
  (SELECT id FROM public.regions WHERE organization_id = '10000000-0000-0000-0000-000000000001' AND code = 'RM1'),
  (SELECT id FROM public.form_templates WHERE key = 'rm1-walmart-packaging-xray-060'),
  (
    SELECT version.id FROM public.form_versions version
    JOIN public.form_templates template ON template.id = version.form_template_id
    WHERE template.key = 'rm1-walmart-packaging-xray-060' AND version.status = 'published'
  ),
  '31000000-0000-0000-0000-000000000001',
  now(),
  '{"temperature":40,"lot":"A1"}'::jsonb,
  1,
  '41000000-0000-0000-0000-000000000003'
);
SELECT is(
  (SELECT draft_revision FROM public.record_workflows WHERE id = (SELECT workflow_id FROM workflow_test_state)),
  2,
  'valid draft save advances the expected revision'
);

SELECT throws_ok(
  format(
    'select public.submit_regulated_draft(%L,%L,2,%L,now(),%L::jsonb)',
    (SELECT workflow_id FROM workflow_test_state),
    '31000000-0000-0000-0000-000000000001',
    '41000000-0000-0000-0000-000000000004',
    '[]'
  ),
  '23514',
  'a completed paper-log photo is required',
  'regulated submission requires the hybrid paper-log photo'
);

UPDATE workflow_test_state
SET initial_revision_id = public.submit_regulated_draft(
  workflow_id,
  '31000000-0000-0000-0000-000000000001',
  2,
  '41000000-0000-0000-0000-000000000005',
  now(),
  jsonb_build_array(
    jsonb_build_object(
      'field_id', 'paperLog',
      'purpose', 'paper_log',
      'storage_path',
        '10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/regulated/' || workflow_id::text || '/paper.jpg',
      'file_name', 'paper.jpg',
      'content_type', 'image/jpeg',
      'byte_size', 1000,
      'sha256', repeat('a', 64)
    )
  )
);

SELECT ok((SELECT initial_revision_id IS NOT NULL FROM workflow_test_state), 'submit creates an immutable initial revision');
SELECT is(
  (SELECT status FROM public.record_workflows WHERE id = (SELECT workflow_id FROM workflow_test_state)),
  'submitted',
  'submitted workflow awaits human review'
);
SELECT is((SELECT count(*) FROM public.record_revisions), 1::bigint, 'one initial revision is stored');
SELECT is(
  (SELECT count(*) FROM public.record_signatures WHERE meaning = 'performed_by'),
  1::bigint,
  'initial revision has a fresh performed-by signature'
);
SELECT is((SELECT count(*) FROM public.regulated_record_attachments), 1::bigint, 'paper photo metadata is bound to the revision');
SELECT is((SELECT count(*) FROM public.record_audit_events), 3::bigint, 'draft create, save, and submit are audited');
SELECT ok(
  public.verify_regulated_revision_chain((SELECT workflow_id FROM workflow_test_state)),
  'single-revision hash chain verifies'
);

SELECT is(
  public.review_regulated_revision(
    (SELECT workflow_id FROM workflow_test_state),
    (SELECT initial_revision_id FROM workflow_test_state),
    '31000000-0000-0000-0000-000000000002',
    'needs_correction',
    'Correct the recorded temperature.',
    '41000000-0000-0000-0000-000000000006',
    now()
  ),
  (SELECT initial_revision_id FROM workflow_test_state),
  'authorized QA can reject the submitted revision'
);
SELECT is(
  (SELECT status FROM public.record_workflows WHERE id = (SELECT workflow_id FROM workflow_test_state)),
  'needs_correction',
  'rejected workflow waits for correction'
);
SELECT is((SELECT decision FROM public.record_reviews), 'needs_correction', 'rejection decision is append-only');
SELECT is(
  (SELECT count(*) FROM public.record_signatures WHERE meaning = 'verified_by'),
  1::bigint,
  'review decision has its own signature'
);

UPDATE workflow_test_state
SET correction_revision_id = public.submit_regulated_correction(
  workflow_id,
  '31000000-0000-0000-0000-000000000002',
  1,
  now(),
  '{"temperature":41,"lot":"A1"}'::jsonb,
  'Corrected the transcription from the paper log.',
  '41000000-0000-0000-0000-000000000007',
  now(),
  jsonb_build_array(
    jsonb_build_object(
      'field_id', 'paperLog',
      'purpose', 'paper_log',
      'storage_path',
        '10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/regulated/' || workflow_id::text || '/paper-corrected.jpg',
      'file_name', 'paper-corrected.jpg',
      'content_type', 'image/jpeg',
      'byte_size', 1200,
      'sha256', repeat('b', 64)
    )
  )
);

SELECT ok((SELECT correction_revision_id IS NOT NULL FROM workflow_test_state), 'an approver may submit a correction');
SELECT is((SELECT count(*) FROM public.record_revisions), 2::bigint, 'correction appends a second revision');
SELECT ok(
  public.verify_regulated_revision_chain((SELECT workflow_id FROM workflow_test_state)),
  'two-revision hash chain verifies'
);

SELECT throws_ok(
  format(
    'select public.review_regulated_revision(%L,%L,%L,%L,%L,%L,now())',
    (SELECT workflow_id FROM workflow_test_state),
    (SELECT correction_revision_id FROM workflow_test_state),
    '31000000-0000-0000-0000-000000000002',
    'approved',
    'Looks correct',
    '41000000-0000-0000-0000-000000000008'
  ),
  '42501',
  'a revision creator cannot approve or review their own revision',
  'the correcting approver cannot approve their own correction'
);

SELECT is(
  public.review_regulated_revision(
    (SELECT workflow_id FROM workflow_test_state),
    (SELECT correction_revision_id FROM workflow_test_state),
    '31000000-0000-0000-0000-000000000003',
    'approved',
    'Correction verified against the paper log.',
    '41000000-0000-0000-0000-000000000009',
    now()
  ),
  (SELECT correction_revision_id FROM workflow_test_state),
  'a different authorized QA person approves the correction'
);
SELECT is(
  (SELECT status FROM public.record_workflows WHERE id = (SELECT workflow_id FROM workflow_test_state)),
  'approved',
  'approved workflow becomes official'
);
SELECT ok(
  (SELECT official_log_record_id IS NOT NULL FROM public.record_workflows WHERE id = (SELECT workflow_id FROM workflow_test_state)),
  'approval creates the immutable admin record snapshot'
);
SELECT is(
  (SELECT (answers ->> 'temperature')::integer FROM public.log_records),
  41,
  'official snapshot contains the approved corrected answer'
);
SELECT is((SELECT count(*) FROM public.record_signatures), 4::bigint, 'every performed, reviewed, corrected, and approved action has its own signature');
SELECT is((SELECT count(*) FROM public.record_reviews), 2::bigint, 'both review decisions remain in history');

SELECT throws_ok(
  $$UPDATE public.record_revisions SET answers = '{}'::jsonb$$,
  '55000',
  'submitted revisions, signatures, reviews, attachments, and audit events are immutable',
  'submitted revisions cannot be updated'
);
SELECT throws_ok(
  $$DELETE FROM public.record_signatures$$,
  '55000',
  'submitted revisions, signatures, reviews, attachments, and audit events are immutable',
  'signatures cannot be deleted'
);
SELECT throws_ok(
  $$UPDATE public.record_audit_events SET details = '{}'::jsonb$$,
  '55000',
  'submitted revisions, signatures, reviews, attachments, and audit events are immutable',
  'audit events cannot be changed'
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"31000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}', true);
SELECT is((SELECT count(*) FROM public.record_workflows), 1::bigint, 'record creator can read their own workflow');

SELECT set_config('request.jwt.claims', '{"sub":"31000000-0000-0000-0000-000000000004","role":"authenticated","aal":"aal1"}', true);
SELECT is((SELECT count(*) FROM public.record_workflows), 0::bigint, 'another operator cannot read the workflow');

SELECT set_config('request.jwt.claims', '{"sub":"31000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal1"}', true);
SELECT is((SELECT count(*) FROM public.record_workflows), 0::bigint, 'QA cannot read regulated workflows before MFA');

SELECT set_config('request.jwt.claims', '{"sub":"31000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}', true);
SELECT is((SELECT count(*) FROM public.record_workflows), 1::bigint, 'QA with MFA can read facility workflows');

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
