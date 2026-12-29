import type { RecordExtraction } from "@/lib/admin/extractions";
import type { AdminRecords } from "@/lib/admin/records";

export const MAX_INLINE_IMAGE_BYTES = 3_000_000;

type RecordFilters = {
  regionCode?: string;
  templateKey?: string;
  limit?: number;
};

function attachmentDescriptor(
  attachment: AdminRecords["attachments"][number],
) {
  return {
    id: attachment.id,
    fieldId: attachment.field_id,
    fieldPath: attachment.field_path,
    fileName: attachment.file_name,
    mimeType: attachment.content_type,
    byteSize: attachment.byte_size,
    sha256: attachment.sha256,
    createdAt: attachment.created_at,
  };
}

function recordSummary(
  data: AdminRecords,
  record: AdminRecords["records"][number],
) {
  const region = data.regions.find((item) => item.id === record.region_id);
  const template = data.templates.find(
    (item) => item.id === record.form_template_id,
  );
  const version = data.versions.find((item) => item.id === record.form_version_id);
  const attachments = data.attachments
    .filter((item) => item.log_record_id === record.id)
    .map(attachmentDescriptor);

  if (!region || !template || !version) {
    throw new Error(`Record ${record.id} has incomplete catalog identity`);
  }

  return {
    id: record.id,
    region: { code: region.code, name: region.name },
    template: { key: template.key, name: template.name, code: template.code },
    formVersion: version.version,
    status: record.status,
    submittedBy: record.submitted_by_name,
    eventAt: record.event_at,
    receivedAt: record.received_at,
    source: record.source,
    attachmentCount: attachments.length,
    attachments,
  };
}

export function listMcpRecords(data: AdminRecords, filters: RecordFilters = {}) {
  const regionCode = filters.regionCode?.trim().toUpperCase();
  const templateKey = filters.templateKey?.trim().toLowerCase();
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 100);
  const regionIds = new Set(
    data.regions
      .filter((region) => !regionCode || region.code.toUpperCase() === regionCode)
      .map((region) => region.id),
  );
  const templateIds = new Set(
    data.templates
      .filter((template) => !templateKey || template.key.toLowerCase() === templateKey)
      .map((template) => template.id),
  );
  const matching = data.records
    .filter(
      (record) =>
        regionIds.has(record.region_id) && templateIds.has(record.form_template_id),
    )
    .sort((left, right) => right.event_at.localeCompare(left.event_at));

  return {
    generatedAt: data.generatedAt,
    total: matching.length,
    records: matching.slice(0, limit).map((record) => recordSummary(data, record)),
  };
}

export function getMcpRecord(
  data: AdminRecords,
  recordId: string,
  extractions: RecordExtraction[] | null = [],
) {
  const record = data.records.find((item) => item.id === recordId);
  if (!record) throw new Error("Recorded form was not found");

  const version = data.versions.find((item) => item.id === record.form_version_id);
  if (!version) throw new Error("Recorded form version was not found");

  const workflow = data.workflows.find(
    (item) => item.official_log_record_id === record.id,
  );

  return {
    ...recordSummary(data, record),
    answers: record.answers,
    // null = could not be loaded, [] = pages not read yet
    machineExtracted: extractions?.map((item) => ({
      attachmentId: item.record_attachment_id,
      pipeline: item.pipeline,
      processedAt: item.processed_at,
      needsReview: item.needs_review,
      fields: item.result.fields,
      flags: item.result.flags,
      text: item.result.ocr_text,
    })) ?? null,
    version: {
      id: version.id,
      number: version.version,
      status: version.status,
      definition: version.definition,
    },
    history: workflow
      ? {
          workflow,
          revisions: data.revisions.filter((item) => item.workflow_id === workflow.id),
          signatures: data.signatures.filter((item) => item.workflow_id === workflow.id),
          reviews: data.reviews.filter((item) => item.workflow_id === workflow.id),
          auditEvents: data.auditEvents.filter((item) => item.workflow_id === workflow.id),
        }
      : null,
  };
}

function imageLink(
  attachment: AdminRecords["attachments"][number],
  url: string,
  mimeType: string,
  size: number,
) {
  return {
    type: "resource_link" as const,
    uri: url,
    name: attachment.file_name,
    title: attachment.file_name,
    description: "Short-lived private link to the recorded-form image",
    mimeType,
    size,
  };
}

export async function readMcpRecordImage(
  data: AdminRecords,
  recordId: string,
  attachmentId: string,
  fetchImage: typeof fetch = fetch,
  maxInlineBytes = MAX_INLINE_IMAGE_BYTES,
) {
  const record = data.records.find((item) => item.id === recordId);
  if (!record) throw new Error("Recorded form was not found");

  const attachment = data.attachments.find(
    (item) => item.id === attachmentId && item.log_record_id === record.id,
  );
  if (!attachment) throw new Error("Image attachment was not found on this record");
  if (!attachment.view_url) throw new Error("A private image link could not be issued");

  const response = await fetchImage(attachment.view_url, { cache: "no-store" });
  if (!response.ok) throw new Error("The private image could not be loaded");

  const mimeType = (response.headers.get("content-type") ?? attachment.content_type)
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (!mimeType.startsWith("image/")) {
    await response.body?.cancel();
    throw new Error("The attachment is not an image");
  }

  const declaredSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize > maxInlineBytes) {
    await response.body?.cancel();
    return {
      delivery: "link" as const,
      content: [
        {
          type: "text" as const,
          text: `${attachment.file_name} is too large to inline. Use the short-lived image link.`,
        },
        imageLink(attachment, attachment.view_url, mimeType, declaredSize),
      ],
    };
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxInlineBytes) {
    return {
      delivery: "link" as const,
      content: [
        {
          type: "text" as const,
          text: `${attachment.file_name} is too large to inline. Use the short-lived image link.`,
        },
        imageLink(attachment, attachment.view_url, mimeType, bytes.byteLength),
      ],
    };
  }

  return {
    delivery: "inline" as const,
    content: [
      {
        type: "text" as const,
        text: `${attachment.file_name} from recorded form ${record.id}`,
      },
      {
        type: "image" as const,
        data: Buffer.from(bytes).toString("base64"),
        mimeType,
      },
    ],
  };
}
