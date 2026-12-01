create table public.form_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  key text not null,
  name text not null,
  code text not null,
  category text not null,
  scope text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  unique (organization_id, key),
  unique (id, organization_id),
  constraint form_templates_key_format check (key ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  constraint form_templates_text_not_blank check (
    btrim(name) <> '' and btrim(code) <> '' and btrim(category) <> ''
  ),
  constraint form_templates_scope check (scope in ('line', 'facility')),
  constraint form_templates_retirement_consistent check (
    (active and retired_at is null) or (not active and retired_at is not null)
  )
);

create table public.form_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  form_template_id uuid not null,
  version integer not null,
  status text not null,
  definition jsonb not null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  retired_at timestamptz,
  foreign key (form_template_id, organization_id)
    references public.form_templates(id, organization_id) on delete restrict,
  unique (form_template_id, version),
  unique (id, form_template_id, organization_id),
  constraint form_versions_positive_version check (version > 0),
  constraint form_versions_status check (status in ('draft', 'published', 'retired')),
  constraint form_versions_definition_object check (jsonb_typeof(definition) = 'object'),
  constraint form_versions_status_timestamps check (
    (status = 'draft' and published_at is null and retired_at is null)
    or (status = 'published' and published_at is not null and retired_at is null)
    or (status = 'retired' and published_at is not null and retired_at is not null)
  )
);

create unique index form_versions_one_published_idx
  on public.form_versions (form_template_id)
  where status = 'published';

create table public.region_form_assignments (
  organization_id uuid not null,
  facility_id uuid not null,
  region_id uuid not null,
  form_template_id uuid not null,
  display_order numeric(8, 2) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  primary key (region_id, form_template_id),
  foreign key (region_id, facility_id, organization_id)
    references public.regions(id, facility_id, organization_id) on delete restrict,
  foreign key (form_template_id, organization_id)
    references public.form_templates(id, organization_id) on delete restrict,
  constraint region_form_assignments_retirement_consistent check (
    (active and retired_at is null) or (not active and retired_at is not null)
  )
);

create index form_templates_organization_active_idx
  on public.form_templates (organization_id, active);
create index form_versions_template_status_idx
  on public.form_versions (form_template_id, status);
create index region_form_assignments_template_idx
  on public.region_form_assignments (form_template_id);
create index region_form_assignments_region_active_idx
  on public.region_form_assignments (region_id, active);

create function public.protect_form_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'published form versions cannot be deleted' using errcode = '55000';
    end if;
    return old;
  end if;

  if old.status = 'retired' then
    raise exception 'retired form versions cannot be changed' using errcode = '55000';
  end if;

  if old.status = 'published' then
    if new.status <> 'retired'
      or new.id is distinct from old.id
      or new.organization_id is distinct from old.organization_id
      or new.form_template_id is distinct from old.form_template_id
      or new.version is distinct from old.version
      or new.definition is distinct from old.definition
      or new.created_at is distinct from old.created_at
      or new.published_at is distinct from old.published_at
      or new.retired_at is null
    then
      raise exception 'published form versions are immutable except for retirement' using errcode = '55000';
    end if;
  end if;

  return new;
end;
$$;

create trigger protect_form_version_before_change
before update or delete on public.form_versions
for each row execute function public.protect_form_version();

alter table public.form_templates enable row level security;
alter table public.form_versions enable row level security;
alter table public.region_form_assignments enable row level security;

alter table public.form_templates force row level security;
alter table public.form_versions force row level security;
alter table public.region_form_assignments force row level security;

revoke all on table public.form_templates from anon, authenticated;
revoke all on table public.form_versions from anon, authenticated;
revoke all on table public.region_form_assignments from anon, authenticated;

grant select on table public.form_templates to authenticated;
grant select on table public.form_versions to authenticated;
grant select on table public.region_form_assignments to authenticated;

grant all on table public.form_templates to service_role;
grant all on table public.form_versions to service_role;
grant all on table public.region_form_assignments to service_role;

