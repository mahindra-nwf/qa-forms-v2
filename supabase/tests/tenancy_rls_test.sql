BEGIN;
SELECT plan(25);

SELECT has_table('public', 'organizations', 'organizations table exists');
SELECT has_table('public', 'facilities', 'facilities table exists');
SELECT has_table('public', 'regions', 'regions table exists');
SELECT has_table('public', 'profiles', 'profiles table exists');
SELECT has_table('public', 'facility_memberships', 'facility memberships table exists');
SELECT has_table('public', 'region_assignments', 'region assignments table exists');
SELECT has_table('public', 'operator_login_states', 'operator login lockout table exists');

SELECT ok(
  (
    SELECT bool_and(class.relrowsecurity)
    FROM pg_class class
    JOIN pg_namespace namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'public'
      AND class.relname IN (
        'organizations',
        'facilities',
        'regions',
        'profiles',
        'facility_memberships',
        'region_assignments',
        'operator_login_states'
      )
  ),
  'RLS is enabled on every Phase 2 table'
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
VALUES
  ('30000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'operator-a@example.invalid', '{}', '{}', now(), now(), false, false),
  ('30000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'qa-a@example.invalid', '{}', '{}', now(), now(), false, false),
  ('30000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'admin-b@example.invalid', '{}', '{}', now(), now(), false, false);

INSERT INTO public.profiles (id, username, display_name, auth_mode)
VALUES
  ('30000000-0000-0000-0000-000000000001', 'operator-a', 'Operator A', 'operator_pin'),
  ('30000000-0000-0000-0000-000000000002', null, 'QA A', 'email_password'),
  ('30000000-0000-0000-0000-000000000003', null, 'Admin B', 'email_password');

INSERT INTO public.facility_memberships (organization_id, facility_id, user_id, role)
VALUES
  ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', '30000000-0000-0000-0000-000000000001', 'operator'),
  ('10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', '30000000-0000-0000-0000-000000000002', 'qa'),
  ('20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000010', '30000000-0000-0000-0000-000000000003', 'admin');

INSERT INTO public.region_assignments (organization_id, facility_id, region_id, user_id)
SELECT
  region.organization_id,
  region.facility_id,
  region.id,
  '30000000-0000-0000-0000-000000000001'::uuid
FROM public.regions region
WHERE region.organization_id = '10000000-0000-0000-0000-000000000001'
  AND region.facility_id = '10000000-0000-0000-0000-000000000010'
  AND region.code = 'RM1';

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"30000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);

SELECT is((SELECT count(*) FROM public.organizations), 1::bigint, 'operator sees one organization');
SELECT is((SELECT count(*) FROM public.facilities), 1::bigint, 'operator sees one facility');
SELECT is((SELECT count(*) FROM public.regions), 1::bigint, 'operator sees only assigned regions');
SELECT is((SELECT count(*) FROM public.regions WHERE code = 'RM1'), 1::bigint, 'operator sees assigned RM1');
SELECT is((SELECT count(*) FROM public.regions WHERE code = 'RM2'), 0::bigint, 'operator cannot see unassigned RM2');
SELECT is((SELECT count(*) FROM public.profiles), 1::bigint, 'operator sees only their profile');
SELECT is((SELECT count(*) FROM public.facility_memberships), 1::bigint, 'operator sees only their membership');
SELECT is((SELECT count(*) FROM public.region_assignments), 1::bigint, 'operator sees only their assignments');
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.regions', 'UPDATE'),
  'authenticated users cannot update regions directly'
);
SELECT is(
  (SELECT count(*) FROM public.organizations WHERE id = '20000000-0000-0000-0000-000000000001'),
  0::bigint,
  'operator cannot read a guessed cross-tenant organization id'
);

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"30000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal1"}',
  true
);
SELECT is((SELECT count(*) FROM public.regions), 0::bigint, 'QA cannot read regions before MFA');

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"30000000-0000-0000-0000-000000000002","role":"authenticated","aal":"aal2"}',
  true
);
SELECT is((SELECT count(*) FROM public.regions), 5::bigint, 'QA with MFA sees every facility region');

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"30000000-0000-0000-0000-000000000003","role":"authenticated","aal":"aal2"}',
  true
);
SELECT is((SELECT count(*) FROM public.organizations), 1::bigint, 'second tenant admin sees one organization');
SELECT is((SELECT count(*) FROM public.regions), 1::bigint, 'second tenant admin sees only their region');

RESET ROLE;
UPDATE public.profiles
SET active = false
WHERE id = '30000000-0000-0000-0000-000000000001';

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"30000000-0000-0000-0000-000000000001","role":"authenticated","aal":"aal1"}',
  true
);
SELECT is((SELECT count(*) FROM public.organizations), 0::bigint, 'inactive users lose organization access');

SELECT ok(
  NOT has_function_privilege('authenticated', 'public.record_operator_login_failure(text)', 'EXECUTE'),
  'clients cannot call the PIN failure function'
);
SELECT ok(
  has_function_privilege('service_role', 'public.record_operator_login_failure(text)', 'EXECUTE'),
  'server role can call the PIN failure function'
);

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
