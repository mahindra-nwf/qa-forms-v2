-- Scanned Receiving Documents pages keep the raw camera photo, linked to its cropped page (20261217233000).
BEGIN;
SELECT plan(9);

SELECT has_column('public', 'record_attachments', 'original_of', 'attachments can point at the page they are the raw photo of');

-- one page plus its raw photo
SELECT is(
  public.commit_receiving_documents(
    '50000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000011',
    'Raw Photo Tester',
    now(),
    '[{
      "id":"50000000-0000-0000-0000-000000000021",
      "storage_path":"10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/50000000-0000-0000-0000-000000000001/50000000-0000-0000-0000-000000000021.jpg",
      "file_name":"scan-page-1.jpg","content_type":"image/jpeg","byte_size":1024,
      "sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    },{
      "id":"50000000-0000-0000-0000-000000000022",
      "storage_path":"10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/50000000-0000-0000-0000-000000000001/50000000-0000-0000-0000-000000000022.jpg",
      "file_name":"raw-photo.jpg","content_type":"image/jpeg","byte_size":2048,
      "sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "original_of":"50000000-0000-0000-0000-000000000021"
    }]'::jsonb,
    'KENT'
  ),
  '50000000-0000-0000-0000-000000000001'::uuid,
  'a page and its raw photo are stored in one save'
);
SELECT is(
  (SELECT original_of FROM public.record_attachments WHERE id = '50000000-0000-0000-0000-000000000022'),
  '50000000-0000-0000-0000-000000000021'::uuid,
  'the raw photo points at its page'
);
SELECT is(
  (SELECT answers -> 'documents' ->> 'count' FROM public.log_records WHERE id = '50000000-0000-0000-0000-000000000001'),
  '1',
  'the document count counts pages, not raw photos'
);

-- a raw photo must point at a page of the same save, one raw photo per page
SELECT throws_ok(
  $$SELECT public.commit_receiving_documents(
    '50000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000012', 'Raw Photo Tester', now(),
    '[{"id":"50000000-0000-0000-0000-000000000031","storage_path":"10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/50000000-0000-0000-0000-000000000002/a.jpg","file_name":"a.jpg","content_type":"image/jpeg","byte_size":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},
      {"id":"50000000-0000-0000-0000-000000000032","storage_path":"10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/50000000-0000-0000-0000-000000000002/b.jpg","file_name":"b.jpg","content_type":"image/jpeg","byte_size":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","original_of":"50000000-0000-0000-0000-000000000099"}]'::jsonb, 'KENT')$$,
  '22023', 'invalid attachment metadata',
  'a raw photo pointing at no page of this save is rejected'
);
SELECT throws_ok(
  $$SELECT public.commit_receiving_documents(
    '50000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000013', 'Raw Photo Tester', now(),
    '[{"id":"50000000-0000-0000-0000-000000000041","storage_path":"10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/50000000-0000-0000-0000-000000000003/a.jpg","file_name":"a.jpg","content_type":"image/jpeg","byte_size":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},
      {"id":"50000000-0000-0000-0000-000000000042","storage_path":"10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/50000000-0000-0000-0000-000000000003/b.jpg","file_name":"b.jpg","content_type":"image/jpeg","byte_size":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","original_of":"50000000-0000-0000-0000-000000000041"},
      {"id":"50000000-0000-0000-0000-000000000043","storage_path":"10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/50000000-0000-0000-0000-000000000003/c.jpg","file_name":"c.jpg","content_type":"image/jpeg","byte_size":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","original_of":"50000000-0000-0000-0000-000000000041"}]'::jsonb, 'KENT')$$,
  '22023', 'invalid attachment metadata',
  'a page cannot have two raw photos'
);
SELECT throws_ok(
  $$SELECT public.commit_receiving_documents(
    '50000000-0000-0000-0000-000000000004', '50000000-0000-0000-0000-000000000014', 'Raw Photo Tester', now(),
    '[{"id":"50000000-0000-0000-0000-000000000051","storage_path":"10000000-0000-0000-0000-000000000001/10000000-0000-0000-0000-000000000010/50000000-0000-0000-0000-000000000004/a.jpg","file_name":"a.jpg","content_type":"image/jpeg","byte_size":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","original_of":"50000000-0000-0000-0000-000000000051"}]'::jsonb, 'KENT')$$,
  '22023', 'between 1 and 10 document photos are required',
  'a save made only of raw photos has no page and is rejected'
);

-- the admin page deletes a page together with its raw photo
SELECT is(
  (SELECT count(*) FROM public.admin_delete_record_attachment(
    '50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000021',
    '10000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001')),
  2::bigint,
  'deleting a page returns the storage paths of the page and its raw photo'
);
SELECT is(
  (SELECT count(*) FROM public.record_attachments WHERE log_record_id = '50000000-0000-0000-0000-000000000001'),
  0::bigint,
  'neither the page nor its raw photo is left'
);

SELECT * FROM finish();
ROLLBACK;
