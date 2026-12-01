-- Development-only organization data. No real people, credentials, or records.
insert into public.organizations (id, slug, name)
values
  ('10000000-0000-0000-0000-000000000001', 'northwest-frozen', 'Northwest Frozen'),
  ('20000000-0000-0000-0000-000000000001', 'isolation-test-org', 'Isolation Test Organization')
on conflict do nothing;

insert into public.facilities (id, organization_id, code, name, timezone)
values
  (
    '10000000-0000-0000-0000-000000000010',
    '10000000-0000-0000-0000-000000000001',
    'NWF',
    'Northwest Frozen Plant',
    'America/Los_Angeles'
  ),
  (
    '20000000-0000-0000-0000-000000000010',
    '20000000-0000-0000-0000-000000000001',
    'TEST',
    'Isolation Test Facility',
    'America/Los_Angeles'
  )
on conflict do nothing;

insert into public.regions (
  id,
  organization_id,
  facility_id,
  code,
  name,
  display_order
)
values
  ('10000000-0000-0000-0000-000000000101', '10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', 'RM1', 'Ready Meal 1', 10),
  ('10000000-0000-0000-0000-000000000102', '10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', 'RM2', 'Ready Meal 2', 20),
  ('10000000-0000-0000-0000-000000000103', '10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', 'SUSHI', 'Sushi', 30),
  ('10000000-0000-0000-0000-000000000104', '10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', 'RECEIVING-SHIPPING', 'Receiving and Shipping', 40),
  ('10000000-0000-0000-0000-000000000105', '10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', 'FLOATER', 'Floater', 50),
  ('20000000-0000-0000-0000-000000000101', '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000010', 'TEST-REGION', 'Isolation Test Region', 10)
on conflict do nothing;
