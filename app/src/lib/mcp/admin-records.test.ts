import { describe, expect, it, vi } from "vitest";
import { adminRecordsSchema } from "@/lib/admin/records";
import {
  getMcpRecord,
  listMcpRecords,
  readMcpRecordImage,
} from "./admin-records";

const recordId = "40000000-0000-0000-0000-000000000001";
const attachmentId = "40000000-0000-0000-0000-000000000030";
const fixture = adminRecordsSchema.parse({
  generatedAt: "2026-12-03T20:00:00.000Z",
  regions: [
    {
      id: "10000000-0000-0000-0000-000000000104",
      code: "RECEIVING-SHIPPING",
      name: "Receiving and Shipping",
      display_order: 4,
    },
  ],
  assignments: [],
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
      id: recordId,
      region_id: "10000000-0000-0000-0000-000000000104",
      form_template_id: "10000000-0000-0000-0000-000000000201",
      form_version_id: "10000000-0000-0000-0000-000000000231",
      status: "completed",
      answers: { uploader: "Test Recorder" },
      submitted_by_user_id: null,
      submitted_by_name: "Test Recorder",
      event_at: "2026-12-03T19:45:00.000Z",
      received_at: "2026-12-03T19:45:01.000Z",
      source: "digital",
    },
  ],
  attachments: [
    {
      id: attachmentId,
      log_record_id: recordId,
      field_id: "documents",
      field_path: "documents",
      file_name: "delivery.jpg",
      content_type: "image/jpeg",
      byte_size: 3,
      sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      created_at: "2026-12-03T19:45:01.000Z",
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

describe("admin MCP record access", () => {
  it("lists record and attachment IDs without exposing signed image URLs", () => {
    const result = listMcpRecords(fixture, {
      regionCode: "receiving-shipping",
      templateKey: "receiving-documents",
    });

    expect(result.total).toBe(1);
    expect(result.records[0].attachments[0].id).toBe(attachmentId);
    expect(JSON.stringify(result)).not.toContain("signed-delivery");
  });

  it("returns the exact saved answers and form version", () => {
    const result = getMcpRecord(fixture, recordId);

    expect(result.answers).toEqual({ uploader: "Test Recorder" });
    expect(result.version.number).toBe(3);
    expect(JSON.stringify(result)).not.toContain("signed-delivery");
  });

  it("returns a small image as MCP image content", async () => {
    const fetchImage = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        headers: { "content-type": "image/jpeg", "content-length": "3" },
      }),
    );

    const result = await readMcpRecordImage(
      fixture,
      recordId,
      attachmentId,
      fetchImage,
    );

    expect(result.delivery).toBe("inline");
    expect(result.content[1]).toMatchObject({
      type: "image",
      data: "AQID",
      mimeType: "image/jpeg",
    });
  });

  it("returns a short-lived resource link when the image is too large to inline", async () => {
    const fetchImage = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(new Uint8Array([1]), {
        headers: { "content-type": "image/jpeg", "content-length": "4" },
      }),
    );

    const result = await readMcpRecordImage(
      fixture,
      recordId,
      attachmentId,
      fetchImage,
      3,
    );

    expect(result.delivery).toBe("link");
    expect(result.content[1]).toMatchObject({
      type: "resource_link",
      uri: "https://example.invalid/signed-delivery.jpg",
    });
  });
});
