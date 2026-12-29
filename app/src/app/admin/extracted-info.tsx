import type { AdminRecords } from "@/lib/admin/records";
import { extractedRows, humanize, type RecordExtraction } from "@/lib/admin/extractions";

const ITEM_COLUMNS = ["item_code", "description", "quantity", "unit", "weight", "pallets", "lot_number"];

function Items({ items }: { items: unknown }) {
  const rows = (Array.isArray(items) ? items : []).filter((item) => item && typeof item === "object") as Record<string, unknown>[];
  const columns = ITEM_COLUMNS.filter((column) => rows.some((row) => row[column] !== null && row[column] !== undefined && row[column] !== ""));
  if (!columns.length) return null;
  return (
    <div className="extracted-items">
      <table>
        <thead><tr>{columns.map((column) => <th key={column} scope="col">{humanize(column)}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>{columns.map((column) => <td key={column}>{String(row[column] ?? "")}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function ExtractedInfo({ attachments, extractions, formatDate }: {
  attachments: AdminRecords["attachments"];
  extractions: RecordExtraction[] | null;
  formatDate: (value: string) => string;
}) {
  const byAttachment = new Map(extractions?.map((item) => [item.record_attachment_id, item]));
  return (
    <section className="record-section">
      <h2>Extracted information</h2>
      <p className="extracted-note">Read by machine from the photos. Check the photo before relying on a value.</p>
      {extractions === null ? <p className="blank">Extracted information could not be loaded.</p> : (
        <div className="history-list">
          {attachments.map((attachment, index) => {
            const page = byAttachment.get(attachment.id);
            if (!page) return <div className="history-card extracted-empty" key={attachment.id}><strong>Page {index + 1}</strong> <span className="blank">Not read yet</span></div>;
            const fields = page.result.fields ?? {};
            const warnings = page.result.flags.filter((flag) => flag.level !== "info");
            const title = String(fields.doc_title || humanize(String(fields.doc_type ?? "Document")));
            return (
              <details className="history-card" key={attachment.id} open>
                <summary>
                  <span><strong>Page {index + 1} · {title}</strong><small>Read {formatDate(page.processed_at)} · {page.pipeline}</small></span>
                  {page.needs_review && <span className="extracted-review">Needs review</span>}
                </summary>
                <div className="extracted-body">
                  {typeof fields.summary === "string" && fields.summary && <p>{fields.summary}</p>}
                  {warnings.length > 0 && <ul className="extracted-flags">{warnings.map((flag, flagIndex) => <li key={flagIndex}>{flag.field && flag.field !== "page" ? `${humanize(flag.field.split(".").at(-1)!)}: ` : ""}{flag.reason}</li>)}</ul>}
                  <dl className="extracted-fields">
                    {extractedRows(fields, page.result.confirmed_by_ocr).map((row) => (
                      <div key={row.key}><dt>{row.label}</dt><dd>{row.value}{row.confirmed && <small title="The same number was found by a second reader"> ✓ double-checked</small>}</dd></div>
                    ))}
                  </dl>
                  <Items items={fields.items} />
                  {page.result.ocr_text && <details><summary>Full page text</summary><pre>{page.result.ocr_text}</pre></details>}
                </div>
              </details>
            );
          })}
        </div>
      )}
    </section>
  );
}
