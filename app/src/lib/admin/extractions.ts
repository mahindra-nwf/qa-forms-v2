import { z } from "zod";

// Machine-read data from the local document pipeline. Its fields evolve with the pipeline, so the
// page and MCP pass them through instead of pinning every key here.
const extractionSchema = z.object({
  id: z.string(),
  record_attachment_id: z.string(),
  source_sha256: z.string(),
  pipeline: z.string(),
  needs_review: z.boolean(),
  processed_at: z.string(),
  created_at: z.string(),
  result: z.object({
    fields: z.record(z.string(), z.unknown()).nullable().catch(null),
    flags: z
      .array(z.object({ field: z.string().nullish(), level: z.string(), reason: z.string() }))
      .catch([]),
    confirmed_by_ocr: z.array(z.string()).catch([]),
    ocr_text: z.string().catch(""),
  }),
});

const responseSchema = z.object({ extractions: z.array(extractionSchema) });

export type RecordExtraction = z.infer<typeof extractionSchema>;

/** Newest result per page of one record; null when it could not be loaded (the record still shows). */
export async function loadRecordExtractions(
  recordId: string,
  environment: Record<string, string | undefined> = process.env,
  fetchRecords: typeof fetch = fetch,
): Promise<RecordExtraction[] | null> {
  try {
    const url = new URL(environment.ADMIN_RECORDS_URL ?? "");
    url.searchParams.set("extractionsFor", recordId);
    const response = await fetchRecords(url, {
      cache: "no-store",
      headers: { "x-admin-key": environment.ADMIN_RECORDS_KEY ?? "" },
    });
    if (!response.ok) throw new Error(`Extractions returned ${response.status}`);
    return responseSchema.parse(await response.json()).extractions;
  } catch (error) {
    console.error("Extracted information could not be loaded", error);
    return null;
  }
}

export type ExtractedRow = { key: string; label: string; value: string; confirmed: boolean };

const HIDDEN = new Set(["summary", "doc_type", "doc_title", "items", "other_fields", "unreadable", "normalized_dates"]);

// the database does not keep key order, so the page sets its own; anything else follows
const ORDER = [
  "document_numbers", "bol_number", "po_numbers", "invoice_number", "order_number", "pro_number", "load_number",
  "carrier", "trailer_number", "seal_numbers", "shipper", "consignee", "name", "address",
  "ship_date", "delivery_date", "received_time", "totals", "temperatures", "signatures", "exceptions",
  "handwritten_notes", "release_log", "date", "customer", "bill_of_lading", "seal_number",
  "appt_time", "arrival_time", "start_time", "finish_time", "departure_time",
  "reefer_set_temp", "actual_temp", "product_temp", "accepted", "rejected_reason", "checks",
];

function ordered(value: object): [string, unknown][] {
  const rank = (key: string) => (ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length);
  return Object.entries(value).sort(([left], [right]) => rank(left) - rank(right));
}

export function humanize(key: string) {
  const text = key.replaceAll("_", " ");
  return (text.charAt(0).toUpperCase() + text.slice(1))
    .replace(/\b(bol|po|pro|ltl|appt)\b/gi, (word) => word.toUpperCase());
}

function scalar(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(scalar).filter(Boolean).join(", ");
  if (typeof value === "object") {
    const item = value as Record<string, unknown>;
    if ("label" in item && "value" in item) {
      const shown = scalar(item.value);
      return shown && `${scalar(item.label)}: ${shown}${item.unit ? ` ${scalar(item.unit)}` : ""}`;
    }
    if ("item" in item && "checked" in item) {
      return `${scalar(item.item).replace(/\.$/, "")}: ${scalar(item.checked) || "not marked"}`;
    }
    return Object.entries(item)
      .map(([key, entry]) => [humanize(key), scalar(entry)])
      .filter(([, shown]) => shown)
      .map(([label, shown]) => `${label}: ${shown}`)
      .join(", ");
  }
  return String(value).trim();
}

/** Flatten a page's fields to label/value rows, leaving out everything the pipeline left empty. */
export function extractedRows(fields: Record<string, unknown>, confirmedByOcr: string[] = []): ExtractedRow[] {
  const rows: ExtractedRow[] = [];
  const add = (key: string, label: string, value: unknown, confirmed = false) => {
    const text = scalar(value);
    if (text) rows.push({ key, label, value: text, confirmed });
  };
  for (const [key, value] of ordered(fields)) {
    if (HIDDEN.has(key)) continue;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const prefix = key === "document_numbers" ? "" : `${humanize(key)} – `;
      for (const [child, entry] of ordered(value)) {
        const label = prefix ? prefix + humanize(child).toLowerCase() : humanize(child);
        add(`${key}.${child}`, label, entry, key === "document_numbers" && confirmedByOcr.includes(child));
      }
    } else {
      add(key, humanize(key), value, confirmedByOcr.includes(key));
    }
  }
  if (Array.isArray(fields.other_fields)) {
    fields.other_fields.forEach((entry, index) => {
      if (entry && typeof entry === "object" && "label" in entry && "value" in entry) {
        add(`other.${index}`, scalar(entry.label) || "Other", entry.value);
      }
    });
  }
  return rows;
}
