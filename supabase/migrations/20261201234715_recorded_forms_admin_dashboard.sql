create table public.log_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  facility_id uuid not null,
  region_id uuid not null,
  form_template_id uuid not null,
  form_version_id uuid not null,
  status text not null,
  answers jsonb not null,
  submitted_by_user_id uuid references public.profiles(id) on delete restrict,
  submitted_by_name text,
  event_at timestamptz not null,
  received_at timestamptz not null default now(),
  idempotency_key uuid not null,
  source text not null default 'digital',
  created_at timestamptz not null default now(),
  foreign key (region_id, facility_id, organization_id)
    references public.regions(id, facility_id, organization_id) on delete restrict,
  foreign key (form_template_id, organization_id)
    references public.form_templates(id, organization_id) on delete restrict,
  foreign key (form_version_id, form_template_id, organization_id)
    references public.form_versions(id, form_template_id, organization_id) on delete restrict,
  unique (organization_id, idempotency_key),
  unique (id, facility_id, organization_id),
  constraint log_records_status check (status in ('submitted', 'completed')),
  constraint log_records_answers_object check (jsonb_typeof(answers) = 'object'),
  constraint log_records_attribution check (
    submitted_by_user_id is not null
    or (submitted_by_name is not null and btrim(submitted_by_name) <> '')
  ),
  constraint log_records_source check (source in ('digital', 'paper_transcribed'))
);

create table public.record_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  facility_id uuid not null,
  log_record_id uuid not null,
  storage_path text not null,
  file_name text not null,
  content_type text not null,
  byte_size bigint not null,
  sha256 text not null,
  created_at timestamptz not null default now(),
  foreign key (log_record_id, facility_id, organization_id)
    references public.log_records(id, facility_id, organization_id) on delete restrict,
  unique (organization_id, storage_path),
  constraint record_attachments_text_not_blank check (
    btrim(storage_path) <> '' and btrim(file_name) <> '' and btrim(content_type) <> ''
  ),
  constraint record_attachments_byte_size_positive check (byte_size > 0),
  constraint record_attachments_sha256_format check (sha256 ~ '^[0-9a-f]{64}$')
);

create index log_records_facility_received_idx
  on public.log_records (facility_id, received_at desc);
create index log_records_region_template_received_idx
  on public.log_records (region_id, form_template_id, received_at desc);
create index log_records_form_version_idx on public.log_records (form_version_id);
create index log_records_submitted_by_user_idx
  on public.log_records (submitted_by_user_id)
  where submitted_by_user_id is not null;
create index record_attachments_record_idx on public.record_attachments (log_record_id);
create index record_attachments_facility_organization_idx
  on public.record_attachments (facility_id, organization_id);

create function public.protect_immutable_record()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'recorded forms and attachments are immutable' using errcode = '55000';
end;
$$;

create trigger protect_log_record_before_change
before update or delete on public.log_records
for each row execute function public.protect_immutable_record();

create trigger protect_record_attachment_before_change
before update or delete on public.record_attachments
for each row execute function public.protect_immutable_record();

alter table public.log_records enable row level security;
alter table public.record_attachments enable row level security;
alter table public.log_records force row level security;
alter table public.record_attachments force row level security;

revoke all on table public.log_records from anon, authenticated;
revoke all on table public.record_attachments from anon, authenticated;
grant select on table public.log_records to authenticated;
grant select on table public.record_attachments to authenticated;
grant all on table public.log_records to service_role;
grant all on table public.record_attachments to service_role;

revoke all on function public.protect_immutable_record() from public, anon, authenticated;

create policy "authorized reviewers read facility records"
on public.log_records for select
to authenticated
using (
  exists (
    select 1
    from public.facility_memberships membership
    join public.profiles profile on profile.id = membership.user_id
    where membership.organization_id = log_records.organization_id
      and membership.facility_id = log_records.facility_id
      and membership.user_id = (select auth.uid())
      and membership.active
      and profile.active
      and membership.role in ('qa', 'admin', 'auditor')
      and coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
  )
);

create policy "authorized reviewers read facility attachments"
on public.record_attachments for select
to authenticated
using (
  exists (
    select 1
    from public.facility_memberships membership
    join public.profiles profile on profile.id = membership.user_id
    where membership.organization_id = record_attachments.organization_id
      and membership.facility_id = record_attachments.facility_id
      and membership.user_id = (select auth.uid())
      and membership.active
      and profile.active
      and membership.role in ('qa', 'admin', 'auditor')
      and coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
  )
);
