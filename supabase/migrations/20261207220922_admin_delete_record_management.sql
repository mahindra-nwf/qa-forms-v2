-- Public testing admin deletion. The Next.js admin API is the only caller
-- granted these functions; it uses the Supabase service-role key server-side.

create or replace function public.protect_immutable_record()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_catalog.current_setting('app.admin_delete', true) = 'on' then
    return old;
  end if;

  raise exception 'recorded forms and attachments are immutable' using errcode = '55000';
end;
$$;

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
    where id = p_attachment_id
      and log_record_id = p_record_id
      and facility_id = p_facility_id
      and organization_id = p_organization_id
    returning record_attachments.storage_path;
end;
$$;

create or replace function public.admin_delete_log_record(
  p_record_id uuid,
  p_facility_id uuid,
  p_organization_id uuid
)
returns table (storage_path text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.record_workflows workflow
    where workflow.official_log_record_id = p_record_id
      and workflow.facility_id = p_facility_id
      and workflow.organization_id = p_organization_id
  ) then
    raise exception 'regulated records cannot be deleted from the public testing admin' using errcode = '55000';
  end if;

  perform pg_catalog.set_config('app.admin_delete', 'on', true);

  return query
    delete from public.record_attachments
    where log_record_id = p_record_id
      and facility_id = p_facility_id
      and organization_id = p_organization_id
    returning record_attachments.storage_path;

  delete from public.log_records
  where id = p_record_id
    and facility_id = p_facility_id
    and organization_id = p_organization_id;

  if not found then
    raise exception 'record not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.admin_delete_record_attachment(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_delete_log_record(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_record_attachment(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.admin_delete_log_record(uuid, uuid, uuid) to service_role;
