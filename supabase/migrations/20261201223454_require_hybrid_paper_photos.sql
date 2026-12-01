alter table public.form_templates
  add column paper_photo_required boolean;

update public.form_templates
set paper_photo_required = false
where key = 'receiving-documents';

alter table public.form_templates
  alter column paper_photo_required set not null;

update public.form_versions
set status = 'retired',
    retired_at = now()
where id = '10000000-0000-0000-0000-000000000211'
  and status = 'published';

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
  '10000000-0000-0000-0000-000000000221',
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000201',
  2,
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
          { "id": "documents", "label": "", "type": "photos", "big": true, "required": true }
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
