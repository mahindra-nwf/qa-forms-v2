alter table public.form_templates
  add column submission_identity text;

update public.form_templates
set submission_identity = 'provided_name'
where key = 'receiving-documents';

alter table public.form_templates
  alter column submission_identity set not null,
  add constraint form_templates_submission_identity check (
    submission_identity in ('authenticated_user', 'provided_name')
  );
