alter table public.form_templates
  add column approval_required boolean;

update public.form_templates
set approval_required = false
where key = 'receiving-documents';

alter table public.form_templates
  alter column approval_required set not null;
