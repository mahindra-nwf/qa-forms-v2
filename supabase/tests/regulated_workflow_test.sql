BEGIN;
SELECT plan(90);

SELECT has_table('public', 'record_workflows', 'record workflows table exists');
SELECT has_table('public', 'record_revisions', 'record revisions table exists');
SELECT has_table('public', 'record_signatures', 'record signatures table exists');
SELECT has_table('public', 'record_reviews', 'record reviews table exists');
SELECT has_table('public', 'regulated_record_attachments', 'regulated attachments table exists');
SELECT has_table('public', 'record_audit_events', 'record audit events table exists');
SELECT has_table('public', 'regulated_upload_reservations', 'regulated upload reservation table exists');
SELECT has_column('public', 'regulated_upload_reservations', 'field_path', 'upload reservations retain an exact field path');
SELECT has_column('public', 'regulated_record_attachments', 'field_path', 'revision attachments retain an exact field path');
SELECT has_column('public', 'record_attachments', 'field_path', 'official attachments retain an exact field path');
SELECT has_trigger(
  'public',
  'record_workflows',
  'validate_workflow_draft_answers_trigger',
  'draft answer validation is enforced by the database'
);
SELECT has_trigger(
  'public',
  'record_revisions',
  'validate_submitted_revision_answers_trigger',
  'submitted answer validation is enforced by the database'
);
SELECT has_trigger(
  'public',
  'regulated_record_attachments',
  'validate_regulated_attachment_field_trigger',
  'regulated attachment fields are checked against the form version'
);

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
        'record_audit_events',
        'regulated_upload_reservations'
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
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.assert_form_answers_match_version(uuid,jsonb,boolean)', 'EXECUTE'),
  'authenticated clients cannot call the form answer validator directly'
);
SELECT ok(
  has_function_privilege('service_role', 'public.assert_form_answers_match_version(uuid,jsonb,boolean)', 'EXECUTE'),
  'service code can validate an answer snapshot before a write'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.reserve_regulated_upload(uuid,uuid,text,text,text,text,bigint,text,uuid)', 'EXECUTE'),
  'authenticated clients cannot reserve regulated uploads directly'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.verify_regulated_upload(uuid,text,bigint,text)', 'EXECUTE'),
  'authenticated clients cannot mark regulated uploads as verified'
);
SELECT ok(
  has_function_privilege('service_role', 'public.reserve_regulated_upload(uuid,uuid,text,text,text,text,bigint,text,uuid)', 'EXECUTE'),
  'service code can reserve a scoped regulated upload'
);
SELECT ok(
  has_function_privilege('service_role', 'public.verify_regulated_upload(uuid,text,bigint,text)', 'EXECUTE'),
  'service code can record its independent object verification'
);

CREATE TEMPORARY TABLE form_validation_versions AS
SELECT
  template.key,
  version.id
FROM public.form_templates template
JOIN public.form_versions version ON version.form_template_id = template.id
WHERE version.status = 'published'
  AND template.key IN (
    'rm1-label-sign-out-091',
    'floater-daily-ssop-inspection-056a',
    'floater-daily-ssop-inspection-056b'
  );

