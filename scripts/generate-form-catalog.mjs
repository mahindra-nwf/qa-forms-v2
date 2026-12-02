import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const regionsRoot = join(repositoryRoot, "regions");

const regionMetadata = [
  { code: "RM1", name: "Ready Meal 1", displayOrder: 10 },
  { code: "RM2", name: "Ready Meal 2", displayOrder: 20 },
  { code: "SUSHI", name: "Sushi line", displayOrder: 30 },
  {
    code: "RECEIVING-SHIPPING",
    name: "Receiving and Shipping",
    displayOrder: 40,
  },
  { code: "FLOATER", name: "Floater", displayOrder: 50 },
];

const catalog = regionMetadata.flatMap((region) => {
  const logsDirectory = join(regionsRoot, region.code, "logs");

  return readdirSync(logsDirectory)
    .filter((fileName) => fileName.endsWith(".json"))
    .sort()
    .map((fileName, index) => {
      const definition = JSON.parse(
        readFileSync(join(logsDirectory, fileName), "utf8"),
      );
      const fileKey = fileName.replace(/\.json$/, "");

      return {
        region_code: region.code,
        template_key:
          fileKey === "receiving-documents"
            ? "receiving-documents"
            : `${region.code.toLowerCase()}-${fileKey}`,
        name: definition.name,
        code: definition.code,
        category: definition.category ?? definition.group ?? "Uncategorized",
        scope: definition.scope,
        display_order: definition.order ?? 100 + index,
        definition,
      };
    });
});

const newCatalog = catalog.filter(
  (entry) => entry.template_key !== "receiving-documents",
);

if (catalog.length !== 53 || newCatalog.length !== 52) {
  throw new Error(
    `Expected 53 total definitions and 52 new definitions; found ${catalog.length} and ${newCatalog.length}`,
  );
}

const catalogJson = JSON.stringify(newCatalog);
const regionsSql = regionMetadata
  .filter((region) => region.code !== "RECEIVING-SHIPPING")
  .map(
    (region) =>
      `    ('${region.code}', '${region.name.replaceAll("'", "''")}', ${region.displayOrder})`,
  )
  .join(",\n");

const sql = `alter table public.form_templates
  drop constraint form_templates_scope,
  add constraint form_templates_scope check (scope in ('line', 'facility', 'product'));

insert into public.regions (
  organization_id,
  facility_id,
  code,
  name,
  display_order
)
select
  '10000000-0000-0000-0000-000000000001'::uuid,
  '10000000-0000-0000-0000-000000000010'::uuid,
  region.code,
  region.name,
  region.display_order
from (
  values
${regionsSql}
) as region(code, name, display_order)
on conflict (facility_id, code) do nothing;

create temporary table qa_form_catalog (
  region_code text not null,
  template_key text not null,
  name text not null,
  code text not null,
  category text not null,
  scope text not null,
  display_order numeric not null,
  definition jsonb not null
) on commit drop;

insert into qa_form_catalog
select *
from jsonb_to_recordset(
  $catalog$${catalogJson}$catalog$::jsonb
) as item(
  region_code text,
  template_key text,
  name text,
  code text,
  category text,
  scope text,
  display_order numeric,
  definition jsonb
);

insert into public.form_templates (
  organization_id,
  key,
  name,
  code,
  category,
  scope,
  record_classification,
  approval_required,
  submission_identity,
  paper_photo_required
)
select
  '10000000-0000-0000-0000-000000000001'::uuid,
  catalog.template_key,
  catalog.name,
  catalog.code,
  catalog.category,
  catalog.scope,
  'regulated_record',
  true,
  'authenticated_user',
  true
from qa_form_catalog catalog
on conflict (organization_id, key) do nothing;

insert into public.form_versions (
  organization_id,
  form_template_id,
  version,
  status,
  definition,
  published_at
)
select
  template.organization_id,
  template.id,
  1,
  'published',
  catalog.definition,
  now()
from qa_form_catalog catalog
join public.form_templates template
  on template.organization_id = '10000000-0000-0000-0000-000000000001'::uuid
  and template.key = catalog.template_key
where not exists (
  select 1
  from public.form_versions version
  where version.form_template_id = template.id
    and version.version = 1
);

insert into public.region_form_assignments (
  organization_id,
  facility_id,
  region_id,
  form_template_id,
  display_order
)
select
  region.organization_id,
  region.facility_id,
  region.id,
  template.id,
  catalog.display_order
from qa_form_catalog catalog
join public.regions region
  on region.organization_id = '10000000-0000-0000-0000-000000000001'::uuid
  and region.facility_id = '10000000-0000-0000-0000-000000000010'::uuid
  and region.code = catalog.region_code
join public.form_templates template
  on template.organization_id = region.organization_id
  and template.key = catalog.template_key
on conflict (region_id, form_template_id) do nothing;
`;

process.stdout.write(sql);

if (process.argv.includes("--describe")) {
  process.stderr.write(
    `Generated ${newCatalog.length} templates from ${relative(repositoryRoot, regionsRoot)}.\n`,
  );
}
