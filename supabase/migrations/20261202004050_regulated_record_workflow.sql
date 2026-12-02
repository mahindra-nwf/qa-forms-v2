create table public.record_workflows (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  facility_id uuid not null,
  region_id uuid not null,
  form_template_id uuid not null,
  form_version_id uuid not null,
  created_by_user_id uuid not null references public.profiles(id) on delete restrict,
  event_at timestamptz not null,
  draft_answers jsonb not null,
  draft_revision integer not null default 1,
  status text not null default 'draft',
  current_revision_id uuid,
  official_log_record_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (region_id, facility_id, organization_id)
    references public.regions(id, facility_id, organization_id) on delete restrict,
  foreign key (form_template_id, organization_id)
    references public.form_templates(id, organization_id) on delete restrict,
  foreign key (form_version_id, form_template_id, organization_id)
    references public.form_versions(id, form_template_id, organization_id) on delete restrict,
  foreign key (official_log_record_id, facility_id, organization_id)
    references public.log_records(id, facility_id, organization_id) on delete restrict,
  unique (id, facility_id, organization_id),
  constraint record_workflows_draft_answers_object
    check (jsonb_typeof(draft_answers) = 'object'),
  constraint record_workflows_draft_revision_positive check (draft_revision > 0),
  constraint record_workflows_status
    check (status in ('draft', 'submitted', 'needs_correction', 'approved')),
  constraint record_workflows_official_record_consistent check (
    (status = 'approved' and official_log_record_id is not null)
    or (status <> 'approved' and official_log_record_id is null)
  )
);

create table public.record_revisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  facility_id uuid not null,
  workflow_id uuid not null,
  form_version_id uuid not null,
  revision_number integer not null,
  previous_revision_id uuid,
  event_at timestamptz not null,
  answers jsonb not null,
  origin text not null,
  created_by_user_id uuid not null references public.profiles(id) on delete restrict,
  correction_reason text,
  previous_hash text,
  revision_hash text not null,
  created_at timestamptz not null default now(),
  foreign key (workflow_id, facility_id, organization_id)
    references public.record_workflows(id, facility_id, organization_id) on delete restrict,
  foreign key (form_version_id)
    references public.form_versions(id) on delete restrict,
  foreign key (previous_revision_id)
    references public.record_revisions(id) on delete restrict,
  unique (workflow_id, revision_number),
  unique (id, workflow_id, facility_id, organization_id),
  constraint record_revisions_number_positive check (revision_number > 0),
  constraint record_revisions_answers_object check (jsonb_typeof(answers) = 'object'),
  constraint record_revisions_origin check (origin in ('initial', 'correction')),
  constraint record_revisions_correction_reason check (
    (origin = 'initial' and correction_reason is null)
    or (origin = 'correction' and btrim(coalesce(correction_reason, '')) <> '')
  ),
  constraint record_revisions_previous_hash_format check (
    previous_hash is null or previous_hash ~ '^[0-9a-f]{64}$'
  ),
  constraint record_revisions_hash_format check (revision_hash ~ '^[0-9a-f]{64}$')
);

alter table public.record_workflows
  add constraint record_workflows_current_revision_fk
  foreign key (current_revision_id, id, facility_id, organization_id)
  references public.record_revisions(id, workflow_id, facility_id, organization_id)
  on delete restrict;

create table public.record_signatures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  facility_id uuid not null,
  workflow_id uuid not null,
  revision_id uuid not null,
  signed_by_user_id uuid not null references public.profiles(id) on delete restrict,
  meaning text not null,
  revision_hash text not null,
  reauthenticated_at timestamptz not null,
  signed_at timestamptz not null default now(),
  foreign key (revision_id, workflow_id, facility_id, organization_id)
    references public.record_revisions(id, workflow_id, facility_id, organization_id) on delete restrict,
  unique (revision_id, meaning),
  constraint record_signatures_meaning
    check (meaning in ('performed_by', 'corrected_by', 'verified_by', 'approved_by')),
  constraint record_signatures_hash_format check (revision_hash ~ '^[0-9a-f]{64}$'),
  constraint record_signatures_reauthentication_time check (
    reauthenticated_at <= signed_at + interval '5 seconds'
    and reauthenticated_at >= signed_at - interval '60 seconds'
  )
);

