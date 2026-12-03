import { describe, expect, it } from "vitest";
import { adminRecordsSchema, buildAdminHierarchy } from "./records";

const fixture = adminRecordsSchema.parse({
  generatedAt: "2026-12-01T23:50:00.000Z",
  regions: [
    {
      id: "10000000-0000-0000-0000-000000000104",
      code: "RECEIVING-SHIPPING",
      name: "Receiving and Shipping",
      display_order: 4,
    },
  ],
  assignments: [
    {
      region_id: "10000000-0000-0000-0000-000000000104",
      form_template_id: "10000000-0000-0000-0000-000000000201",
      display_order: 1.5,
      active: true,
    },
  ],
  templates: [
    {
      id: "10000000-0000-0000-0000-000000000201",
      key: "receiving-documents",
      name: "Receiving Documents",
      code: "Photos",
      category: "Receiving",
      active: true,
    },
  ],
  versions: [
    {
      id: "10000000-0000-0000-0000-000000000231",
      form_template_id: "10000000-0000-0000-0000-000000000201",
      version: 3,
      status: "published",
      definition: { sections: [] },
    },
  ],
  records: [
    {
      id: "40000000-0000-0000-0000-000000000001",
      region_id: "10000000-0000-0000-0000-000000000104",
      form_template_id: "10000000-0000-0000-0000-000000000201",
      form_version_id: "10000000-0000-0000-0000-000000000231",
      status: "completed",
      answers: { uploader: "Test Recorder" },
      submitted_by_user_id: null,
      submitted_by_name: "Test Recorder",
      event_at: "2026-12-01T23:45:00.000Z",
      received_at: "2026-12-01T23:45:01.000Z",
      source: "digital",
    },
  ],
  attachments: [
    {
      id: "40000000-0000-0000-0000-000000000030",
      log_record_id: "40000000-0000-0000-0000-000000000001",
      field_id: "documents",
      field_path: "documents",
      file_name: "delivery.jpg",
      content_type: "image/jpeg",
      byte_size: 1024,
      sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      created_at: "2026-12-01T23:45:01.000Z",
      view_url: "https://example.invalid/signed-delivery.jpg",
    },
  ],
  workflows: [],
  revisions: [],
  signatures: [],
  reviews: [],
  auditEvents: [],
  profiles: [],
});

describe("recorded form hierarchy", () => {
  it("organizes records by the existing region and form folders", () => {
    const hierarchy = buildAdminHierarchy(fixture);

    expect(hierarchy[0].forms[0].name).toBe("Receiving Documents");
    expect(hierarchy[0].forms[0].records[0].answers).toEqual({
      uploader: "Test Recorder",
    });
    expect(hierarchy[0].forms[0].records[0].version?.version).toBe(3);
    expect(hierarchy[0].forms[0].records[0].attachments[0].field_id).toBe(
      "documents",
    );
    expect(hierarchy[0].forms[0].records[0].attachments[0].field_path).toBe(
      "documents",
    );
  });

  it("rejects record payloads that are missing the exact form version", () => {
    const changed = structuredClone(fixture);
    delete (changed.records[0] as Partial<(typeof changed.records)[number]>).form_version_id;

    expect(() => adminRecordsSchema.parse(changed)).toThrow();
  });

  it("accepts the timezone-offset timestamps returned by Supabase", () => {
    const changed = structuredClone(fixture);
    changed.records[0].event_at = "2026-12-03T00:46:27.561632+00:00";
    changed.records[0].received_at = "2026-12-03T00:46:27.561632+00:00";
    changed.attachments[0].created_at = "2026-12-03T00:46:27.561632+00:00";

    expect(() => adminRecordsSchema.parse(changed)).not.toThrow();
  });

  it("binds an approved record to its complete revision history", () => {
    const changed = structuredClone(fixture);
    changed.records[0].submitted_by_name = null;
    changed.records[0].submitted_by_user_id = "30000000-0000-0000-0000-000000000001";
    changed.profiles.push({
      id: "30000000-0000-0000-0000-000000000001",
      display_name: "QA Recorder",
    });
    changed.workflows.push({
      id: "50000000-0000-0000-0000-000000000001",
      official_log_record_id: changed.records[0].id,
      status: "approved",
      created_by_user_id: "30000000-0000-0000-0000-000000000001",
      current_revision_id: "50000000-0000-0000-0000-000000000011",
      created_at: "2026-12-01T23:40:00.000Z",
      updated_at: "2026-12-01T23:50:00.000Z",
    });
    changed.revisions.push({
      id: "50000000-0000-0000-0000-000000000011",
      workflow_id: "50000000-0000-0000-0000-000000000001",
      revision_number: 1,
      previous_revision_id: null,
      event_at: "2026-12-01T23:45:00.000Z",
      answers: { uploader: "QA Recorder" },
      origin: "initial",
      created_by_user_id: "30000000-0000-0000-0000-000000000001",
      correction_reason: null,
      previous_hash: null,
      revision_hash: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      created_at: "2026-12-01T23:45:00.000Z",
    });

    const hierarchy = buildAdminHierarchy(changed);
    const record = hierarchy[0].forms[0].records[0];

    expect(record.submitted_by_display_name).toBe("QA Recorder");
    expect(record.history?.revisions).toHaveLength(1);
    expect(record.history?.revisions[0].created_by_display_name).toBe(
      "QA Recorder",
    );
  });
});
