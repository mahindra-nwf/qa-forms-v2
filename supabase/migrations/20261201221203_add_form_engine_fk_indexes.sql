create index form_versions_template_organization_idx
  on public.form_versions (form_template_id, organization_id);

create index region_form_assignments_template_organization_idx
  on public.region_form_assignments (form_template_id, organization_id);

create index region_form_assignments_region_facility_organization_idx
  on public.region_form_assignments (region_id, facility_id, organization_id);
