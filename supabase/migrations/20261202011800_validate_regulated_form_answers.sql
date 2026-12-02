create function public.form_answer_is_blank(p_value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_value is null
    or p_value = 'null'::jsonb
    or (jsonb_typeof(p_value) = 'string' and btrim(p_value #>> '{}') = '');
$$;

create function public.form_iso_date_is_valid(p_value text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  return to_char(p_value::date, 'YYYY-MM-DD') = p_value;
exception
  when others then
    return false;
end;
$$;

create function public.form_scalar_answer_error(
  p_spec jsonb,
  p_value jsonb,
  p_path text
)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_type text := p_spec ->> 'type';
begin
  if public.form_answer_is_blank(p_value) then
    return null;
  end if;

  if v_type in ('text', 'textarea') then
    if jsonb_typeof(p_value) <> 'string' then
      return p_path || ' must be text';
    end if;
  elsif v_type = 'date' then
    if jsonb_typeof(p_value) <> 'string'
      or (p_value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$'
      or not public.form_iso_date_is_valid(p_value #>> '{}')
    then
      return p_path || ' must be a date in YYYY-MM-DD format';
    end if;
  elsif v_type = 'time' then
    if jsonb_typeof(p_value) <> 'string'
      or (p_value #>> '{}') !~ '^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$'
    then
      return p_path || ' must be a 24-hour time';
    end if;
  elsif v_type = 'number' then
    if jsonb_typeof(p_value) = 'number' then
      return null;
    end if;
    if jsonb_typeof(p_value) <> 'string'
      or (p_value #>> '{}') !~ '^-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$'
    then
      return p_path || ' must be a finite number';
    end if;
  elsif v_type = 'checkbox' then
    if jsonb_typeof(p_value) <> 'boolean' then
      return p_path || ' must be true or false';
    end if;
  elsif v_type in ('select', 'passfail') then
    if jsonb_typeof(p_value) <> 'string'
      or not exists (
        select 1
        from jsonb_array_elements_text(coalesce(p_spec -> 'options', '[]'::jsonb)) option_value
        where option_value = p_value #>> '{}'
      )
    then
      return p_path || ' must use a published option';
    end if;
  elsif v_type in ('photo', 'photos') then
    return p_path || ' must be supplied as verified attachment metadata';
  else
    return p_path || ' uses an unsupported answer type';
  end if;

  return null;
end;
$$;

create function public.assert_form_answers_match_version(
  p_form_version_id uuid,
  p_answers jsonb,
  p_complete boolean
)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_definition jsonb;
  v_field jsonb;
  v_field_id text;
  v_field_type text;
  v_value jsonb;
  v_row jsonb;
  v_row_number integer;
  v_column jsonb;
  v_column_id text;
  v_item jsonb;
  v_item_value jsonb;
  v_key text;
  v_error text;
  v_required_columns boolean;
  v_fixed_row_count integer;
begin
  if jsonb_typeof(p_answers) <> 'object' then
    raise exception 'form answers must be an object' using errcode = '22023';
  end if;

  select version.definition
  into v_definition
  from public.form_versions version
  where version.id = p_form_version_id;

  if v_definition is null then
    raise exception 'form version not found' using errcode = '23503';
  end if;

  select answer_key
  into v_key
  from jsonb_object_keys(p_answers) answer_key
  where not exists (
    select 1
    from jsonb_array_elements(v_definition -> 'sections') section,
         jsonb_array_elements(section -> 'fields') field
    where field ->> 'id' = answer_key
      and field ->> 'type' not in ('note', 'info', 'photos')
  )
  limit 1;

  if v_key is not null then
    raise exception 'unknown or non-answer form field: %', v_key using errcode = '23514';
  end if;

  for v_field in
    select field
    from jsonb_array_elements(v_definition -> 'sections') section,
         jsonb_array_elements(section -> 'fields') field
  loop
    v_field_id := v_field ->> 'id';
    v_field_type := v_field ->> 'type';

    if v_field_type in ('note', 'info', 'photos') then
      continue;
    end if;

    v_value := p_answers -> v_field_id;

    if p_complete
      and coalesce((v_field ->> 'required')::boolean, false)
      and public.form_answer_is_blank(v_value)
    then
      raise exception 'required form field is missing: %', v_field_id using errcode = '23514';
    end if;

    if v_value is null or v_value = 'null'::jsonb then
      if p_complete and v_field_type = 'table' then
        select exists (
          select 1
          from jsonb_array_elements(v_field -> 'columns') column_spec
          where coalesce((column_spec ->> 'required')::boolean, false)
        ) into v_required_columns;

        if v_required_columns then
          raise exception 'required table is missing: %', v_field_id using errcode = '23514';
        end if;
      end if;
      continue;
    end if;

    if v_field_type = 'table' then
      if jsonb_typeof(v_value) <> 'array' then
        raise exception 'table answer must be an array: %', v_field_id using errcode = '23514';
      end if;

      v_fixed_row_count := case
        when v_field ? 'fixedRows' then jsonb_array_length(v_field -> 'fixedRows')
        else null
      end;
      if p_complete
        and v_fixed_row_count is not null
        and jsonb_array_length(v_value) <> v_fixed_row_count
      then
        raise exception 'table % must contain exactly % fixed rows', v_field_id, v_fixed_row_count using errcode = '23514';
      end if;

      v_row_number := 0;
      for v_row in select value from jsonb_array_elements(v_value)
      loop
        v_row_number := v_row_number + 1;
        if jsonb_typeof(v_row) <> 'object' then
          raise exception 'table row must be an object: %[%]', v_field_id, v_row_number using errcode = '23514';
        end if;

        select row_key
        into v_key
        from jsonb_object_keys(v_row) row_key
        where row_key <> 'rowType'
          and not exists (
            select 1
            from jsonb_array_elements(v_field -> 'columns') column_spec
            where column_spec ->> 'id' = row_key
          )
        limit 1;
        if v_key is not null then
          raise exception 'unknown table column: %.%', v_field_id, v_key using errcode = '23514';
        end if;

        if v_field ? 'rowTypes' then
          if p_complete and public.form_answer_is_blank(v_row -> 'rowType') then
            raise exception 'table row type is required: %[%]', v_field_id, v_row_number using errcode = '23514';
          end if;
          if v_row ? 'rowType' and not exists (
            select 1
            from jsonb_array_elements(v_field -> 'rowTypes') row_type
            where row_type ->> 'id' = v_row ->> 'rowType'
          ) then
            raise exception 'unknown table row type: %[%]', v_field_id, v_row_number using errcode = '23514';
          end if;
        elsif v_row ? 'rowType' then
          raise exception 'table does not define row types: %', v_field_id using errcode = '23514';
        end if;

        for v_column in select value from jsonb_array_elements(v_field -> 'columns')
        loop
          v_column_id := v_column ->> 'id';
          if p_complete
            and coalesce((v_column ->> 'required')::boolean, false)
            and public.form_answer_is_blank(v_row -> v_column_id)
          then
            raise exception 'required table value is missing: %[%].%', v_field_id, v_row_number, v_column_id using errcode = '23514';
          end if;

          if v_row ? v_column_id then
            v_error := public.form_scalar_answer_error(
              v_column,
              v_row -> v_column_id,
              format('%s[%s].%s', v_field_id, v_row_number, v_column_id)
            );
            if v_error is not null then
              raise exception '%', v_error using errcode = '23514';
            end if;
          end if;
        end loop;
      end loop;
    elsif v_field_type = 'matrix' then
      if jsonb_typeof(v_value) <> 'object' then
        raise exception 'matrix answer must be an object: %', v_field_id using errcode = '23514';
      end if;

      select matrix_key
      into v_key
      from jsonb_object_keys(v_value) matrix_key
      where matrix_key <> 'initials'
        and not exists (
          select 1
          from jsonb_array_elements(v_field -> 'items') item_spec
          where item_spec ->> 'id' = matrix_key
        )
      limit 1;
      if v_key is not null then
        raise exception 'unknown matrix item: %.%', v_field_id, v_key using errcode = '23514';
      end if;

      for v_item in select value from jsonb_array_elements(v_field -> 'items')
      loop
        v_item_value := v_value -> (v_item ->> 'id');
        if v_item_value is null then
          continue;
        end if;
        if jsonb_typeof(v_item_value) <> 'object' then
          raise exception 'matrix item must be an object: %.%', v_field_id, v_item ->> 'id' using errcode = '23514';
        end if;

        select matrix_key
        into v_key
        from jsonb_object_keys(v_item_value) matrix_key
        where matrix_key <> 'reading'
          and not exists (
            select 1
            from jsonb_array_elements(v_field -> 'columns') column_spec
            where column_spec ->> 'id' = matrix_key
          )
        limit 1;
        if v_key is not null then
          raise exception 'unknown matrix column: %.%.%', v_field_id, v_item ->> 'id', v_key using errcode = '23514';
        end if;

        if v_item_value ? 'reading' then
          v_error := public.form_scalar_answer_error(
            '{"type":"number"}'::jsonb,
            v_item_value -> 'reading',
            format('%s.%s.reading', v_field_id, v_item ->> 'id')
          );
          if v_error is not null then
            raise exception '%', v_error using errcode = '23514';
          end if;
        end if;

        select matrix_key
        into v_key
        from jsonb_each(v_item_value) cell(matrix_key, cell_value)
        where matrix_key <> 'reading'
          and (
            jsonb_typeof(cell_value) <> 'string'
            or cell_value #>> '{}' not in ('checked', 'attention')
          )
        limit 1;
        if v_key is not null then
          raise exception 'invalid matrix mark: %.%.%', v_field_id, v_item ->> 'id', v_key using errcode = '23514';
        end if;
      end loop;

      if v_value ? 'initials' then
        if jsonb_typeof(v_value -> 'initials') <> 'object' then
          raise exception 'matrix initials must be an object: %', v_field_id using errcode = '23514';
        end if;
        select initials_key
        into v_key
        from jsonb_each(v_value -> 'initials') initial(initials_key, initials_value)
        where not exists (
            select 1
            from jsonb_array_elements(v_field -> 'columns') column_spec
            where column_spec ->> 'id' = initials_key
          )
          or jsonb_typeof(initials_value) <> 'string'
        limit 1;
        if v_key is not null then
          raise exception 'invalid matrix initials: %.%', v_field_id, v_key using errcode = '23514';
        end if;
      end if;
    else
      v_error := public.form_scalar_answer_error(v_field, v_value, v_field_id);
      if v_error is not null then
        raise exception '%', v_error using errcode = '23514';
      end if;
    end if;
  end loop;
end;
$$;

create function public.validate_workflow_draft_answers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_form_answers_match_version(new.form_version_id, new.draft_answers, false);
  return new;
end;
$$;

create function public.validate_submitted_revision_answers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_form_answers_match_version(new.form_version_id, new.answers, true);
  return new;
end;
$$;

create function public.validate_regulated_attachment_field()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_definition jsonb;
  v_photo_spec jsonb;
  v_allowed_types jsonb;
begin
  if new.purpose = 'paper_log' then
    if new.field_id <> 'paperLog' then
      raise exception 'paper-log attachments must use field_id paperLog' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.purpose <> 'form_field' then
    return new;
  end if;

  select version.definition
  into v_definition
  from public.record_workflows workflow
  join public.form_versions version on version.id = workflow.form_version_id
  where workflow.id = new.workflow_id;

  select field
  into v_photo_spec
  from jsonb_array_elements(v_definition -> 'sections') section,
       jsonb_array_elements(section -> 'fields') field
  where field ->> 'id' = new.field_id
    and field ->> 'type' = 'photos'
  limit 1;

  if v_photo_spec is not null then
    if v_photo_spec ? 'maxBytes'
      and new.byte_size > (v_photo_spec ->> 'maxBytes')::bigint
    then
      raise exception 'attachment exceeds the published size limit for field %', new.field_id using errcode = '23514';
    end if;

    v_allowed_types := v_photo_spec -> 'allowedMimeTypes';
    if v_allowed_types is not null
      and not exists (
        select 1
        from jsonb_array_elements_text(v_allowed_types) allowed_type
        where allowed_type = new.content_type
      )
    then
      raise exception 'attachment type is not allowed for field %', new.field_id using errcode = '23514';
    end if;
    return new;
  end if;

  if exists (
    select 1
    from jsonb_array_elements(v_definition -> 'sections') section,
         jsonb_array_elements(section -> 'fields') field,
         jsonb_array_elements(field -> 'columns') column_spec
    where field ->> 'id' = new.field_id
      and field ->> 'type' = 'table'
      and column_spec ->> 'type' in ('photo', 'photos')
  ) then
    return new;
  end if;

  raise exception 'attachment field is not published for form version: %', new.field_id using errcode = '23514';
end;
$$;

create trigger validate_workflow_draft_answers_trigger
before insert or update of draft_answers, form_version_id
on public.record_workflows
for each row execute function public.validate_workflow_draft_answers();

create trigger validate_submitted_revision_answers_trigger
before insert or update of answers, form_version_id
on public.record_revisions
for each row execute function public.validate_submitted_revision_answers();

create trigger validate_regulated_attachment_field_trigger
before insert
on public.regulated_record_attachments
for each row execute function public.validate_regulated_attachment_field();

revoke all on function public.form_answer_is_blank(jsonb) from public, anon, authenticated;
revoke all on function public.form_iso_date_is_valid(text) from public, anon, authenticated;
revoke all on function public.form_scalar_answer_error(jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.assert_form_answers_match_version(uuid, jsonb, boolean) from public, anon, authenticated;
revoke all on function public.validate_workflow_draft_answers() from public, anon, authenticated;
revoke all on function public.validate_submitted_revision_answers() from public, anon, authenticated;
revoke all on function public.validate_regulated_attachment_field() from public, anon, authenticated;

grant execute on function public.assert_form_answers_match_version(uuid, jsonb, boolean) to service_role;
