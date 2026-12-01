BEGIN;
SELECT plan(15);

SELECT has_table('public', 'log_records', 'recorded forms table exists');
SELECT has_table('public', 'record_attachments', 'record attachment metadata table exists');
SELECT has_column('public', 'log_records', 'answers', 'records preserve submitted answers');
SELECT has_column('public', 'log_records', 'form_version_id', 'records preserve the exact form version');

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
  1::bigint,
  'MFA-authenticated admin can read facility records'
);

SELECT * FROM finish();
ROLLBACK;