create table public.record_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  facility_id uuid not null,
  workflow_id uuid not null,
  revision_id uuid not null,
  reviewer_user_id uuid not null references public.profiles(id) on delete restrict,
  decision text not null,
  comments text,
  reauthenticated_at timestamptz not null,
  reviewed_at timestamptz not null default now(),
  foreign key (revision_id, workflow_id, facility_id, organization_id)
    references public.record_revisions(id, workflow_id, facility_id, organization_id) on delete restrict,
  unique (revision_id),
  constraint record_reviews_decision check (decision in ('needs_correction', 'approved')),
  constraint record_reviews_correction_comments check (
    decision <> 'needs_correction' or btrim(coalesce(comments, '')) <> ''
  ),
  constraint record_reviews_reauthentication_time check (
    reauthenticated_at <= reviewed_at + interval '5 seconds'
    and reauthenticated_at >= reviewed_at - interval '60 seconds'
  )
);

create table public.regulated_record_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  facility_id uuid not null,
  workflow_id uuid not null,
  revision_id uuid not null,
  field_id text not null,
  purpose text not null,
  storage_path text not null,
  file_name text not null,
  content_type text not null,
  byte_size bigint not null,
  sha256 text not null,
  created_at timestamptz not null default now(),
  foreign key (revision_id, workflow_id, facility_id, organization_id)
    references public.record_revisions(id, workflow_id, facility_id, organization_id) on delete restrict,
  unique (revision_id, storage_path),
  constraint regulated_record_attachments_field_id
    check (field_id ~ '^[a-z][a-zA-Z0-9]*$'),
  constraint regulated_record_attachments_purpose
    check (purpose in ('paper_log', 'form_field', 'supporting')),
  constraint regulated_record_attachments_text_not_blank check (
    btrim(storage_path) <> ''
    and btrim(file_name) <> ''
    and btrim(content_type) <> ''
  ),
  constraint regulated_record_attachments_byte_size_positive check (byte_size > 0),
  constraint regulated_record_attachments_sha256_format check (sha256 ~ '^[0-9a-f]{64}$')
);

create table public.record_audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  facility_id uuid not null,
  workflow_id uuid not null,
  revision_id uuid,
  actor_user_id uuid not null references public.profiles(id) on delete restrict,
  event_type text not null,
  idempotency_key uuid not null,
  details jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  foreign key (workflow_id, facility_id, organization_id)
    references public.record_workflows(id, facility_id, organization_id) on delete restrict,
  foreign key (revision_id, workflow_id, facility_id, organization_id)
    references public.record_revisions(id, workflow_id, facility_id, organization_id) on delete restrict,
  unique (organization_id, idempotency_key),
  constraint record_audit_events_type check (
    event_type in (
      'draft_created',
      'draft_saved',
      'revision_submitted',
      'correction_submitted',
      'revision_rejected',
      'revision_approved'
    )
  ),
  constraint record_audit_events_details_object check (jsonb_typeof(details) = 'object')
);

create index record_workflows_creator_status_idx
  on public.record_workflows (created_by_user_id, status, updated_at desc);
create index record_workflows_facility_status_idx
  on public.record_workflows (facility_id, status, updated_at desc);
create index record_workflows_region_template_idx
  on public.record_workflows (region_id, form_template_id, event_at desc);
create index record_workflows_form_version_idx on public.record_workflows (form_version_id);
create index record_workflows_official_log_record_idx
  on public.record_workflows (official_log_record_id)
  where official_log_record_id is not null;
create index record_revisions_previous_revision_idx
  on public.record_revisions (previous_revision_id)
  where previous_revision_id is not null;
create index record_revisions_form_version_idx on public.record_revisions (form_version_id);
create index record_revisions_created_by_idx on public.record_revisions (created_by_user_id);
create index record_signatures_workflow_idx on public.record_signatures (workflow_id, signed_at);
create index record_signatures_user_idx on public.record_signatures (signed_by_user_id);
create index record_reviews_workflow_idx on public.record_reviews (workflow_id, reviewed_at);
create index record_reviews_reviewer_idx on public.record_reviews (reviewer_user_id);
create index regulated_record_attachments_workflow_idx
  on public.regulated_record_attachments (workflow_id, revision_id);
create index record_audit_events_workflow_idx
  on public.record_audit_events (workflow_id, occurred_at, id);
create index record_audit_events_revision_idx
  on public.record_audit_events (revision_id)
  where revision_id is not null;
create index record_audit_events_actor_idx on public.record_audit_events (actor_user_id);

