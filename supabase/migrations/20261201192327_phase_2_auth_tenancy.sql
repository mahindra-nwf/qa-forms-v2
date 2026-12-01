create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint organizations_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  constraint organizations_name_not_blank check (btrim(name) <> '')
);

create table public.facilities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  code text not null,
  name text not null,
  timezone text not null default 'America/Los_Angeles',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, code),
  unique (id, organization_id),
  constraint facilities_code_format check (code ~ '^[A-Z0-9][A-Z0-9-]{1,31}$'),
  constraint facilities_name_not_blank check (btrim(name) <> '')
);

create table public.regions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  facility_id uuid not null,
  code text not null,
  name text not null,
  display_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  foreign key (facility_id, organization_id)
    references public.facilities(id, organization_id) on delete restrict,
  unique (facility_id, code),
  unique (id, facility_id, organization_id),
  constraint regions_code_format check (code ~ '^[A-Z0-9][A-Z0-9-]{1,63}$'),
  constraint regions_name_not_blank check (btrim(name) <> ''),
  constraint regions_retirement_consistent check (
    (active and retired_at is null) or (not active and retired_at is not null)
  )
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text,
  display_name text not null,
  auth_mode text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint profiles_display_name_not_blank check (btrim(display_name) <> ''),
  constraint profiles_auth_mode check (auth_mode in ('operator_pin', 'email_password')),
  constraint profiles_username_format check (
    username is null or (
      username = lower(username)
      and username ~ '^[a-z0-9][a-z0-9._-]{2,31}$'
    )
  ),
  constraint profiles_operator_username check (
    (auth_mode = 'operator_pin' and username is not null)
    or (auth_mode = 'email_password' and username is null)
  )
);

create unique index profiles_username_unique_idx
  on public.profiles (username)
  where username is not null;

create table public.facility_memberships (
  organization_id uuid not null,
  facility_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete restrict,
  role text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (facility_id, user_id),
  unique (organization_id, facility_id, user_id),
  foreign key (facility_id, organization_id)
    references public.facilities(id, organization_id) on delete restrict,
  constraint facility_memberships_role check (role in ('operator', 'qa', 'admin', 'auditor'))
);

create table public.region_assignments (
  organization_id uuid not null,
  facility_id uuid not null,
  region_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (region_id, user_id),
  foreign key (region_id, facility_id, organization_id)
    references public.regions(id, facility_id, organization_id) on delete restrict,
  foreign key (organization_id, facility_id, user_id)
    references public.facility_memberships(organization_id, facility_id, user_id) on delete cascade
);

-- Server-only state for durable operator PIN lockout.
create table public.operator_login_states (
  username text primary key,
  failed_attempts smallint not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now(),
  constraint operator_login_states_username_format check (
    username = lower(username) and username ~ '^[a-z0-9][a-z0-9._-]{2,31}$'
  ),
  constraint operator_login_states_attempts_nonnegative check (failed_attempts >= 0)
);

create index facilities_organization_id_idx on public.facilities (organization_id);
create index regions_facility_organization_idx
  on public.regions (facility_id, organization_id);
create index regions_organization_facility_active_idx
  on public.regions (organization_id, facility_id, active);
create index facility_memberships_facility_organization_idx
  on public.facility_memberships (facility_id, organization_id);
create index facility_memberships_user_active_idx
  on public.facility_memberships (user_id, active);
create index facility_memberships_organization_id_idx
  on public.facility_memberships (organization_id);
create index region_assignments_user_id_idx on public.region_assignments (user_id);
create index region_assignments_facility_user_idx
  on public.region_assignments (facility_id, user_id);
create index region_assignments_region_facility_organization_idx
  on public.region_assignments (region_id, facility_id, organization_id);
create index region_assignments_organization_facility_user_idx
  on public.region_assignments (organization_id, facility_id, user_id);

alter table public.organizations enable row level security;
alter table public.facilities enable row level security;
alter table public.regions enable row level security;
alter table public.profiles enable row level security;
alter table public.facility_memberships enable row level security;
alter table public.region_assignments enable row level security;
alter table public.operator_login_states enable row level security;

alter table public.organizations force row level security;
alter table public.facilities force row level security;
alter table public.regions force row level security;
alter table public.profiles force row level security;
alter table public.facility_memberships force row level security;
alter table public.region_assignments force row level security;
alter table public.operator_login_states force row level security;

revoke all on table public.organizations from anon, authenticated;
revoke all on table public.facilities from anon, authenticated;
revoke all on table public.regions from anon, authenticated;
revoke all on table public.profiles from anon, authenticated;
revoke all on table public.facility_memberships from anon, authenticated;
revoke all on table public.region_assignments from anon, authenticated;
revoke all on table public.operator_login_states from anon, authenticated;

grant select on table public.organizations to authenticated;
grant select on table public.facilities to authenticated;
grant select on table public.regions to authenticated;
grant select on table public.profiles to authenticated;
grant select on table public.facility_memberships to authenticated;
grant select on table public.region_assignments to authenticated;

grant all on table public.organizations to service_role;
grant all on table public.facilities to service_role;
grant all on table public.regions to service_role;
grant all on table public.profiles to service_role;
grant all on table public.facility_memberships to service_role;
grant all on table public.region_assignments to service_role;
grant all on table public.operator_login_states to service_role;

