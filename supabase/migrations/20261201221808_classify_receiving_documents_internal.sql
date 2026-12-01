alter table public.form_templates
  add column record_classification text;

update public.form_templates
set record_classification = 'internal_tracking'
where key = 'receiving-documents';

alter table public.form_templates
  alter column record_classification set not null,
  add constraint form_templates_record_classification check (
    record_classification in ('regulated_record', 'internal_tracking')
  );
