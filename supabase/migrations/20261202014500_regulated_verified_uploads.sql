create table public.regulated_upload_reservations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  facility_id uuid not null,
  workflow_id uuid not null,
  field_id text not null,
  purpose text not null,
  pending_path text not null,
  final_path text not null,
  file_name text not null,
  content_type text not null,
  byte_size bigint not null,
  client_sha256 text not null,
  verified_sha256 text,
  status text not null default 'reserved',
  reserved_by_user_id uuid not null references public.profiles(id) on delete restrict,
  idempotency_key uuid not null,
  expires_at timestamptz not null,
  verified_at timestamptz,
  attached_revision_id uuid,
  created_at timestamptz not null default now(),
  foreign key (workflow_id, facility_id, organization_id)
    references public.record_workflows(id, facility_id, organization_id) on delete restrict,
  foreign key (attached_revision_id, workflow_id, facility_id, organization_id)
    references public.record_revisions(id, workflow_id, facility_id, organization_id) on delete restrict,
  unique (organization_id, idempotency_key),
  unique (pending_path),
  unique (final_path),
  constraint regulated_upload_reservations_field_id
    check (field_id ~ '^[a-z][a-zA-Z0-9]*$'),
  constraint regulated_upload_reservations_purpose
    check (purpose in ('paper_log', 'form_field', 'supporting')),
  constraint regulated_upload_reservations_paths check (
    btrim(pending_path) <> '' and btrim(final_path) <> ''
  ),
  constraint regulated_upload_reservations_file_name check (btrim(file_name) <> ''),
  constraint regulated_upload_reservations_content_type
    check (content_type in ('image/jpeg', 'image/png', 'image/heic', 'image/heif')),
  constraint regulated_upload_reservations_byte_size
    check (byte_size between 1 and 6291456),
  constraint regulated_upload_reservations_client_hash
    check (client_sha256 ~ '^[0-9a-f]{64}$'),
  constraint regulated_upload_reservations_verified_hash
    check (verified_sha256 is null or verified_sha256 ~ '^[0-9a-f]{64}$'),
  constraint regulated_upload_reservations_status
    check (status in ('reserved', 'verified', 'attached', 'expired')),
  constraint regulated_upload_reservations_expiry check (expires_at > created_at),
  constraint regulated_upload_reservations_state check (
    (status = 'reserved' and verified_sha256 is null and verified_at is null and attached_revision_id is null)
    or (status = 'verified' and verified_sha256 is not null and verified_at is not null and attached_revision_id is null)
    or (status = 'attached' and verified_sha256 is not null and verified_at is not null and attached_revision_id is not null)
    or (status = 'expired' and attached_revision_id is null)
  )
);

create index regulated_upload_reservations_workflow_status_idx
  on public.regulated_upload_reservations (workflow_id, status, expires_at);

alter table public.regulated_upload_reservations enable row level security;
alter table public.regulated_upload_reservations force row level security;

revoke all on table public.regulated_upload_reservations from public, anon, authenticated;
grant all on table public.regulated_upload_reservations to service_role;

create function public.assert_regulated_attachment_allowed(
  p_workflow_id uuid,
  p_field_id text,
  p_purpose text,
  p_content_type text,
  p_byte_size bigint
)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_definition jsonb;
  v_photo_spec jsonb;
  v_allowed_types jsonb;
begin
  if p_content_type not in ('image/jpeg', 'image/png', 'image/heic', 'image/heif')
    or p_byte_size not between 1 and 6291456
  then
    raise exception 'regulated uploads must be a supported image no larger than 6 MB' using errcode = '23514';
  end if;

  if p_purpose = 'paper_log' then
    if p_field_id <> 'paperLog' then
      raise exception 'paper-log attachments must use field_id paperLog' using errcode = '23514';
    end if;
    return;
  end if;

  if p_purpose = 'supporting' then
    return;
  end if;

  if p_purpose <> 'form_field' then
    raise exception 'invalid regulated attachment purpose' using errcode = '23514';
  end if;

  select version.definition
  into v_definition
  from public.record_workflows workflow
  join public.form_versions version on version.id = workflow.form_version_id
  where workflow.id = p_workflow_id;

  if v_definition is null then
    raise exception 'record workflow not found' using errcode = 'P0002';
  end if;

  select field
  into v_photo_spec
  from jsonb_array_elements(v_definition -> 'sections') section,
       jsonb_array_elements(section -> 'fields') field
  where field ->> 'id' = p_field_id
    and field ->> 'type' = 'photos'
  limit 1;

  if v_photo_spec is not null then
    if v_photo_spec ? 'maxBytes'
      and p_byte_size > (v_photo_spec ->> 'maxBytes')::bigint
    then
      raise exception 'attachment exceeds the published size limit for field %', p_field_id using errcode = '23514';
    end if;

    v_allowed_types := v_photo_spec -> 'allowedMimeTypes';
    if v_allowed_types is not null
      and not exists (
        select 1
        from jsonb_array_elements_text(v_allowed_types) allowed_type
        where allowed_type = p_content_type
      )
    then
      raise exception 'attachment type is not allowed for field %', p_field_id using errcode = '23514';
    end if;
    return;
  end if;

  if exists (
    select 1
    from jsonb_array_elements(v_definition -> 'sections') section,
         jsonb_array_elements(section -> 'fields') field,
         jsonb_array_elements(field -> 'columns') column_spec
    where field ->> 'id' = p_field_id
      and field ->> 'type' = 'table'
      and column_spec ->> 'type' in ('photo', 'photos')
  ) then
    return;
  end if;

  raise exception 'attachment field is not published for form version: %', p_field_id using errcode = '23514';
