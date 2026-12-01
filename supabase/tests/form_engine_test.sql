BEGIN;
SELECT plan(22);

SELECT has_table('public', 'form_templates', 'form templates table exists');
SELECT has_table('public', 'form_versions', 'form versions table exists');
SELECT has_table('public', 'region_form_assignments', 'region form assignments table exists');

SELECT is(
  (SELECT count(*) FROM public.form_templates WHERE key = 'receiving-documents'),
  1::bigint,
  'Receiving Documents template is configured'
);
SELECT is(
  (
    SELECT record_classification
    FROM public.form_templates
    WHERE key = 'receiving-documents'
  ),
  'internal_tracking',
  'Receiving Documents is explicitly classified as internal tracking'
);
SELECT is(
  (
    SELECT approval_required
    FROM public.form_templates
    WHERE key = 'receiving-documents'
  ),
  false,
  'Receiving Documents saves without approval'
);
SELECT is(
  (
    SELECT submission_identity
    FROM public.form_templates
    WHERE key = 'receiving-documents'
  ),
  'provided_name',
  'Receiving Documents accepts the typed uploader name without login'
);
SELECT is(
  (
    SELECT paper_photo_required
    FROM public.form_templates
    WHERE key = 'receiving-documents'
  ),
  false,
  'Receiving Documents does not require a separate paper-log photo'
);
SELECT is(
  (
    SELECT count(*)
    FROM public.form_versions version
    JOIN public.form_templates template ON template.id = version.form_template_id
    WHERE template.key = 'receiving-documents'
      AND version.version = 2
      AND version.status = 'published'
  ),
  1::bigint,
  'Receiving Documents version 2 is published'
);
SELECT is(
  (
    SELECT definition ->> 'frequency'
    FROM public.form_versions
    WHERE id = '10000000-0000-0000-0000-000000000221'
  ),
  'Each delivery',
  'published definition preserves the current frequency'
);
SELECT is(
  (
    SELECT (definition #>> '{sections,0,fields,0,required}')::boolean
    FROM public.form_versions
    WHERE id = '10000000-0000-0000-0000-000000000221'
  ),
  true,
  'Receiving Documents requires at least one delivery-document photo'
);

SELECT ok(
  (
    SELECT bool_and(class.relrowsecurity)
    FROM pg_class class
    JOIN pg_namespace namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'public'
      AND class.relname IN (
        'form_templates',
        'form_versions',
        'region_form_assignments'
      )
  ),
  'RLS is enabled on every form-engine table'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.form_templates', 'UPDATE'),
  'authenticated users cannot update templates directly'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.form_versions', 'UPDATE'),
  'authenticated users cannot update versions directly'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.region_form_assignments', 'UPDATE'),
  'authenticated users cannot update region form assignments directly'
);

SELECT throws_ok(
  $$
    UPDATE public.form_versions
    SET definition = '{"changed":true}'::jsonb
    WHERE id = '10000000-0000-0000-0000-000000000221'
  $$,
  '55000',
  'published form versions are immutable except for retirement',
  'published definitions cannot be edited'
);
SELECT throws_ok(
  $$
    DELETE FROM public.form_versions
    WHERE id = '10000000-0000-0000-0000-000000000221'
  $$,
  '55000',
  'published form versions cannot be deleted',
  'published definitions cannot be deleted'
);

INSERT INTO public.form_versions (
  id,
  organization_id,
  form_template_id,
  version,
  status,
  definition
)
VALUES (
  '10000000-0000-0000-0000-000000000212',
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000201',
  3,
  'draft',
  '{}'::jsonb
);
DELETE FROM public.form_versions
WHERE id = '10000000-0000-0000-0000-000000000212';
SELECT is(
  (
    SELECT count(*)
    FROM public.form_versions
    WHERE id = '10000000-0000-0000-0000-000000000212'
  ),
  0::bigint,
  'draft definitions may be discarded'
);

INSERT INTO public.form_templates (
  id,
  organization_id,
  key,
  name,
  code,
  category,
  scope,
  record_classification,
  approval_required,
  submission_identity,
  paper_photo_required
)
VALUES (
  '20000000-0000-0000-0000-000000000201',
  '20000000-0000-0000-0000-000000000001',
  'other-tenant-form',
  'Other Tenant Form',
  'TEST',
  'Test',
  'line',
  'regulated_record',
  true,
  'authenticated_user',
  true
);
INSERT INTO public.form_versions (
  id,
  organization_id,
  form_template_id,
  version,
  status,
  definition,
  published_at
)
VALUES (
  '20000000-0000-0000-0000-000000000211',
  '20000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000201',
  1,
  'published',
  '{}'::jsonb,
  now()
);
INSERT INTO public.region_form_assignments (
  organization_id,
  facility_id,
  region_id,
  form_template_id
)
VALUES (
  '20000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000010',
  '20000000-0000-0000-0000-000000000101',
  '20000000-0000-0000-0000-000000000201'
);

INSERT INTO auth.users (
  id,
  aud,
  role,
  email,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at,
  is_sso_user,
  is_anonymous
)
VALUES (
  '30000000-0000-0000-0000-000000000010',
  'authenticated',
  'authenticated',
  'receiving-operator@example.invalid',
  '{}',
  '{}',
  now(),
  now(),
  false,
  false
);
INSERT INTO public.profiles (id, username, display_name, auth_mode)
VALUES (
  '30000000-0000-0000-0000-000000000010',
  'receiving-operator',
  'Receiving Operator',
  'operator_pin'
);
INSERT INTO public.facility_memberships (
  organization_id,
  facility_id,
  user_id,
  role
)
VALUES (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000010',
  '30000000-0000-0000-0000-000000000010',
  'operator'
);
INSERT INTO public.region_assignments (
  organization_id,
  facility_id,
  region_id,
  user_id
)
VALUES (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000010',
  '10000000-0000-0000-0000-000000000104',
  '30000000-0000-0000-0000-000000000010'
);

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"30000000-0000-0000-0000-000000000010","role":"authenticated","aal":"aal1"}',
  true
);

SELECT is((SELECT count(*) FROM public.form_templates), 1::bigint, 'operator sees one assigned template');
SELECT is((SELECT count(*) FROM public.form_versions), 2::bigint, 'operator sees published and retired assigned versions');
SELECT is((SELECT count(*) FROM public.region_form_assignments), 1::bigint, 'operator sees one region form assignment');
SELECT is(
  (SELECT count(*) FROM public.form_templates WHERE key = 'other-tenant-form'),
  0::bigint,
  'operator cannot read a guessed cross-tenant form'
);

SELECT * FROM finish();
ROLLBACK;
