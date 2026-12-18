import { z } from "zod";

const databaseId = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
const databaseTimestamp = z.iso.datetime({ offset: true });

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
  submitted_by_user_id: databaseId.nullable(),
  submitted_by_name: z.string().nullable(),
  event_at: databaseTimestamp,
  received_at: databaseTimestamp,
  source: z.enum(["digital", "paper_transcribed"]),
  // plant the record came from; not stored yet, so older data has none (= Des Moines)
  site: z.enum(["DES-MOINES", "KENT"]).optional(),
});

const attachmentSchema = z.object({
  id: databaseId,
  log_record_id: databaseId,
  field_id: z.string(),
  field_path: z.string(),
  file_name: z.string(),
  content_type: z.string(),
  byte_size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  created_at: databaseTimestamp,
  view_url: z.url().nullable(),
  // scanned pages: the untouched camera photo behind the cropped page
  original_url: z.url().nullable().optional(),
  original_file_name: z.string().nullable().optional(),
});

const workflowSchema = z.object({
  id: databaseId,
  official_log_record_id: databaseId,
  status: z.literal("approved"),
  created_by_user_id: databaseId,
  current_revision_id: databaseId,
  created_at: databaseTimestamp,
  updated_at: databaseTimestamp,
});

const revisionSchema = z.object({
  id: databaseId,
  workflow_id: databaseId,
  revision_number: z.number().int().positive(),
  previous_revision_id: databaseId.nullable(),
  event_at: databaseTimestamp,
  answers: z.record(z.string(), z.unknown()),
  origin: z.enum(["initial", "correction"]),
  created_by_user_id: databaseId,
  correction_reason: z.string().nullable(),
  previous_hash: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
  revision_hash: z.string().regex(/^[0-9a-f]{64}$/),
  created_at: databaseTimestamp,
});

const signatureSchema = z.object({
  id: databaseId,
  workflow_id: databaseId,
  revision_id: databaseId,
  signed_by_user_id: databaseId,
  meaning: z.enum(["performed_by", "corrected_by", "verified_by", "approved_by"]),
  revision_hash: z.string().regex(/^[0-9a-f]{64}$/),
  reauthenticated_at: databaseTimestamp,
  signed_at: databaseTimestamp,
});

const reviewSchema = z.object({
  id: databaseId,
  workflow_id: databaseId,
  revision_id: databaseId,
  reviewer_user_id: databaseId,
  decision: z.enum(["needs_correction", "approved"]),
  comments: z.string().nullable(),
  reauthenticated_at: databaseTimestamp,
  reviewed_at: databaseTimestamp,
});

const auditEventSchema = z.object({
  id: databaseId,
  workflow_id: databaseId,
  revision_id: databaseId.nullable(),
  actor_user_id: databaseId,
  event_type: z.enum([
    "draft_created",
    "draft_saved",
    "revision_submitted",
    "correction_submitted",
    "revision_rejected",
    "revision_approved",
  ]),
  details: z.record(z.string(), z.unknown()),
  occurred_at: databaseTimestamp,
});

const profileSchema = z.object({
  id: databaseId,
  display_name: z.string(),
});

export const adminRecordsSchema = z.object({
  generatedAt: databaseTimestamp,
  regions: z.array(regionSchema),
  assignments: z.array(assignmentSchema),
  templates: z.array(templateSchema),
  versions: z.array(versionSchema),
  records: z.array(recordSchema),
  attachments: z.array(attachmentSchema),
  workflows: z.array(workflowSchema),
  revisions: z.array(revisionSchema),
  signatures: z.array(signatureSchema),
  reviews: z.array(reviewSchema),
  auditEvents: z.array(auditEventSchema),
  profiles: z.array(profileSchema),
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
  const profiles = new Map(data.profiles.map((profile) => [profile.id, profile.display_name]));
  const workflows = new Map(
    data.workflows.map((workflow) => [workflow.official_log_record_id, workflow]),
  );

  const actor = (userId: string) => profiles.get(userId) ?? `User ${userId.slice(0, 8)}`;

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
            .map((record) => {
              const workflow = workflows.get(record.id);
              return {
                ...record,
                submitted_by_display_name: record.submitted_by_name ??
                  (record.submitted_by_user_id
                    ? actor(record.submitted_by_user_id)
                    : "Authenticated user"),
                version: versions.get(record.form_version_id),
                attachments: attachments.get(record.id) ?? [],
                history: workflow
                  ? {
                      ...workflow,
                      created_by_display_name: actor(workflow.created_by_user_id),
                      revisions: data.revisions
                        .filter((revision) => revision.workflow_id === workflow.id)
                        .map((revision) => ({
                          ...revision,
                          created_by_display_name: actor(revision.created_by_user_id),
                        })),
                      signatures: data.signatures
                        .filter((signature) => signature.workflow_id === workflow.id)
                        .map((signature) => ({
                          ...signature,
                          signed_by_display_name: actor(signature.signed_by_user_id),
                        })),
                      reviews: data.reviews
                        .filter((review) => review.workflow_id === workflow.id)
                        .map((review) => ({
                          ...review,
                          reviewer_display_name: actor(review.reviewer_user_id),
                        })),
                      auditEvents: data.auditEvents
                        .filter((event) => event.workflow_id === workflow.id)
                        .map((event) => ({
                          ...event,
                          actor_display_name: actor(event.actor_user_id),
                        })),
                    }
                  : null,
              };
            }),
        };
      })
      .filter((form) => form !== null)
      .sort((left, right) => left.display_order - right.display_order),
  }));
}
