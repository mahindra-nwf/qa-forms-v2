-- Machine-extracted results for Receiving Documents pages (20261229200000).
BEGIN;
SELECT plan(13);

SELECT has_table('public', 'attachment_extractions', 'extraction table exists');
SELECT ok(
  (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'public.attachment_extractions'::regclass),
  'row level security is enabled and forced'
);
SELECT ok(
  NOT has_table_privilege('anon', 'public.attachment_extractions', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.attachment_extractions', 'SELECT'),
  'browser roles cannot read extractions'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.store_attachment_extraction(uuid, text, text, boolean, jsonb, timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.store_attachment_extraction(uuid, text, text, boolean, jsonb, timestamptz)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.store_attachment_extraction(uuid, text, text, boolean, jsonb, timestamptz)', 'EXECUTE'),
  'only the server role can store extractions'
);

SELECT public.commit_receiving_documents(
  '60000000-0000-0000-0000-000000000001',
  '60000000-0000-0000-0000-000000000011',
  'Extraction Tester',
  now(),
  '[{
    "id":"60000000-0000-0000-0000-000000000021",
    "storage_path":"10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/60000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000021.jpg",
    "file_name":"page.jpg","content_type":"image/jpeg","byte_size":1024,
    "sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  }]'::jsonb,
  'DES-MOINES'
);

SELECT isnt(
  public.store_attachment_extraction(
    '60000000-0000-0000-0000-000000000021', repeat('a', 64), 'receiving-v7 test', false,
    '{"fields":{"doc_type":"bill_of_lading"}}'::jsonb, now()),
  NULL, 'a page result is stored'
);
SELECT is(
  (SELECT count(*)::int FROM public.attachment_extractions WHERE log_record_id = '60000000-0000-0000-0000-000000000001'),
  1, 'the result is linked to the record'
);
SELECT is(
  public.store_attachment_extraction(
    '60000000-0000-0000-0000-000000000021', repeat('a', 64), 'receiving-v7 test', true,
    '{"fields":{"doc_type":"invoice"}}'::jsonb, now()),
  (SELECT id FROM public.attachment_extractions WHERE record_attachment_id = '60000000-0000-0000-0000-000000000021'),
  'sending the same run again returns the existing result'
);
SELECT is(
  (SELECT result #>> '{fields,doc_type}' FROM public.attachment_extractions WHERE record_attachment_id = '60000000-0000-0000-0000-000000000021'),
  'bill_of_lading', 'the first result is kept unchanged'
);
SELECT isnt(
  public.store_attachment_extraction(
    '60000000-0000-0000-0000-000000000021', repeat('a', 64), 'receiving-v7 test', true,
    '{"fields":{"doc_type":"invoice"}}'::jsonb, now() - interval '1 hour'),
  (SELECT id FROM public.attachment_extractions WHERE record_attachment_id = '60000000-0000-0000-0000-000000000021' AND processed_at = now()),
  'another run of the same page is kept as a new result'
);
SELECT throws_ok(
  $$SELECT public.store_attachment_extraction(
    '60000000-0000-0000-0000-000000000021', repeat('b', 64), 'receiving-v8 test', false, '{}'::jsonb, now())$$,
  '22023', 'source image does not match the stored attachment',
  'a result for different image bytes is rejected'
);
SELECT throws_ok(
  $$SELECT public.store_attachment_extraction(
    '60000000-0000-0000-0000-000000000099', repeat('a', 64), 'receiving-v7 test', false, '{}'::jsonb, now())$$,
  'P0002', 'attachment not found or not a Receiving Documents page',
  'an unknown attachment is rejected'
);
SELECT throws_ok(
  $$UPDATE public.attachment_extractions SET needs_review = true WHERE record_attachment_id = '60000000-0000-0000-0000-000000000021'$$,
  '42501', 'attachment extractions are immutable', 'stored results cannot be edited'
);

SELECT public.admin_delete_log_record(
  '60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001');
SELECT is(
  (SELECT count(*)::int FROM public.attachment_extractions WHERE log_record_id = '60000000-0000-0000-0000-000000000001'),
  0, 'the admin delete removes the record together with its extraction'
);

SELECT * FROM finish();
ROLLBACK;
