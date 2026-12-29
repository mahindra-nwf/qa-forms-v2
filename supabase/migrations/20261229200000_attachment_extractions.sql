-- Machine-extracted information for Receiving Documents pages (owner, 2026-12-29).
-- The local document pipeline (E:\ocr: crop, PaddleOCR, local vision model, rule checks) reads each
-- page once. Its result is stored here per attachment so it is never lost and pages need not be
-- re-read. This is derived machine data: it never changes log_records, record_attachments, the
-- stored image, or any regulated table. Each pipeline run is a new immutable row; the newest row per
-- attachment is the current one. Deleting a record or image (admin delete) removes its rows.
create table public.attachment_extractions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  facility_id uuid not null references public.facilities (id),
  log_record_id uuid not null references public.log_records (id) on delete cascade,
  record_attachment_id uuid not null references public.record_attachments (id) on delete cascade,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  pipeline text not null check (pg_catalog.char_length(pipeline) between 3 and 200),
  needs_review boolean not null,
  result jsonb not null check (pg_catalog.jsonb_typeof(result) = 'object'),
  processed_at timestamptz not null,
  created_at timestamptz not null default pg_catalog.now(),
  unique (record_attachment_id, pipeline, processed_at)
);

create index attachment_extractions_record_idx
  on public.attachment_extractions (log_record_id, created_at desc);
create index attachment_extractions_org_idx on public.attachment_extractions (organization_id);
create index attachment_extractions_facility_idx on public.attachment_extractions (facility_id);

alter table public.attachment_extractions enable row level security;
alter table public.attachment_extractions force row level security;
revoke all on public.attachment_extractions from public, anon, authenticated;
grant select, delete on public.attachment_extractions to service_role;

-- results are immutable: a new pipeline version adds a row instead of editing an old one
create or replace function public.attachment_extractions_block_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'attachment extractions are immutable' using errcode = '42501';
end;
$$;

create trigger attachment_extractions_no_update
  before update on public.attachment_extractions
  for each row execute function public.attachment_extractions_block_update();

-- Store one page result. Only Receiving Documents pages qualify, and the caller must name the exact
-- bytes it read (SHA-256), so a result can never be attached to a different image. Re-sending the
-- same run of the same page returns the existing row instead of duplicating it; a new run adds a row.
-- SECURITY DEFINER because the table has no client grants; execution is limited to service_role.
create or replace function public.store_attachment_extraction(
  p_attachment_id uuid,
  p_source_sha256 text,
  p_pipeline text,
  p_needs_review boolean,
  p_result jsonb,
  p_processed_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attachment public.record_attachments%rowtype;
  v_id uuid;
begin
  select a.* into v_attachment
  from public.record_attachments a
  join public.log_records r on r.id = a.log_record_id
  join public.form_templates t on t.id = r.form_template_id
  where a.id = p_attachment_id
    and t.key = 'receiving-documents'
    and a.field_id = 'documents';
  if not found then
    raise exception 'attachment not found or not a Receiving Documents page' using errcode = 'P0002';
  end if;

  if p_source_sha256 is distinct from v_attachment.sha256 then
    raise exception 'source image does not match the stored attachment' using errcode = '22023';
  end if;

  if p_result is null or pg_catalog.jsonb_typeof(p_result) <> 'object'
     or pg_catalog.octet_length(p_result::text) > 262144 then
    raise exception 'invalid extraction result' using errcode = '22023';
  end if;

  if p_processed_at is null or p_processed_at > pg_catalog.now() + interval '5 minutes' then
    raise exception 'invalid processing time' using errcode = '22023';
  end if;

  insert into public.attachment_extractions (
    organization_id, facility_id, log_record_id, record_attachment_id,
    source_sha256, pipeline, needs_review, result, processed_at
  )
  values (
    v_attachment.organization_id, v_attachment.facility_id, v_attachment.log_record_id, v_attachment.id,
    p_source_sha256, p_pipeline, coalesce(p_needs_review, true), p_result, p_processed_at
  )
  on conflict (record_attachment_id, pipeline, processed_at) do nothing
  returning id into v_id;

  if v_id is null then
    select id into strict v_id from public.attachment_extractions
    where record_attachment_id = p_attachment_id and pipeline = p_pipeline and processed_at = p_processed_at;
  end if;
  return v_id;
end;
$$;

revoke all on function public.store_attachment_extraction(uuid, text, text, boolean, jsonb, timestamptz)
  from public, anon, authenticated;
grant execute on function public.store_attachment_extraction(uuid, text, text, boolean, jsonb, timestamptz)
  to service_role;