create function public.protect_regulated_evidence()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'submitted revisions, signatures, reviews, attachments, and audit events are immutable'
    using errcode = '55000';
end;
$$;

create trigger protect_record_revision_before_change
before update or delete on public.record_revisions
for each row execute function public.protect_regulated_evidence();
create trigger protect_record_signature_before_change
before update or delete on public.record_signatures
for each row execute function public.protect_regulated_evidence();
create trigger protect_record_review_before_change
before update or delete on public.record_reviews
for each row execute function public.protect_regulated_evidence();
create trigger protect_regulated_record_attachment_before_change
before update or delete on public.regulated_record_attachments
for each row execute function public.protect_regulated_evidence();
create trigger protect_record_audit_event_before_change
before update or delete on public.record_audit_events
for each row execute function public.protect_regulated_evidence();

create function public.regulated_revision_hash(
  p_workflow_id uuid,
  p_revision_number integer,
  p_form_version_id uuid,
  p_event_at timestamptz,
  p_answers jsonb,
  p_origin text,
  p_created_by_user_id uuid,
  p_correction_reason text,
  p_previous_hash text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(
    extensions.digest(
      convert_to(
        coalesce(p_previous_hash, '') || jsonb_build_object(
          'workflow_id', p_workflow_id,
          'revision_number', p_revision_number,
          'form_version_id', p_form_version_id,
          'event_at', p_event_at,
          'answers', p_answers,
          'origin', p_origin,
          'created_by_user_id', p_created_by_user_id,
          'correction_reason', p_correction_reason
        )::text,
        'UTF8'
      ),
      'sha256'
    ),
    'hex'
  );
$$;

create function public.assert_fresh_reauthentication(p_reauthenticated_at timestamptz)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  if p_reauthenticated_at is null
    or p_reauthenticated_at < now() - interval '60 seconds'
    or p_reauthenticated_at > now() + interval '5 seconds'
  then
    raise exception 'fresh reauthentication is required' using errcode = '28000';
  end if;
end;
$$;

create function public.regulated_actor_role(
  p_user_id uuid,
  p_facility_id uuid,
  p_allowed_roles text[]
)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_role text;
begin
  select membership.role
  into v_role
  from public.facility_memberships membership
  join public.profiles profile on profile.id = membership.user_id
  where membership.facility_id = p_facility_id
    and membership.user_id = p_user_id
    and membership.active
    and profile.active
    and membership.role = any(p_allowed_roles);

  if v_role is null then
    raise exception 'actor is not authorized for this operation' using errcode = '42501';
  end if;

  return v_role;
end;
$$;

create function public.insert_regulated_revision_attachments(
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

  if v_paper_photo_required and not exists (
    select 1
    from jsonb_to_recordset(p_attachments) as attachment(purpose text)
    where attachment.purpose = 'paper_log'
  ) then
    raise exception 'a completed paper-log photo is required' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_attachments) as attachment(
      field_id text,
      purpose text,
      storage_path text,
      file_name text,
      content_type text,
      byte_size bigint,
      sha256 text
    )
    where attachment.field_id is null
      or attachment.field_id !~ '^[a-z][a-zA-Z0-9]*$'
      or attachment.purpose not in ('paper_log', 'form_field', 'supporting')
      or btrim(coalesce(attachment.storage_path, '')) = ''
      or attachment.storage_path not like (
        v_workflow.organization_id::text || '/' ||
        v_workflow.facility_id::text || '/regulated/' ||
        v_workflow.id::text || '/%'
      )
      or btrim(coalesce(attachment.file_name, '')) = ''
      or btrim(coalesce(attachment.content_type, '')) = ''
      or attachment.byte_size is null
      or attachment.byte_size <= 0
      or attachment.sha256 !~ '^[0-9a-f]{64}$'
  ) then
    raise exception 'attachment metadata is invalid' using errcode = '23514';
  end if;

  insert into public.regulated_record_attachments (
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
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    p_revision_id,
    attachment.field_id,
    attachment.purpose,
    attachment.storage_path,
    attachment.file_name,
    attachment.content_type,
    attachment.byte_size,
    attachment.sha256
  from jsonb_to_recordset(p_attachments) as attachment(
    field_id text,
    purpose text,
    storage_path text,
    file_name text,
    content_type text,
    byte_size bigint,
    sha256 text
  );
end;
$$;

create function public.save_regulated_draft(
  p_workflow_id uuid,
  p_organization_id uuid,
  p_facility_id uuid,
  p_region_id uuid,
  p_form_template_id uuid,
  p_form_version_id uuid,
  p_actor_user_id uuid,
  p_event_at timestamptz,
  p_answers jsonb,
  p_expected_draft_revision integer,
  p_idempotency_key uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workflow public.record_workflows%rowtype;
  v_existing_workflow_id uuid;
  v_role text;
  v_event_type text;
begin
  if jsonb_typeof(p_answers) <> 'object' then
    raise exception 'draft answers must be an object' using errcode = '22023';
  end if;

  select audit.workflow_id
  into v_existing_workflow_id
  from public.record_audit_events audit
  where audit.organization_id = p_organization_id
    and audit.idempotency_key = p_idempotency_key;

  if v_existing_workflow_id is not null then
    return v_existing_workflow_id;
  end if;

  v_role := public.regulated_actor_role(
    p_actor_user_id,
    p_facility_id,
    array['operator', 'qa', 'admin']
  );

  if v_role = 'operator' and not exists (
    select 1
    from public.region_assignments assignment
    where assignment.region_id = p_region_id
      and assignment.facility_id = p_facility_id
      and assignment.organization_id = p_organization_id
      and assignment.user_id = p_actor_user_id
  ) then
    raise exception 'operator is not assigned to this region' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.form_templates template
    join public.form_versions version
      on version.form_template_id = template.id
      and version.organization_id = template.organization_id
    join public.region_form_assignments assignment
      on assignment.form_template_id = template.id
      and assignment.organization_id = template.organization_id
    where template.id = p_form_template_id
      and template.organization_id = p_organization_id
      and template.record_classification = 'regulated_record'
      and template.approval_required
      and template.submission_identity = 'authenticated_user'
      and template.active
      and version.id = p_form_version_id
      and version.status = 'published'
      and assignment.region_id = p_region_id
      and assignment.facility_id = p_facility_id
      and assignment.active
  ) then
    raise exception 'active regulated form assignment not found' using errcode = '23503';
  end if;

  if p_workflow_id is null then
    if p_expected_draft_revision <> 0 then
      raise exception 'new drafts require expected revision 0' using errcode = '40001';
    end if;

    insert into public.record_workflows (
      organization_id,
      facility_id,
      region_id,
      form_template_id,
      form_version_id,
      created_by_user_id,
      event_at,
      draft_answers
    ) values (
      p_organization_id,
      p_facility_id,
      p_region_id,
      p_form_template_id,
      p_form_version_id,
      p_actor_user_id,
      p_event_at,
      p_answers
    ) returning * into v_workflow;
    v_event_type := 'draft_created';
  else
    select *
    into v_workflow
    from public.record_workflows workflow
    where workflow.id = p_workflow_id
    for update;

    if v_workflow.id is null then
      raise exception 'record workflow not found' using errcode = 'P0002';
    end if;
    if v_workflow.created_by_user_id <> p_actor_user_id then
      raise exception 'only the draft creator may save this draft' using errcode = '42501';
    end if;
    if v_workflow.status <> 'draft' then
      raise exception 'only draft workflows may be saved' using errcode = '55000';
    end if;
    if v_workflow.draft_revision <> p_expected_draft_revision then
      raise exception 'stale draft revision' using errcode = '40001';
    end if;
    if v_workflow.organization_id <> p_organization_id
      or v_workflow.facility_id <> p_facility_id
      or v_workflow.region_id <> p_region_id
      or v_workflow.form_template_id <> p_form_template_id
      or v_workflow.form_version_id <> p_form_version_id
    then
      raise exception 'draft identity cannot be changed' using errcode = '23514';
    end if;

    update public.record_workflows
    set draft_answers = p_answers,
        event_at = p_event_at,
        draft_revision = draft_revision + 1,
        updated_at = now()
    where id = v_workflow.id
    returning * into v_workflow;
    v_event_type := 'draft_saved';
  end if;

  insert into public.record_audit_events (
    organization_id,
    facility_id,
    workflow_id,
    actor_user_id,
    event_type,
    idempotency_key,
    details
  ) values (
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    p_actor_user_id,
    v_event_type,
    p_idempotency_key,
    jsonb_build_object('draft_revision', v_workflow.draft_revision)
  );

  return v_workflow.id;
end;
$$;

create function public.submit_regulated_draft(
  p_workflow_id uuid,
  p_actor_user_id uuid,
  p_expected_draft_revision integer,
  p_idempotency_key uuid,
  p_reauthenticated_at timestamptz,
  p_attachments jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workflow public.record_workflows%rowtype;
  v_revision public.record_revisions%rowtype;
  v_existing_revision_id uuid;
  v_hash text;
begin
  perform public.assert_fresh_reauthentication(p_reauthenticated_at);

  select * into v_workflow
  from public.record_workflows workflow
  where workflow.id = p_workflow_id
  for update;

  if v_workflow.id is null then
    raise exception 'record workflow not found' using errcode = 'P0002';
  end if;

  select audit.revision_id
  into v_existing_revision_id
  from public.record_audit_events audit
  where audit.organization_id = v_workflow.organization_id
    and audit.idempotency_key = p_idempotency_key;
  if v_existing_revision_id is not null then
    return v_existing_revision_id;
  end if;

  perform public.regulated_actor_role(
    p_actor_user_id,
    v_workflow.facility_id,
    array['operator', 'qa', 'admin']
  );

  if v_workflow.created_by_user_id <> p_actor_user_id then
    raise exception 'only the draft creator may submit the initial revision' using errcode = '42501';
  end if;
  if v_workflow.status <> 'draft' then
    raise exception 'workflow is not a draft' using errcode = '55000';
  end if;
  if v_workflow.draft_revision <> p_expected_draft_revision then
    raise exception 'stale draft revision' using errcode = '40001';
  end if;

  v_hash := public.regulated_revision_hash(
    v_workflow.id,
    1,
    v_workflow.form_version_id,
    v_workflow.event_at,
    v_workflow.draft_answers,
    'initial',
    p_actor_user_id,
    null,
    null
  );

  insert into public.record_revisions (
    organization_id,
    facility_id,
    workflow_id,
    form_version_id,
    revision_number,
    event_at,
    answers,
    origin,
    created_by_user_id,
    revision_hash
  ) values (
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    v_workflow.form_version_id,
    1,
    v_workflow.event_at,
    v_workflow.draft_answers,
    'initial',
    p_actor_user_id,
    v_hash
  ) returning * into v_revision;

  perform public.insert_regulated_revision_attachments(
    v_workflow.id,
    v_revision.id,
    p_attachments
  );

  insert into public.record_signatures (
    organization_id,
    facility_id,
    workflow_id,
    revision_id,
    signed_by_user_id,
    meaning,
    revision_hash,
    reauthenticated_at
  ) values (
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    v_revision.id,
    p_actor_user_id,
    'performed_by',
    v_revision.revision_hash,
    p_reauthenticated_at
  );

  update public.record_workflows
  set status = 'submitted',
      current_revision_id = v_revision.id,
      updated_at = now()
  where id = v_workflow.id;

  insert into public.record_audit_events (
    organization_id,
    facility_id,
    workflow_id,
    revision_id,
    actor_user_id,
    event_type,
    idempotency_key,
    details
  ) values (
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    v_revision.id,
    p_actor_user_id,
    'revision_submitted',
    p_idempotency_key,
    jsonb_build_object('revision_number', v_revision.revision_number)
  );

  return v_revision.id;
end;
$$;

create function public.submit_regulated_correction(
  p_workflow_id uuid,
  p_actor_user_id uuid,
  p_expected_revision_number integer,
  p_event_at timestamptz,
  p_answers jsonb,
  p_correction_reason text,
  p_idempotency_key uuid,
  p_reauthenticated_at timestamptz,
  p_attachments jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workflow public.record_workflows%rowtype;
  v_previous public.record_revisions%rowtype;
  v_revision public.record_revisions%rowtype;
  v_existing_revision_id uuid;
  v_role text;
  v_hash text;
begin
  perform public.assert_fresh_reauthentication(p_reauthenticated_at);
  if jsonb_typeof(p_answers) <> 'object' then
    raise exception 'correction answers must be an object' using errcode = '22023';
  end if;
  if btrim(coalesce(p_correction_reason, '')) = '' then
    raise exception 'a correction reason is required' using errcode = '23514';
  end if;

  select * into v_workflow
  from public.record_workflows workflow
  where workflow.id = p_workflow_id
  for update;
  if v_workflow.id is null then
    raise exception 'record workflow not found' using errcode = 'P0002';
  end if;

  select audit.revision_id
  into v_existing_revision_id
  from public.record_audit_events audit
  where audit.organization_id = v_workflow.organization_id
    and audit.idempotency_key = p_idempotency_key;
  if v_existing_revision_id is not null then
    return v_existing_revision_id;
  end if;

  v_role := public.regulated_actor_role(
    p_actor_user_id,
    v_workflow.facility_id,
    array['operator', 'qa', 'admin']
  );
  if v_role = 'operator' and v_workflow.created_by_user_id <> p_actor_user_id then
    raise exception 'operators may correct only their own records' using errcode = '42501';
  end if;
  if v_workflow.status <> 'needs_correction' then
    raise exception 'workflow is not awaiting correction' using errcode = '55000';
  end if;

  select * into v_previous
  from public.record_revisions revision
  where revision.id = v_workflow.current_revision_id;
  if v_previous.revision_number <> p_expected_revision_number then
    raise exception 'stale record revision' using errcode = '40001';
  end if;

  v_hash := public.regulated_revision_hash(
    v_workflow.id,
    v_previous.revision_number + 1,
    v_workflow.form_version_id,
    p_event_at,
    p_answers,
    'correction',
    p_actor_user_id,
    p_correction_reason,
    v_previous.revision_hash
  );

  insert into public.record_revisions (
    organization_id,
    facility_id,
    workflow_id,
    form_version_id,
    revision_number,
    previous_revision_id,
    event_at,
    answers,
    origin,
    created_by_user_id,
    correction_reason,
    previous_hash,
    revision_hash
  ) values (
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    v_workflow.form_version_id,
    v_previous.revision_number + 1,
    v_previous.id,
    p_event_at,
    p_answers,
    'correction',
    p_actor_user_id,
    p_correction_reason,
    v_previous.revision_hash,
    v_hash
  ) returning * into v_revision;

  perform public.insert_regulated_revision_attachments(
    v_workflow.id,
    v_revision.id,
    p_attachments
  );

  insert into public.record_signatures (
    organization_id,
    facility_id,
    workflow_id,
    revision_id,
    signed_by_user_id,
    meaning,
    revision_hash,
    reauthenticated_at
  ) values (
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    v_revision.id,
    p_actor_user_id,
    'corrected_by',
    v_revision.revision_hash,
    p_reauthenticated_at
  );

  update public.record_workflows
  set status = 'submitted',
      event_at = p_event_at,
      draft_answers = p_answers,
      draft_revision = draft_revision + 1,
      current_revision_id = v_revision.id,
      updated_at = now()
  where id = v_workflow.id;

  insert into public.record_audit_events (
    organization_id,
    facility_id,
    workflow_id,
    revision_id,
    actor_user_id,
    event_type,
    idempotency_key,
    details
  ) values (
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    v_revision.id,
    p_actor_user_id,
    'correction_submitted',
    p_idempotency_key,
    jsonb_build_object(
      'revision_number', v_revision.revision_number,
      'reason', p_correction_reason
    )
  );

  return v_revision.id;
end;
$$;

create function public.review_regulated_revision(
  p_workflow_id uuid,
  p_revision_id uuid,
  p_reviewer_user_id uuid,
  p_decision text,
  p_comments text,
  p_idempotency_key uuid,
  p_reauthenticated_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workflow public.record_workflows%rowtype;
  v_revision public.record_revisions%rowtype;
  v_existing_revision_id uuid;
  v_log_record_id uuid;
  v_signature_meaning text;
  v_event_type text;
begin
  perform public.assert_fresh_reauthentication(p_reauthenticated_at);
  if p_decision not in ('needs_correction', 'approved') then
    raise exception 'invalid review decision' using errcode = '22023';
  end if;
  if p_decision = 'needs_correction' and btrim(coalesce(p_comments, '')) = '' then
    raise exception 'correction instructions are required' using errcode = '23514';
  end if;

  select * into v_workflow
  from public.record_workflows workflow
  where workflow.id = p_workflow_id
  for update;
  if v_workflow.id is null then
    raise exception 'record workflow not found' using errcode = 'P0002';
  end if;

  select audit.revision_id
  into v_existing_revision_id
  from public.record_audit_events audit
  where audit.organization_id = v_workflow.organization_id
    and audit.idempotency_key = p_idempotency_key;
  if v_existing_revision_id is not null then
    return v_existing_revision_id;
  end if;

  perform public.regulated_actor_role(
    p_reviewer_user_id,
    v_workflow.facility_id,
    array['qa', 'admin']
  );

  if v_workflow.status <> 'submitted' or v_workflow.current_revision_id <> p_revision_id then
    raise exception 'revision is not the current submitted revision' using errcode = '40001';
  end if;

  select * into v_revision
  from public.record_revisions revision
  where revision.id = p_revision_id;
  if v_revision.created_by_user_id = p_reviewer_user_id then
    raise exception 'a revision creator cannot approve or review their own revision' using errcode = '42501';
  end if;

  v_signature_meaning := case
    when p_decision = 'approved' then 'approved_by'
    else 'verified_by'
  end;
  v_event_type := case
    when p_decision = 'approved' then 'revision_approved'
    else 'revision_rejected'
  end;

  insert into public.record_signatures (
    organization_id,
    facility_id,
    workflow_id,
    revision_id,
    signed_by_user_id,
    meaning,
    revision_hash,
    reauthenticated_at
  ) values (
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    v_revision.id,
    p_reviewer_user_id,
    v_signature_meaning,
    v_revision.revision_hash,
    p_reauthenticated_at
  );

  insert into public.record_reviews (
    organization_id,
    facility_id,
    workflow_id,
    revision_id,
    reviewer_user_id,
    decision,
    comments,
    reauthenticated_at
  ) values (
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    v_revision.id,
    p_reviewer_user_id,
    p_decision,
    p_comments,
    p_reauthenticated_at
  );

  if p_decision = 'approved' then
    insert into public.log_records (
      organization_id,
      facility_id,
      region_id,
      form_template_id,
      form_version_id,
      status,
      answers,
      submitted_by_user_id,
      event_at,
      idempotency_key,
      source
    ) values (
      v_workflow.organization_id,
      v_workflow.facility_id,
      v_workflow.region_id,
      v_workflow.form_template_id,
      v_workflow.form_version_id,
      'completed',
      v_revision.answers,
      v_workflow.created_by_user_id,
      v_revision.event_at,
      p_idempotency_key,
      'digital'
    ) returning id into v_log_record_id;

    insert into public.record_attachments (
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
      attachment.organization_id,
      attachment.facility_id,
      v_log_record_id,
      attachment.field_id,
      attachment.storage_path,
      attachment.file_name,
      attachment.content_type,
      attachment.byte_size,
      attachment.sha256
    from public.regulated_record_attachments attachment
    where attachment.revision_id = v_revision.id;

    update public.record_workflows
    set status = 'approved',
        official_log_record_id = v_log_record_id,
        updated_at = now()
    where id = v_workflow.id;
  else
    update public.record_workflows
    set status = 'needs_correction',
        updated_at = now()
    where id = v_workflow.id;
  end if;

  insert into public.record_audit_events (
    organization_id,
    facility_id,
    workflow_id,
    revision_id,
    actor_user_id,
    event_type,
    idempotency_key,
    details
  ) values (
    v_workflow.organization_id,
    v_workflow.facility_id,
    v_workflow.id,
    v_revision.id,
    p_reviewer_user_id,
    v_event_type,
    p_idempotency_key,
    jsonb_build_object('decision', p_decision, 'comments', p_comments)
  );

  return v_revision.id;
end;
$$;

create function public.verify_regulated_revision_chain(p_workflow_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_revision public.record_revisions%rowtype;
  v_expected_previous_id uuid;
  v_expected_previous_hash text;
  v_expected_hash text;
begin
  for v_revision in
    select *
    from public.record_revisions revision
    where revision.workflow_id = p_workflow_id
    order by revision.revision_number
  loop
    if v_revision.previous_revision_id is distinct from v_expected_previous_id
      or v_revision.previous_hash is distinct from v_expected_previous_hash
    then
      return false;
    end if;

    v_expected_hash := public.regulated_revision_hash(
      v_revision.workflow_id,
      v_revision.revision_number,
      v_revision.form_version_id,
      v_revision.event_at,
      v_revision.answers,
      v_revision.origin,
      v_revision.created_by_user_id,
      v_revision.correction_reason,
      v_revision.previous_hash
    );
    if v_revision.revision_hash <> v_expected_hash then
      return false;
    end if;

    v_expected_previous_id := v_revision.id;
    v_expected_previous_hash := v_revision.revision_hash;
  end loop;

  return v_expected_previous_id is not null;
end;
$$;

alter table public.record_workflows enable row level security;
alter table public.record_revisions enable row level security;
alter table public.record_signatures enable row level security;
alter table public.record_reviews enable row level security;
alter table public.regulated_record_attachments enable row level security;
alter table public.record_audit_events enable row level security;

alter table public.record_workflows force row level security;
alter table public.record_revisions force row level security;
alter table public.record_signatures force row level security;
alter table public.record_reviews force row level security;
alter table public.regulated_record_attachments force row level security;
alter table public.record_audit_events force row level security;

revoke all on table public.record_workflows from anon, authenticated;
revoke all on table public.record_revisions from anon, authenticated;
revoke all on table public.record_signatures from anon, authenticated;
revoke all on table public.record_reviews from anon, authenticated;
revoke all on table public.regulated_record_attachments from anon, authenticated;
revoke all on table public.record_audit_events from anon, authenticated;

grant select on table public.record_workflows to authenticated;
grant select on table public.record_revisions to authenticated;
grant select on table public.record_signatures to authenticated;
grant select on table public.record_reviews to authenticated;
grant select on table public.regulated_record_attachments to authenticated;
grant select on table public.record_audit_events to authenticated;

grant all on table public.record_workflows to service_role;
grant all on table public.record_revisions to service_role;
grant all on table public.record_signatures to service_role;
grant all on table public.record_reviews to service_role;
grant all on table public.regulated_record_attachments to service_role;
grant all on table public.record_audit_events to service_role;

create policy "authorized users read record workflows"
on public.record_workflows for select
to authenticated
using (
  exists (
    select 1
    from public.facility_memberships membership
    join public.profiles profile on profile.id = membership.user_id
    where membership.organization_id = record_workflows.organization_id
      and membership.facility_id = record_workflows.facility_id
      and membership.user_id = (select auth.uid())
      and membership.active
      and profile.active
      and (
        record_workflows.created_by_user_id = membership.user_id
        or (
          membership.role in ('qa', 'admin', 'auditor')
          and coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
        )
      )
  )
);

create policy "authorized users read record revisions"
on public.record_revisions for select
to authenticated
using (
  exists (
    select 1
    from public.record_workflows workflow
    where workflow.id = record_revisions.workflow_id
  )
);
create policy "authorized users read record signatures"
on public.record_signatures for select
to authenticated
using (
  exists (
    select 1
    from public.record_workflows workflow
    where workflow.id = record_signatures.workflow_id
  )
);
create policy "authorized users read record reviews"
on public.record_reviews for select
to authenticated
using (
  exists (
    select 1
    from public.record_workflows workflow
    where workflow.id = record_reviews.workflow_id
  )
);
create policy "authorized users read regulated attachments"
on public.regulated_record_attachments for select
to authenticated
using (
  exists (
    select 1
    from public.record_workflows workflow
    where workflow.id = regulated_record_attachments.workflow_id
  )
);
create policy "authorized users read record audit events"
on public.record_audit_events for select
to authenticated
using (
  exists (
    select 1
    from public.record_workflows workflow
    where workflow.id = record_audit_events.workflow_id
  )
);

revoke all on function public.protect_regulated_evidence() from public, anon, authenticated;
revoke all on function public.regulated_revision_hash(uuid, integer, uuid, timestamptz, jsonb, text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.assert_fresh_reauthentication(timestamptz) from public, anon, authenticated;
revoke all on function public.regulated_actor_role(uuid, uuid, text[]) from public, anon, authenticated;
revoke all on function public.insert_regulated_revision_attachments(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.save_regulated_draft(uuid, uuid, uuid, uuid, uuid, uuid, uuid, timestamptz, jsonb, integer, uuid) from public, anon, authenticated;
revoke all on function public.submit_regulated_draft(uuid, uuid, integer, uuid, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.submit_regulated_correction(uuid, uuid, integer, timestamptz, jsonb, text, uuid, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.review_regulated_revision(uuid, uuid, uuid, text, text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.verify_regulated_revision_chain(uuid) from public, anon, authenticated;

grant execute on function public.save_regulated_draft(uuid, uuid, uuid, uuid, uuid, uuid, uuid, timestamptz, jsonb, integer, uuid) to service_role;
grant execute on function public.submit_regulated_draft(uuid, uuid, integer, uuid, timestamptz, jsonb) to service_role;
grant execute on function public.submit_regulated_correction(uuid, uuid, integer, timestamptz, jsonb, text, uuid, timestamptz, jsonb) to service_role;
grant execute on function public.review_regulated_revision(uuid, uuid, uuid, text, text, uuid, timestamptz) to service_role;
grant execute on function public.verify_regulated_revision_chain(uuid) to service_role;
