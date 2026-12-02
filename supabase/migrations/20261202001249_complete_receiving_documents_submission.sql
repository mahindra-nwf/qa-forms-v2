insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'qa-record-attachments',
  'qa-record-attachments',
  false,
  6291456,
  array['image/jpeg', 'image/png', 'image/heic', 'image/heif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

alter table public.record_attachments
  add column field_id text not null default 'documents';

alter table public.record_attachments
  alter column field_id drop default;

alter table public.record_attachments
  add constraint record_attachments_field_id_format
  check (field_id ~ '^[a-z][a-zA-Z0-9]*$');

create table public.public_submission_rate_events (
  id bigint generated always as identity primary key,
  fingerprint text not null,
  created_at timestamptz not null default now(),
  constraint public_submission_rate_events_fingerprint_sha256
    check (fingerprint ~ '^[0-9a-f]{64}$')
);

create index public_submission_rate_events_fingerprint_created_idx
  on public.public_submission_rate_events (fingerprint, created_at desc);

alter table public.public_submission_rate_events enable row level security;
alter table public.public_submission_rate_events force row level security;
revoke all on table public.public_submission_rate_events from public, anon, authenticated;
grant all on table public.public_submission_rate_events to service_role;
grant usage, select on sequence public.public_submission_rate_events_id_seq to service_role;

create function public.consume_public_submission_rate_limit(p_fingerprint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid submission fingerprint' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_fingerprint, 0));

  delete from public.public_submission_rate_events
  where created_at < pg_catalog.now() - interval '24 hours';

  if (
    select pg_catalog.count(*)
    from public.public_submission_rate_events
    where fingerprint = p_fingerprint
      and created_at >= pg_catalog.now() - interval '1 hour'
  ) >= 30 then
    raise exception 'submission rate limit exceeded' using errcode = 'P0001';
  end if;

  insert into public.public_submission_rate_events (fingerprint)
  values (p_fingerprint);
end;
$$;

revoke all on function public.consume_public_submission_rate_limit(text)
  from public, anon, authenticated;
grant execute on function public.consume_public_submission_rate_limit(text)
  to service_role;

update public.form_versions
set status = 'retired',
    retired_at = now()
where id = '10000000-0000-0000-0000-000000000221'
  and status = 'published';

insert into public.form_versions (
  id,
  organization_id,
  form_template_id,
  version,
  status,
  definition,
  published_at
)
values (
  '10000000-0000-0000-0000-000000000231',
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000201',
  3,
  'published',
  $definition$
  {
    "name": "Receiving Documents",
    "code": "Photos",
    "scope": "line",
    "category": "Receiving",
    "frequency": "Each delivery",
    "description": "Photos of the paperwork that comes with a delivery (BOL, invoice, packing slip, COA).",
    "sections": [
      {
        "title": "Document pages",
        "fields": [
          {
            "id": "documents",
            "label": "",
            "type": "photos",
            "big": true,
            "required": true,
            "minFiles": 1,
            "maxFiles": 10,
            "maxBytes": 6291456,
            "allowedMimeTypes": ["image/jpeg", "image/png", "image/heic", "image/heif"]
          }
        ]
      },
      {
        "title": "Submit",
        "fields": [
          {
            "id": "uploader",
            "label": "Uploader name",
            "type": "text",
            "required": true,
            "placeholder": "Enter your name before submitting",
            "wide": true
          }
        ]
      }
    ],
    "noPaper": true,
    "order": 1.5
  }
  $definition$::jsonb,
  now()
);

create function public.commit_receiving_documents(
  p_record_id uuid,
  p_idempotency_key uuid,
  p_uploader_name text,
  p_event_at timestamptz,
  p_attachments jsonb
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
    source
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
    'digital'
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

revoke all on function public.commit_receiving_documents(uuid, uuid, text, timestamptz, jsonb)
  from public, anon, authenticated;
grant execute on function public.commit_receiving_documents(uuid, uuid, text, timestamptz, jsonb)
  to service_role;