SELECT lives_ok(
  format(
    'select public.assert_form_answers_match_version(%L,%L::jsonb,false)',
    (SELECT id FROM form_validation_versions WHERE key = 'rm1-label-sign-out-091'),
    '{}'
  ),
  'an incomplete draft may omit required answers'
);
SELECT throws_ok(
  format(
    'select public.assert_form_answers_match_version(%L,%L::jsonb,false)',
    (SELECT id FROM form_validation_versions WHERE key = 'rm1-label-sign-out-091'),
    '{"notAField":"value"}'
  ),
  '23514',
  'unknown or non-answer form field: notAField',
  'drafts reject fields outside the exact published version'
);
SELECT throws_ok(
  format(
    'select public.assert_form_answers_match_version(%L,%L::jsonb,true)',
    (SELECT id FROM form_validation_versions WHERE key = 'rm1-label-sign-out-091'),
    '{}'
  ),
  '23514',
  'required form field is missing: date',
  'complete snapshots require every published required field'
);
SELECT lives_ok(
  format(
    'select public.assert_form_answers_match_version(%L,%L::jsonb,true)',
    (SELECT id FROM form_validation_versions WHERE key = 'rm1-label-sign-out-091'),
    '{"date":"2026-12-01","labels":[{"masterLabel":"Y","timeOut":"13:45"}]}'
  ),
  'a complete snapshot accepts valid scalar and table values'
);
SELECT throws_ok(
  format(
    'select public.assert_form_answers_match_version(%L,%L::jsonb,true)',
    (SELECT id FROM form_validation_versions WHERE key = 'rm1-label-sign-out-091'),
    '{"date":"2026-02-30"}'
  ),
  '23514',
  'date must be a date in YYYY-MM-DD format',
  'date answers must use the published machine-readable format'
);
SELECT throws_ok(
  format(
    'select public.assert_form_answers_match_version(%L,%L::jsonb,true)',
    (SELECT id FROM form_validation_versions WHERE key = 'rm1-label-sign-out-091'),
    '{"date":"2026-12-01","labels":[{"masterLabel":"Maybe"}]}'
  ),
  '23514',
  'labels[1].masterLabel must use a published option',
  'table select and pass-fail values cannot invent new options'
);
SELECT throws_ok(
  format(
    'select public.assert_form_answers_match_version(%L,%L::jsonb,true)',
    (SELECT id FROM form_validation_versions WHERE key = 'floater-daily-ssop-inspection-056b'),
    '{"preop":[{"result":"Accept"}]}'
  ),
  '23514',
  'table preop must contain exactly 4 fixed rows',
  'fixed-row evidence cannot silently omit published inspection items'
);
SELECT throws_ok(
  format(
    'select public.assert_form_answers_match_version(%L,%L::jsonb,false)',
    (SELECT id FROM form_validation_versions WHERE key = 'floater-daily-ssop-inspection-056a'),
    '{"preop":{"a":{"rice":"yes"}}}'
  ),
  '23514',
  'invalid matrix mark: preop.a.rice',
  'matrix marks use the canonical checked or attention values'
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
  correction_revision_id uuid,
  initial_upload_id uuid,
  correction_upload_id uuid
);

