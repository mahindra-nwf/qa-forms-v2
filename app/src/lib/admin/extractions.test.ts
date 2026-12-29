import { describe, expect, it, vi } from "vitest";
import { extractedRows, loadRecordExtractions } from "./extractions";

const recordId = "40000000-0000-0000-0000-000000000001";
const environment = {
  ADMIN_RECORDS_URL: "https://example.test/functions/v1/admin-records",
  ADMIN_RECORDS_KEY: "k".repeat(40),
};
const row = {
  id: "e1",
  record_attachment_id: "a1",
  source_sha256: "a".repeat(64),
  pipeline: "receiving-v7 / test",
  needs_review: false,
  processed_at: "2026-12-28T20:08:31+00:00",
  created_at: "2026-12-29T20:08:31+00:00",
  result: { fields: { doc_type: "invoice" }, flags: [], confirmed_by_ocr: [], ocr_text: "INVOICE" },
};

describe("loadRecordExtractions", () => {
  it("asks for one record with the server-only key", async () => {
    const request = vi.fn<typeof fetch>(async () => Response.json({ extractions: [row] }));
    await expect(loadRecordExtractions(recordId, environment, request)).resolves.toEqual([row]);
    const [url, init] = request.mock.calls[0];
    expect(String(url)).toBe(`${environment.ADMIN_RECORDS_URL}?extractionsFor=${recordId}`);
    expect(init?.headers).toEqual({ "x-admin-key": environment.ADMIN_RECORDS_KEY });
  });

  it("returns null on failure so the record page still opens", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = vi.fn<typeof fetch>(async () => new Response("", { status: 502 }));
    await expect(loadRecordExtractions(recordId, environment, failing)).resolves.toBeNull();
    await expect(loadRecordExtractions(recordId, {}, failing)).resolves.toBeNull();
  });
});

describe("extractedRows", () => {
  it("shows filled values, keeps No and 0, and leaves out blanks", () => {
    const rows = extractedRows(
      {
        doc_type: "shipping_release_log",
        document_numbers: { bol_number: "123", invoice_number: null, po_numbers: ["7", "8"] },
        carrier: "",
        seal_numbers: ["555"],
        temperatures: [{ label: "Reefer", value: -10, unit: "F" }, { label: "Product", value: null, unit: "F" }],
        release_log: { accepted: false, product_temp: 0, start_time: null, checks: [{ item: "Trailer is clean.", checked: true }] },
        other_fields: [{ label: "Dock", value: "4" }],
      },
      ["bol_number", "seal_numbers"],
    );
    expect(rows.map((item) => [item.label, item.value, item.confirmed])).toEqual([
      ["BOL number", "123", true],
      ["PO numbers", "7, 8", false],
      ["Seal numbers", "555", true],
      ["Temperatures", "Reefer: -10 F", false],
      ["Release log – product temp", "0", false],
      ["Release log – accepted", "No", false],
      ["Release log – checks", "Trailer is clean: Yes", false],
      ["Dock", "4", false],
    ]);
  });
});
