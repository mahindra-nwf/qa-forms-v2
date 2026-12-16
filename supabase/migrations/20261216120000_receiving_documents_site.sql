-- Two plants share one app: every Receiving Documents record now says which plant it came from,
-- so the admin page can keep Des Moines and Kent apart. Everything saved before this was Des Moines
-- (owner confirmed 2026-12-16), which the column default fills in for existing rows.
alter table public.log_records
  add column site text not null default 'DES-MOINES'
  constraint log_records_site_check check (site in ('DES-MOINES', 'KENT'));

create index log_records_site_idx on public.log_records (facility_id, site);

-- Same function as before plus p_site. The default keeps the current save function working
-- until the new one is deployed.
drop function public.commit_receiving_documents(uuid, uuid, text, timestamptz, jsonb);

create function public.commit_receiving_documents(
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
     or pg_catalog.jsonb_array_length(p_attachments) not between 1 and 10 then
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
      'documents', pg_catalog.jsonb_build_object('count', pg_catalog.jsonb_array_length(p_attachments)),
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
    sha256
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
    item ->> 'sha256'
  from pg_catalog.jsonb_array_elements(p_attachments) as attachment(item);

  return v_record_id;
end;
$$;
revoke all on function public.commit_receiving_documents(uuid, uuid, text, timestamptz, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.commit_receiving_documents(uuid, uuid, text, timestamptz, jsonb, text)
  to service_role;