create policy "users read their profile"
on public.profiles for select
to authenticated
using ((select auth.uid()) = id);

create policy "users read their memberships"
on public.facility_memberships for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "users read their region assignments"
on public.region_assignments for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "clients cannot access login lockout state"
on public.operator_login_states for all
to anon, authenticated
using (false)
with check (false);

create policy "members read their organizations"
on public.organizations for select
to authenticated
using (
  exists (
    select 1
    from public.facility_memberships membership
    join public.profiles profile on profile.id = membership.user_id
    where membership.organization_id = organizations.id
      and membership.user_id = (select auth.uid())
      and membership.active
      and profile.active
  )
);

create policy "members read their facilities"
on public.facilities for select
to authenticated
using (
  exists (
    select 1
    from public.facility_memberships membership
    join public.profiles profile on profile.id = membership.user_id
    where membership.facility_id = facilities.id
      and membership.organization_id = facilities.organization_id
      and membership.user_id = (select auth.uid())
      and membership.active
      and profile.active
  )
);

create policy "authorized users read facility regions"
on public.regions for select
to authenticated
using (
  exists (
    select 1
    from public.facility_memberships membership
    join public.profiles profile on profile.id = membership.user_id
    where membership.facility_id = regions.facility_id
      and membership.organization_id = regions.organization_id
      and membership.user_id = (select auth.uid())
      and membership.active
      and profile.active
      and (
        (
          membership.role = 'operator'
          and exists (
            select 1
            from public.region_assignments assignment
            where assignment.region_id = regions.id
              and assignment.user_id = membership.user_id
          )
        )
        or (
          membership.role in ('qa', 'admin', 'auditor')
          and coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
        )
      )
  )
);

create or replace function public.provision_user_membership(
  p_user_id uuid,
  p_display_name text,
  p_username text,
  p_auth_mode text,
  p_facility_id uuid,
  p_role text,
  p_region_ids uuid[] default array[]::uuid[]
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_organization_id uuid;
  v_region_count integer;
begin
  select facility.organization_id
  into v_organization_id
  from public.facilities facility
  where facility.id = p_facility_id and facility.active;

  if v_organization_id is null then
    raise exception 'active facility not found' using errcode = '23503';
  end if;

  if p_role not in ('operator', 'qa', 'admin', 'auditor') then
    raise exception 'invalid role' using errcode = '23514';
  end if;

  if p_role = 'operator' and p_auth_mode <> 'operator_pin' then
    raise exception 'operators require operator_pin auth' using errcode = '23514';
  end if;

  if p_role <> 'operator' and p_auth_mode <> 'email_password' then
    raise exception 'non-operators require email_password auth' using errcode = '23514';
  end if;

  select count(*)
  into v_region_count
  from public.regions region
  where region.id = any(p_region_ids)
    and region.facility_id = p_facility_id
    and region.organization_id = v_organization_id
    and region.active;

  if v_region_count <> cardinality(p_region_ids) then
    raise exception 'one or more regions are invalid' using errcode = '23503';
  end if;

  insert into public.profiles (id, username, display_name, auth_mode)
  values (p_user_id, p_username, p_display_name, p_auth_mode);

  insert into public.facility_memberships (
    organization_id,
    facility_id,
    user_id,
    role
  ) values (
    v_organization_id,
    p_facility_id,
    p_user_id,
    p_role
  );

  if p_role = 'operator' then
    insert into public.region_assignments (
      organization_id,
      facility_id,
      region_id,
      user_id
    )
    select
      v_organization_id,
      p_facility_id,
      region.id,
      p_user_id
    from public.regions region
    where region.id = any(p_region_ids);
  end if;
end;
$$;

create or replace function public.record_operator_login_failure(p_username text)
returns timestamptz
language plpgsql
set search_path = ''
as $$
declare
  v_attempts smallint;
  v_locked_until timestamptz;
begin
  insert into public.operator_login_states (username)
  values (lower(btrim(p_username)))
  on conflict (username) do nothing;

  select failed_attempts, locked_until
  into v_attempts, v_locked_until
  from public.operator_login_states
  where username = lower(btrim(p_username))
  for update;

  if v_locked_until is not null and v_locked_until <= now() then
    v_attempts := 0;
    v_locked_until := null;
  end if;

  v_attempts := v_attempts + 1;
  if v_attempts >= 5 then
    v_attempts := 0;
    v_locked_until := now() + interval '15 minutes';
  end if;

  update public.operator_login_states
  set failed_attempts = v_attempts,
      locked_until = v_locked_until,
      updated_at = now()
  where username = lower(btrim(p_username));

  return v_locked_until;
end;
$$;

create or replace function public.clear_operator_login_failures(p_username text)
returns void
language sql
set search_path = ''
as $$
  delete from public.operator_login_states
  where username = lower(btrim(p_username));
$$;

revoke all on function public.provision_user_membership(uuid, text, text, text, uuid, text, uuid[]) from public, anon, authenticated;
revoke all on function public.record_operator_login_failure(text) from public, anon, authenticated;
revoke all on function public.clear_operator_login_failures(text) from public, anon, authenticated;

grant execute on function public.provision_user_membership(uuid, text, text, text, uuid, text, uuid[]) to service_role;
grant execute on function public.record_operator_login_failure(text) to service_role;
grant execute on function public.clear_operator_login_failures(text) to service_role;
