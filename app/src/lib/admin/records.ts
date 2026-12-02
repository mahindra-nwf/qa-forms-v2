import { z } from "zod";

const databaseId = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);

const regionSchema = z.object({
  id: databaseId,
  code: z.string(),
  name: z.string(),
  display_order: z.number(),
});

const assignmentSchema = z.object({
  region_id: databaseId,
  form_template_id: databaseId,
  display_order: z.number(),
  active: z.boolean(),
});

const templateSchema = z.object({
  id: databaseId,
  key: z.string(),
  name: z.string(),
  code: z.string(),
  category: z.string(),
  active: z.boolean(),
});

const versionSchema = z.object({
  id: databaseId,
  form_template_id: databaseId,
  version: z.number().int().positive(),
  status: z.enum(["draft", "published", "retired"]),
  definition: z.record(z.string(), z.unknown()),
});

const recordSchema = z.object({
  id: databaseId,
  region_id: databaseId,
  form_template_id: databaseId,
  form_version_id: databaseId,
  status: z.enum(["submitted", "completed"]),
  answers: z.record(z.string(), z.unknown()),
  submitted_by_name: z.string().nullable(),
  event_at: z.iso.datetime(),
  received_at: z.iso.datetime(),
  source: z.enum(["digital", "paper_transcribed"]),
});

const attachmentSchema = z.object({
  id: databaseId,
  log_record_id: databaseId,
  field_id: z.string(),
  file_name: z.string(),
  content_type: z.string(),
  byte_size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  created_at: z.iso.datetime(),
  view_url: z.url().nullable(),
});

export const adminRecordsSchema = z.object({
  generatedAt: z.iso.datetime(),
  regions: z.array(regionSchema),
  assignments: z.array(assignmentSchema),
  templates: z.array(templateSchema),
  versions: z.array(versionSchema),
  records: z.array(recordSchema),
  attachments: z.array(attachmentSchema),
});

export type AdminRecords = z.infer<typeof adminRecordsSchema>;

const adminEnvironmentSchema = z.object({
  ADMIN_RECORDS_URL: z.url(),
  ADMIN_RECORDS_KEY: z.string().min(32),
});

export async function loadAdminRecords(
  environment: Record<string, string | undefined> = process.env,
) {
  const parsed = adminEnvironmentSchema.safeParse(environment);
  if (!parsed.success) throw new Error("Admin record source is not configured");

  const response = await fetch(parsed.data.ADMIN_RECORDS_URL, {
    cache: "no-store",
    headers: { "x-admin-key": parsed.data.ADMIN_RECORDS_KEY },
  });
  if (!response.ok) throw new Error("Recorded forms could not be loaded");
  return adminRecordsSchema.parse(await response.json());
}

export function buildAdminHierarchy(data: AdminRecords) {
  const templates = new Map(data.templates.map((template) => [template.id, template]));
  const versions = new Map(data.versions.map((version) => [version.id, version]));
  const attachments = new Map<string, typeof data.attachments>();
  for (const attachment of data.attachments) {
    const current = attachments.get(attachment.log_record_id) ?? [];
    current.push(attachment);
    attachments.set(attachment.log_record_id, current);
  }

  return data.regions.map((region) => ({
    ...region,
    forms: data.assignments
      .filter((assignment) => assignment.region_id === region.id && assignment.active)
      .map((assignment) => {
        const template = templates.get(assignment.form_template_id);
        if (!template) return null;
        return {
          ...template,
          display_order: assignment.display_order,
          records: data.records
            .filter(
              (record) =>
                record.region_id === region.id &&
                record.form_template_id === template.id,
            )
            .map((record) => ({
              ...record,
              version: versions.get(record.form_version_id),
              attachments: attachments.get(record.id) ?? [],
            })),
        };
      })
      .filter((form) => form !== null)
      .sort((left, right) => left.display_order - right.display_order),
  }));
}