INSERT INTO workflow_test_state (workflow_id)
SELECT public.save_regulated_draft(
  null,
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000010',
  (SELECT id FROM public.regions WHERE organization_id = '10000000-0000-0000-0000-000000000001' AND code = 'RM1'),
  (SELECT id FROM public.form_templates WHERE key = 'rm1-label-sign-out-091'),
  (
    SELECT version.id
    FROM public.form_versions version
    JOIN public.form_templates template ON template.id = version.form_template_id
    WHERE template.key = 'rm1-label-sign-out-091'
      AND version.status = 'published'
  ),
  '31000000-0000-0000-0000-000000000001',
  now(),
  '{}'::jsonb,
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
    (SELECT id FROM public.form_templates WHERE key = 'rm1-label-sign-out-091'),
    (
      SELECT version.id FROM public.form_versions version
      JOIN public.form_templates template ON template.id = version.form_template_id
      WHERE template.key = 'rm1-label-sign-out-091' AND version.status = 'published'
    ),
    '31000000-0000-0000-0000-000000000001',
    now(),
    '{"date":"2026-12-01"}'::jsonb,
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
    (SELECT id FROM public.form_templates WHERE key = 'rm1-label-sign-out-091'),
    (
      SELECT version.id FROM public.form_versions version
      JOIN public.form_templates template ON template.id = version.form_template_id
      WHERE template.key = 'rm1-label-sign-out-091' AND version.status = 'published'
    ),
    '31000000-0000-0000-0000-000000000001',
    '{"date":"2026-12-01"}',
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
  (SELECT id FROM public.form_templates WHERE key = 'rm1-label-sign-out-091'),
  (
    SELECT version.id FROM public.form_versions version
    JOIN public.form_templates template ON template.id = version.form_template_id
    WHERE template.key = 'rm1-label-sign-out-091' AND version.status = 'published'
  ),
  '31000000-0000-0000-0000-000000000001',
  now(),
  '{"date":"2026-12-01"}'::jsonb,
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

SELECT throws_ok(
  format(
    'select public.submit_regulated_draft(%L,%L,2,%L,now(),%L::jsonb)',
    (SELECT workflow_id FROM workflow_test_state),
    '31000000-0000-0000-0000-000000000001',
    '41000000-0000-0000-0000-000000000040',
    '[{"field_id":"paperLog","purpose":"paper_log","storage_path":"unverified","file_name":"paper.jpg","content_type":"image/jpeg","byte_size":1000,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}]'
  ),
  '22023',
  'attachments must contain only verified upload ids',
  'browser-supplied attachment metadata cannot create immutable evidence'
);

UPDATE workflow_test_state
SET initial_upload_id = (
  SELECT upload_id
  FROM public.reserve_regulated_upload(
    workflow_id,
    '31000000-0000-0000-0000-000000000001',
    'paperLog',
    'paper_log',
    'paper.jpg',
    'image/jpeg',
    1000,
    repeat('a', 64),
    '42000000-0000-0000-0000-000000000001'
  )
);

SELECT is(
  (
    SELECT upload_id
    FROM public.reserve_regulated_upload(
      (SELECT workflow_id FROM workflow_test_state),
      '31000000-0000-0000-0000-000000000001',
      'paperLog',
      'paper_log',
      'paper.jpg',
      'image/jpeg',
      1000,
      repeat('a', 64),
      '42000000-0000-0000-0000-000000000001'
    )
  ),
  (SELECT initial_upload_id FROM workflow_test_state),
  'upload reservation retry returns the original reservation id'
);

SELECT throws_ok(
  format(
    'select * from public.reserve_regulated_upload(%L,%L,%L,%L,%L,%L,1000,%L,%L)',
    (SELECT workflow_id FROM workflow_test_state),
    '31000000-0000-0000-0000-000000000001',
    'paperLog',
    'paper_log',
    'paper.jpg',
    'image/jpeg',
    repeat('f', 64),
    '42000000-0000-0000-0000-000000000001'
  ),
  '23514',
  'idempotency key was already used for a different upload',
  'an idempotency key cannot silently accept changed upload metadata'
);

SELECT throws_ok(
  format(
    'select public.verify_regulated_upload(%L,%L,1000,%L)',
    (SELECT initial_upload_id FROM workflow_test_state),
    'image/jpeg',
    repeat('f', 64)
  ),
  '23514',
  'uploaded object does not match its reservation',
  'server verification rejects a downloaded object with the wrong hash'
);

SELECT is(
  public.verify_regulated_upload(
    (SELECT initial_upload_id FROM workflow_test_state),
    'image/jpeg',
    1000,
    repeat('a', 64)
  ),
  (
    SELECT final_path
    FROM public.regulated_upload_reservations
    WHERE id = (SELECT initial_upload_id FROM workflow_test_state)
  ),
  'server verification binds the downloaded object hash to its reservation'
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
      'upload_id', initial_upload_id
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
SELECT is(
  (SELECT status FROM public.regulated_upload_reservations WHERE id = (SELECT initial_upload_id FROM workflow_test_state)),
  'attached',
  'a verified reservation becomes attached only inside revision submission'
);
SELECT is(
  (SELECT id FROM public.regulated_record_attachments),
  (SELECT initial_upload_id FROM workflow_test_state),
  'immutable attachment identity is the verified reservation identity'
);
SELECT is(
  (SELECT sha256 FROM public.regulated_record_attachments),
  repeat('a', 64),
  'immutable attachment metadata stores the server-verified hash'
);
SELECT throws_ok(
  format(
    'insert into public.regulated_record_attachments (organization_id,facility_id,workflow_id,revision_id,field_id,purpose,storage_path,file_name,content_type,byte_size,sha256) values (%L,%L,%L,%L,%L,%L,%L,%L,%L,100,%L)',
    '10000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000010',
    (SELECT workflow_id FROM workflow_test_state),
    (SELECT initial_revision_id FROM workflow_test_state),
    'date',
    'form_field',
    '10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/regulated/invalid.jpg',
    'invalid.jpg',
    'image/jpeg',
    repeat('c', 64)
  ),
  '23514',
  'attachment field path is not published for form version: date',
  'attachments cannot be falsely assigned to a scalar form field'
);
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
    'Correct the recorded date.',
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

SELECT throws_ok(
  format(
    'select public.submit_regulated_correction(%L,%L,1,now(),%L::jsonb,%L,%L,now(),%L::jsonb)',
    (SELECT workflow_id FROM workflow_test_state),
    '31000000-0000-0000-0000-000000000002',
    '{"date":"2026-12-02"}',
    'Attempted replay must fail.',
    '41000000-0000-0000-0000-000000000070',
    jsonb_build_array(jsonb_build_object('upload_id', (SELECT initial_upload_id FROM workflow_test_state)))::text
  ),
  '23514',
  'every attachment must be a verified upload for this workflow',
  'an attachment already bound to one revision cannot be replayed into a correction'
);

UPDATE workflow_test_state
SET correction_upload_id = (
  SELECT upload_id
  FROM public.reserve_regulated_upload(
    workflow_id,
    '31000000-0000-0000-0000-000000000002',
    'paperLog',
    'paper_log',
    'paper-corrected.jpg',
    'image/jpeg',
    1200,
    repeat('b', 64),
    '42000000-0000-0000-0000-000000000002'
  )
);

SELECT is(
  public.verify_regulated_upload(
    (SELECT correction_upload_id FROM workflow_test_state),
    'image/jpeg',
    1200,
    repeat('b', 64)
  ),
  (
    SELECT final_path
    FROM public.regulated_upload_reservations
    WHERE id = (SELECT correction_upload_id FROM workflow_test_state)
  ),
  'corrected evidence receives a separate verified reservation'
);

UPDATE workflow_test_state
SET correction_revision_id = public.submit_regulated_correction(
  workflow_id,
  '31000000-0000-0000-0000-000000000002',
  1,
  now(),
  '{"date":"2026-12-02"}'::jsonb,
  'Corrected the transcription from the paper log.',
  '41000000-0000-0000-0000-000000000007',
  now(),
  jsonb_build_array(
    jsonb_build_object(
      'upload_id', correction_upload_id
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
  (SELECT answers ->> 'date' FROM public.log_records),
  '2026-12-02',
  'official snapshot contains the approved corrected answer'
);
SELECT is((SELECT count(*) FROM public.record_signatures), 4::bigint, 'every performed, reviewed, corrected, and approved action has its own signature');
SELECT is((SELECT count(*) FROM public.record_reviews), 2::bigint, 'both review decisions remain in history');
SELECT is(
  (SELECT field_path FROM public.record_attachments),
  'paperLog',
  'approval preserves the attachment field path in the official snapshot'
);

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

CREATE TEMPORARY TABLE photo_path_test_state (workflow_id uuid, upload_id uuid);
INSERT INTO photo_path_test_state (workflow_id)
SELECT public.save_regulated_draft(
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
  '{}'::jsonb,
  0,
  '43000000-0000-0000-0000-000000000001'
);

UPDATE photo_path_test_state
SET upload_id = (
  SELECT upload_id
  FROM public.reserve_regulated_upload(
    workflow_id,
    '31000000-0000-0000-0000-000000000001',
    'checks.0.labelPhoto',
    'form_field',
    'label.jpg',
    'image/jpeg',
    500,
    repeat('d', 64),
    '43000000-0000-0000-0000-000000000002'
  )
);

SELECT is(
  (SELECT field_id FROM public.regulated_upload_reservations WHERE id = (SELECT upload_id FROM photo_path_test_state)),
  'checks',
  'a table-photo reservation retains the root field id for grouping'
);
SELECT is(
  (SELECT field_path FROM public.regulated_upload_reservations WHERE id = (SELECT upload_id FROM photo_path_test_state)),
  'checks.0.labelPhoto',
  'a table-photo reservation identifies its exact row and column'
);
SELECT throws_ok(
  format(
    'select * from public.reserve_regulated_upload(%L,%L,%L,%L,%L,%L,500,%L,%L)',
    (SELECT workflow_id FROM photo_path_test_state),
    '31000000-0000-0000-0000-000000000001',
    'checks.0.time',
    'form_field',
    'not-a-photo.jpg',
    'image/jpeg',
    repeat('e', 64),
    '43000000-0000-0000-0000-000000000003'
  ),
  '23514',
  'attachment field path is not published for form version: checks.0.time',
  'a scalar table column cannot be used as an attachment path'
);
SELECT throws_ok(
  format(
    'select * from public.reserve_regulated_upload(%L,%L,%L,%L,%L,%L,500,%L,%L)',
    (SELECT workflow_id FROM photo_path_test_state),
    '31000000-0000-0000-0000-000000000001',
    'checks.labelPhoto',
    'form_field',
    'malformed.jpg',
    'image/jpeg',
    repeat('e', 64),
    '43000000-0000-0000-0000-000000000004'
  ),
  '23514',
  'attachment field path is invalid',
  'table-photo paths must include an explicit numeric row index'
);
SELECT * FROM finish();
ROLLBACK;
