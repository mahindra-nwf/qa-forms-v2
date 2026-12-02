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
      file_name: "delivery.jpg",
      content_type: "image/jpeg",
      byte_size: 1024,
      sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      created_at: "2026-12-01T23:45:01.000Z",
      view_url: "https://example.invalid/signed-delivery.jpg",
    },
  ],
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
  });

  it("rejects record payloads that are missing the exact form version", () => {
    const changed = structuredClone(fixture);
    delete (changed.records[0] as Partial<(typeof changed.records)[number]>).form_version_id;

    expect(() => adminRecordsSchema.parse(changed)).toThrow();
  });
});