end;
$$;

create or replace function public.validate_regulated_attachment_field()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_regulated_attachment_allowed(
    new.workflow_id,
    new.field_id,
    new.purpose,
    new.content_type,
    new.byte_size
  );
  return new;
end;
$$;

create function public.reserve_regulated_upload(
  p_workflow_id uuid,
  p_actor_user_id uuid,
  p_field_id text,
  p_purpose text,
  p_file_name text,
  p_content_type text,
  p_byte_size bigint,
  p_client_sha256 text,
  p_idempotency_key uuid
)
returns table (upload_id uuid, pending_path text, final_path text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workflow public.record_workflows%rowtype;
  v_existing public.regulated_upload_reservations%rowtype;
  v_role text;
  v_upload_id uuid := gen_random_uuid();
  v_expires_at timestamptz := now() + interval '30 minutes';
  v_pending_path text;
  v_final_path text;
begin
  select * into v_workflow
  from public.record_workflows workflow
  where workflow.id = p_workflow_id;
  if v_workflow.id is null then
    raise exception 'record workflow not found' using errcode = 'P0002';
  end if;

  select * into v_existing
  from public.regulated_upload_reservations reservation
  where reservation.organization_id = v_workflow.organization_id
    and reservation.idempotency_key = p_idempotency_key;
  if v_existing.id is not null then
    if v_existing.workflow_id is distinct from p_workflow_id
      or v_existing.reserved_by_user_id is distinct from p_actor_user_id
      or v_existing.field_id is distinct from p_field_id
      or v_existing.purpose is distinct from p_purpose
      or v_existing.file_name is distinct from btrim(p_file_name)
      or v_existing.content_type is distinct from p_content_type
      or v_existing.byte_size is distinct from p_byte_size
      or v_existing.client_sha256 is distinct from p_client_sha256
    then
      raise exception 'idempotency key was already used for a different upload' using errcode = '23514';
    end if;
    return query select v_existing.id, v_existing.pending_path, v_existing.final_path, v_existing.expires_at;
    return;
  end if;

  v_role := public.regulated_actor_role(
    p_actor_user_id,
    v_workflow.facility_id,
    array['operator', 'qa', 'admin']
  );

  if v_workflow.status = 'draft' then
    if v_workflow.created_by_user_id <> p_actor_user_id then
      raise exception 'only the draft creator may upload initial evidence' using errcode = '42501';
    end if;
  elsif v_workflow.status = 'needs_correction' then
    if v_role = 'operator' and v_workflow.created_by_user_id <> p_actor_user_id then
      raise exception 'operators may upload evidence only for their own corrections' using errcode = '42501';
    end if;
  else
    raise exception 'workflow is not accepting upload evidence' using errcode = '55000';
  end if;

  if btrim(coalesce(p_file_name, '')) = ''
    or p_client_sha256 !~ '^[0-9a-f]{64}$'
  then
    raise exception 'upload metadata is invalid' using errcode = '22023';
  end if;

  perform public.assert_regulated_attachment_allowed(
    p_workflow_id,
    p_field_id,
    p_purpose,
    p_content_type,
    p_byte_size
  );

  v_pending_path := 'pending/regulated/' || v_workflow.id::text || '/' || v_upload_id::text;
  v_final_path := v_workflow.organization_id::text || '/' ||
    v_workflow.facility_id::text || '/regulated/' ||
    v_workflow.id::text || '/' || v_upload_id::text;

  insert into public.regulated_upload_reservations (
    id,
    organization_id,
    facility_id,
    workflow_id,
    field_id,
    purpose,
    pending_path,
    final_path,
    file_name,
    content_type,
    byte_size,
    client_sha256,
    reserved_by_user_id,
    idempotency_key,
    expires_at
  ) values (
    v_upload_id,
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    p_field_id,
    p_purpose,
    v_pending_path,
    v_final_path,
    btrim(p_file_name),
    p_content_type,
    p_byte_size,
    p_client_sha256,
    p_actor_user_id,
    p_idempotency_key,
    v_expires_at
  );

  return query select v_upload_id, v_pending_path, v_final_path, v_expires_at;
end;
$$;

create function public.verify_regulated_upload(
  p_upload_id uuid,
  p_actual_content_type text,
  p_actual_byte_size bigint,
  p_actual_sha256 text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_upload public.regulated_upload_reservations%rowtype;
begin
  select * into v_upload
  from public.regulated_upload_reservations reservation
  where reservation.id = p_upload_id
  for update;

  if v_upload.id is null then
    raise exception 'upload reservation not found' using errcode = 'P0002';
  end if;
  if v_upload.status = 'verified'
    and v_upload.verified_sha256 = p_actual_sha256
    and v_upload.content_type = p_actual_content_type
    and v_upload.byte_size = p_actual_byte_size
  then
    return v_upload.final_path;
  end if;
  if v_upload.status <> 'reserved' then
    raise exception 'upload reservation is not awaiting verification' using errcode = '55000';
  end if;
  if v_upload.expires_at < now() then
    raise exception 'upload reservation expired' using errcode = '55000';
  end if;
  if p_actual_content_type <> v_upload.content_type
    or p_actual_byte_size <> v_upload.byte_size
    or p_actual_sha256 <> v_upload.client_sha256
  then
    raise exception 'uploaded object does not match its reservation' using errcode = '23514';
  end if;

  update public.regulated_upload_reservations
  set status = 'verified',
      verified_sha256 = p_actual_sha256,
      verified_at = now()
  where id = v_upload.id;

  return v_upload.final_path;
end;
$$;

create or replace function public.insert_regulated_revision_attachments(
  p_workflow_id uuid,
  p_revision_id uuid,
  p_attachments jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_workflow public.record_workflows%rowtype;
  v_paper_photo_required boolean;
  v_requested_count integer;
  v_verified_count integer;
begin
  select workflow.*
  into v_workflow
  from public.record_workflows workflow
  where workflow.id = p_workflow_id;

  if v_workflow.id is null then
    raise exception 'record workflow not found' using errcode = 'P0002';
  end if;

  select template.paper_photo_required
  into v_paper_photo_required
  from public.form_templates template
  where template.id = v_workflow.form_template_id;

  if p_attachments is null or jsonb_typeof(p_attachments) <> 'array' then
    raise exception 'attachments must be an array' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_attachments) item
    where jsonb_typeof(item) <> 'object'
      or not (item ? 'upload_id')
      or case
        when jsonb_typeof(item) = 'object' then (select count(*) from jsonb_object_keys(item))
        else 0
      end <> 1
      or (item ->> 'upload_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ) then
    raise exception 'attachments must contain only verified upload ids' using errcode = '22023';
  end if;

  v_requested_count := jsonb_array_length(p_attachments);
  if (
    select count(distinct (item ->> 'upload_id')::uuid)
    from jsonb_array_elements(p_attachments) item
  ) <> v_requested_count then
    raise exception 'duplicate upload reservation' using errcode = '23514';
  end if;

  perform 1
  from public.regulated_upload_reservations reservation
  join jsonb_array_elements(p_attachments) item
    on reservation.id = (item ->> 'upload_id')::uuid
  for update of reservation;

  select count(*)
  into v_verified_count
  from public.regulated_upload_reservations reservation
  join jsonb_array_elements(p_attachments) item
    on reservation.id = (item ->> 'upload_id')::uuid
  where reservation.workflow_id = v_workflow.id
    and reservation.status = 'verified'
    and reservation.verified_at <= reservation.expires_at
    and reservation.verified_sha256 = reservation.client_sha256;

  if v_verified_count <> v_requested_count then
    raise exception 'every attachment must be a verified upload for this workflow' using errcode = '23514';
  end if;

  if v_paper_photo_required and not exists (
    select 1
    from public.regulated_upload_reservations reservation
    join jsonb_array_elements(p_attachments) item
      on reservation.id = (item ->> 'upload_id')::uuid
    where reservation.purpose = 'paper_log'
  ) then
    raise exception 'a completed paper-log photo is required' using errcode = '23514';
  end if;

  insert into public.regulated_record_attachments (
    id,
    organization_id,
    facility_id,
    workflow_id,
    revision_id,
    field_id,
    purpose,
    storage_path,
    file_name,
    content_type,
    byte_size,
    sha256
  )
  select
    reservation.id,
    reservation.organization_id,
    reservation.facility_id,
    reservation.workflow_id,
    p_revision_id,
    reservation.field_id,
    reservation.purpose,
    reservation.final_path,
    reservation.file_name,
    reservation.content_type,
    reservation.byte_size,
    reservation.verified_sha256
  from public.regulated_upload_reservations reservation
  join jsonb_array_elements(p_attachments) item
    on reservation.id = (item ->> 'upload_id')::uuid;

  update public.regulated_upload_reservations reservation
  set status = 'attached',
      attached_revision_id = p_revision_id
  from jsonb_array_elements(p_attachments) item
  where reservation.id = (item ->> 'upload_id')::uuid;
end;
$$;

revoke all on function public.assert_regulated_attachment_allowed(uuid, text, text, text, bigint) from public, anon, authenticated;
revoke all on function public.reserve_regulated_upload(uuid, uuid, text, text, text, text, bigint, text, uuid) from public, anon, authenticated;
revoke all on function public.verify_regulated_upload(uuid, text, bigint, text) from public, anon, authenticated;

grant execute on function public.reserve_regulated_upload(uuid, uuid, text, text, text, text, bigint, text, uuid) to service_role;
grant execute on function public.verify_regulated_upload(uuid, text, bigint, text) to service_role;