revoke all on function public.protect_form_version() from public, anon, authenticated;

create policy "authorized users read assigned form templates"
on public.form_templates for select
to authenticated
using (
  exists (
    select 1
    from public.region_form_assignments form_assignment
    join public.facility_memberships membership
      on membership.organization_id = form_assignment.organization_id
      and membership.facility_id = form_assignment.facility_id
      and membership.user_id = (select auth.uid())
    join public.profiles profile on profile.id = membership.user_id
    where form_assignment.form_template_id = form_templates.id
      and form_assignment.organization_id = form_templates.organization_id
      and form_assignment.active
      and membership.active
      and profile.active
      and (
        (
          membership.role = 'operator'
          and exists (
            select 1
            from public.region_assignments region_assignment
            where region_assignment.region_id = form_assignment.region_id
              and region_assignment.user_id = membership.user_id
          )
        )
        or (
          membership.role in ('qa', 'admin', 'auditor')
          and coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
        )
      )
  )
);

create policy "authorized users read published form versions"
on public.form_versions for select
to authenticated
using (
  status in ('published', 'retired')
  and exists (
    select 1
    from public.region_form_assignments form_assignment
    join public.facility_memberships membership
      on membership.organization_id = form_assignment.organization_id
      and membership.facility_id = form_assignment.facility_id
      and membership.user_id = (select auth.uid())
    join public.profiles profile on profile.id = membership.user_id
    where form_assignment.form_template_id = form_versions.form_template_id
      and form_assignment.organization_id = form_versions.organization_id
      and form_assignment.active
      and membership.active
      and profile.active
      and (
        (
          membership.role = 'operator'
          and exists (
            select 1
            from public.region_assignments region_assignment
            where region_assignment.region_id = form_assignment.region_id
              and region_assignment.user_id = membership.user_id
          )
        )
        or (
          membership.role in ('qa', 'admin', 'auditor')
          and coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
        )
      )
  )
);

create policy "authorized users read region form assignments"
on public.region_form_assignments for select
to authenticated
using (
  exists (
    select 1
    from public.facility_memberships membership
    join public.profiles profile on profile.id = membership.user_id
    where membership.organization_id = region_form_assignments.organization_id
      and membership.facility_id = region_form_assignments.facility_id
      and membership.user_id = (select auth.uid())
      and membership.active
      and profile.active
      and (
        (
          membership.role = 'operator'
          and exists (
            select 1
            from public.region_assignments region_assignment
            where region_assignment.region_id = region_form_assignments.region_id
              and region_assignment.user_id = membership.user_id
          )
        )
        or (
          membership.role in ('qa', 'admin', 'auditor')
          and coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
        )
      )
  )
);

insert into public.organizations (id, slug, name)
values ('10000000-0000-0000-0000-000000000001', 'northwest-frozen', 'Northwest Frozen')
on conflict do nothing;

insert into public.facilities (id, organization_id, code, name, timezone)
values (
  '10000000-0000-0000-0000-000000000010',
  '10000000-0000-0000-0000-000000000001',
  'NWF',
  'Northwest Frozen Plant',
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
values (
  '10000000-0000-0000-0000-000000000104',
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000010',
  'RECEIVING-SHIPPING',
  'Receiving and Shipping',
  40
)
on conflict do nothing;

insert into public.form_templates (
  id,
  organization_id,
  key,
  name,
  code,
  category,
  scope
)
values (
  '10000000-0000-0000-0000-000000000201',
  '10000000-0000-0000-0000-000000000001',
  'receiving-documents',
  'Receiving Documents',
  'Photos',
  'Receiving',
  'line'
);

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
  '10000000-0000-0000-0000-000000000211',
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000201',
  1,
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
          { "id": "documents", "label": "", "type": "photos", "big": true }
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

insert into public.region_form_assignments (
  organization_id,
  facility_id,
  region_id,
  form_template_id,
  display_order
)
values (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000010',
  '10000000-0000-0000-0000-000000000104',
  '10000000-0000-0000-0000-000000000201',
  1.5
);
