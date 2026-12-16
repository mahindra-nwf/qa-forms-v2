BEGIN;
SELECT plan(30);

SELECT has_table('public', 'log_records', 'recorded forms table exists');
SELECT has_table('public', 'record_attachments', 'record attachment metadata table exists');
SELECT has_column('public', 'log_records', 'answers', 'records preserve submitted answers');
SELECT has_column('public', 'log_records', 'form_version_id', 'records preserve the exact form version');
SELECT has_column('public', 'record_attachments', 'field_id', 'attachments preserve their form field');
SELECT has_table('public', 'public_submission_rate_events', 'public submission rate events are server-only');

SELECT is(
  (SELECT count(*) FROM storage.buckets WHERE id = 'qa-record-attachments'),
  1::bigint,
  'the private record attachment bucket exists'
);
SELECT ok(
  (SELECT NOT public FROM storage.buckets WHERE id = 'qa-record-attachments'),
  'the record attachment bucket is private'
);
SELECT is(
  (SELECT file_size_limit FROM storage.buckets WHERE id = 'qa-record-attachments'),
  6291456::bigint,
  'the attachment bucket enforces the published 6 MB limit'
);
SELECT ok(
  (
    SELECT allowed_mime_types @> array['image/jpeg', 'image/png', 'image/heic', 'image/heif']::text[]
    FROM storage.buckets
    WHERE id = 'qa-record-attachments'
  ),
  'the attachment bucket allows only the published image formats'
);
SELECT is(
  (
    SELECT version
    FROM public.form_versions
    WHERE form_template_id = '10000000-0000-0000-0000-000000000201'
      AND status = 'published'
  ),
  3,
  'Receiving Documents version 3 publishes the attachment limits'
);

SELECT ok(
  (
    SELECT bool_and(class.relrowsecurity AND class.relforcerowsecurity)
    FROM pg_class class
    JOIN pg_namespace namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'public'
      AND class.relname IN ('log_records', 'record_attachments')
  ),
  'RLS is enabled and forced on recorded form tables'
);

SELECT ok(
  (
    SELECT class.relrowsecurity AND class.relforcerowsecurity
    FROM pg_class class
    JOIN pg_namespace namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'public'
      AND class.relname = 'public_submission_rate_events'
  ),
  'RLS is enabled and forced on public submission rate events'
);
SELECT ok(
  NOT has_table_privilege('anon', 'public.public_submission_rate_events', 'SELECT'),
  'anonymous clients cannot read submission rate events'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.commit_receiving_documents(uuid,uuid,text,timestamptz,jsonb,text)', 'EXECUTE'),
  'anonymous clients cannot commit Receiving Documents directly'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.commit_receiving_documents(uuid,uuid,text,timestamptz,jsonb,text)', 'EXECUTE'),
  'authenticated clients cannot bypass the submission service'
);
SELECT ok(
  has_function_privilege('service_role', 'public.commit_receiving_documents(uuid,uuid,text,timestamptz,jsonb,text)', 'EXECUTE'),
  'the server role can commit a validated Receiving Documents record'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.log_records', 'SELECT'),
  'authenticated reviewers receive read access through RLS'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.log_records', 'INSERT'),
  'authenticated clients cannot insert records directly'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.log_records', 'UPDATE'),
  'authenticated clients cannot update records directly'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.log_records', 'DELETE'),
  'authenticated clients cannot delete records directly'
);
SELECT ok(
  NOT has_table_privilege('anon', 'public.log_records', 'SELECT'),
  'anonymous clients cannot read recorded forms'
);

INSERT INTO public.log_records (
  id,
  organization_id,
  facility_id,
  region_id,
  form_template_id,
  form_version_id,
  status,
  answers,
  submitted_by_name,
  event_at,
  idempotency_key
)
VALUES (
  '40000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000010',
  '10000000-0000-0000-0000-000000000104',
  '10000000-0000-0000-0000-000000000201',
  '10000000-0000-0000-0000-000000000221',
  'completed',
  '{"documents":[],"uploader":"Test Recorder"}'::jsonb,
  'Test Recorder',
  now(),
  '40000000-0000-0000-0000-000000000010'
);

SELECT is(
  (SELECT count(*) FROM public.log_records),
  1::bigint,
  'a recorded form snapshot can be stored'
);

SELECT throws_ok(
  $$UPDATE public.log_records SET answers = '{}'::jsonb WHERE id = '40000000-0000-0000-0000-000000000001'$$,
  '55000',
  'recorded forms and attachments are immutable',
  'recorded form snapshots cannot be edited'
);

SELECT is(
  public.commit_receiving_documents(
    '40000000-0000-0000-0000-000000000003',
    '40000000-0000-0000-0000-000000000013',
    'Receiving Tester',
    now(),
    '[{
      "id":"40000000-0000-0000-0000-000000000030",
      "storage_path":"10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/40000000-0000-0000-0000-000000000003/40000000-0000-0000-0000-000000000030.jpg",
      "file_name":"delivery.jpg",
      "content_type":"image/jpeg",
      "byte_size":1024,
      "sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    }]'::jsonb
  ),
  '40000000-0000-0000-0000-000000000003'::uuid,
  'the server transaction commits a Receiving Documents record'
);
SELECT is(
  (
    SELECT form_version_id
    FROM public.log_records
    WHERE id = '40000000-0000-0000-0000-000000000003'
  ),
  '10000000-0000-0000-0000-000000000231'::uuid,
  'the committed record is bound to exact published version 3'
);
SELECT is(
  (
    SELECT field_id
    FROM public.record_attachments
    WHERE id = '40000000-0000-0000-0000-000000000030'
  ),
  'documents',
  'the committed attachment remains bound to the documents field'
);
SELECT throws_ok(
  $$DELETE FROM public.log_records WHERE id = '40000000-0000-0000-0000-000000000001'$$,
  '55000',
  'recorded forms and attachments are immutable',
  'recorded form snapshots cannot be deleted'
);

INSERT INTO auth.users (
  id, aud, role, email, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, is_sso_user, is_anonymous
)
VALUES (
  '40000000-0000-0000-0000-000000000020',
  'authenticated', 'authenticated', 'admin@example.invalid', '{}', '{}',
  now(), now(), false, false
);
INSERT INTO public.profiles (id, display_name, auth_mode)
VALUES ('40000000-0000-0000-0000-000000000020', 'Admin Tester', 'email_password');
INSERT INTO public.facility_memberships (organization_id, facility_id, user_id, role)
VALUES (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000010',
  '40000000-0000-0000-0000-000000000020',
  'admin'
);

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"40000000-0000-0000-0000-000000000020","role":"authenticated","aal":"aal1"}',
  true
);
SELECT is(
  (SELECT count(*) FROM public.log_records),
  0::bigint,
  'admin record access requires MFA'
);

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"40000000-0000-0000-0000-000000000020","role":"authenticated","aal":"aal2"}',
  true
);
SELECT is(
  (SELECT count(*) FROM public.log_records),
  2::bigint,
  'MFA-authenticated admin can read facility records'
);

SELECT * FROM finish();
ROLLBACK;
