-- Scanned Receiving Documents pages: the iPad crops each page by its magnets (or edges) and saves
-- both the cropped page and the untouched camera photo (owner, 2026-12-17). The raw photo is a
-- second attachment that points at its page, so the admin page can show the cropped page and
-- offer the raw photo on request. Pages without a raw photo (Open camera, Upload) are unchanged.
alter table public.record_attachments
  add column original_of uuid references public.record_attachments (id);

create index record_attachments_original_of_idx
  on public.record_attachments (original_of)
  where original_of is not null;

-- Same function and signature as 20261216120000, plus: up to 10 pages, each with at most one raw
-- photo (so up to 20 files); the document count counts pages only.
create or replace function public.commit_receiving_documents(
  p_record_id uuid,
  p_idempotency_key uuid,
  p_uploader_name text,
  p_event_at timestamptz,
  p_attachments jsonb,
  p_site text default 'DES-MOINES'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_record_id uuid;
  v_attachment jsonb;
  v_pages integer;
  v_expected_prefix text :=
    '10000000-0000-0000-0000-000000000001/' ||
    '10000000-0000-0000-0000-000000000010/' ||
    p_record_id::text || '/';
begin
  if p_site is null or p_site not in ('DES-MOINES', 'KENT') then
    raise exception 'plant must be DES-MOINES or KENT' using errcode = '22023';
  end if;

  if p_uploader_name is null
     or pg_catalog.char_length(pg_catalog.btrim(p_uploader_name)) not between 2 and 120 then
    raise exception 'uploader name must be between 2 and 120 characters' using errcode = '22023';
  end if;

  if p_event_at is null or p_event_at > pg_catalog.now() + interval '5 minutes' then
    raise exception 'invalid event time' using errcode = '22023';
  end if;

  if pg_catalog.jsonb_typeof(p_attachments) <> 'array'
     or pg_catalog.jsonb_array_length(p_attachments) not between 1 and 20 then
    raise exception 'between 1 and 10 document photos are required' using errcode = '22023';
  end if;

  select pg_catalog.count(*) into v_pages
  from pg_catalog.jsonb_array_elements(p_attachments) as attachment(item)
  where item ->> 'original_of' is null;
  if v_pages not between 1 and 10 then
    raise exception 'between 1 and 10 document photos are required' using errcode = '22023';
  end if;

  for v_attachment in
    select value from pg_catalog.jsonb_array_elements(p_attachments)
  loop
    if not (v_attachment ?& array['id', 'storage_path', 'file_name', 'content_type', 'byte_size', 'sha256'])
       or pg_catalog.strpos(v_attachment ->> 'storage_path', v_expected_prefix) <> 1
       or (v_attachment ->> 'content_type') not in ('image/jpeg', 'image/png', 'image/heic', 'image/heif')
       or (v_attachment ->> 'byte_size')::bigint not between 1 and 6291456
       or (v_attachment ->> 'sha256') !~ '^[0-9a-f]{64}$' then
      raise exception 'invalid attachment metadata' using errcode = '22023';
    end if;
    -- a raw photo must point at a page of this same save, and a page has at most one raw photo
    if v_attachment ->> 'original_of' is not null and (
         (v_attachment ->> 'original_of') = (v_attachment ->> 'id')
         or (select pg_catalog.count(*) from pg_catalog.jsonb_array_elements(p_attachments) as page(item)
             where page.item ->> 'id' = v_attachment ->> 'original_of' and page.item ->> 'original_of' is null) <> 1
         or (select pg_catalog.count(*) from pg_catalog.jsonb_array_elements(p_attachments) as other(item)
             where other.item ->> 'original_of' = v_attachment ->> 'original_of') <> 1) then
      raise exception 'invalid attachment metadata' using errcode = '22023';
    end if;
  end loop;

  insert into public.log_records (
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
    idempotency_key,
    source,
    site
  )
  values (
    p_record_id,
    '10000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000010',
    '10000000-0000-0000-0000-000000000104',
    '10000000-0000-0000-0000-000000000201',
    '10000000-0000-0000-0000-000000000231',
    'completed',
    pg_catalog.jsonb_build_object(
      'documents', pg_catalog.jsonb_build_object('count', v_pages),
      'uploader', pg_catalog.btrim(p_uploader_name)
    ),
    pg_catalog.btrim(p_uploader_name),
    p_event_at,
    p_idempotency_key,
    'digital',
    p_site
  )
  on conflict (organization_id, idempotency_key) do nothing
  returning id into v_record_id;

  if v_record_id is null then
    select id into strict v_record_id
    from public.log_records
    where organization_id = '10000000-0000-0000-0000-000000000001'
      and idempotency_key = p_idempotency_key;
    return v_record_id;
  end if;

  -- pages first, then the raw photos that point at them
  insert into public.record_attachments (
    id,
    organization_id,
    facility_id,
    log_record_id,
    field_id,
    storage_path,
    file_name,
    content_type,
    byte_size,
    sha256,
    original_of
  )
  select
    (item ->> 'id')::uuid,
    '10000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000010',
    v_record_id,
    'documents',
    item ->> 'storage_path',
    item ->> 'file_name',
    item ->> 'content_type',
    (item ->> 'byte_size')::bigint,
    item ->> 'sha256',
    (item ->> 'original_of')::uuid
  from pg_catalog.jsonb_array_elements(p_attachments) with ordinality as attachment(item, position)
  order by (item ->> 'original_of') is not null, position;

  return v_record_id;
end;
$$;

revoke all on function public.commit_receiving_documents(uuid, uuid, text, timestamptz, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.commit_receiving_documents(uuid, uuid, text, timestamptz, jsonb, text)
  to service_role;

-- Admin delete of one page also deletes its raw photo (both rows; the caller removes both files).
create or replace function public.admin_delete_record_attachment(
  p_record_id uuid,
  p_attachment_id uuid,
  p_facility_id uuid,
  p_organization_id uuid
)
returns table (storage_path text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.set_config('app.admin_delete', 'on', true);

  return query
    delete from public.record_attachments
    where (id = p_attachment_id or original_of = p_attachment_id)
      and log_record_id = p_record_id
      and facility_id = p_facility_id
      and organization_id = p_organization_id
    returning record_attachments.storage_path;
end;
$$;

revoke all on function public.admin_delete_record_attachment(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_record_attachment(uuid, uuid, uuid, uuid) to service_role;
