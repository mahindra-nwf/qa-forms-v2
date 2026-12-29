import Link from "next/link";
import { connection } from "next/server";
import { buildAdminHierarchy, loadAdminRecords } from "@/lib/admin/records";
import { loadRecordExtractions } from "@/lib/admin/extractions";
import { previewUrl } from "@/lib/admin/image-url";
import { DeleteAttachmentButton, DeleteRecordButton } from "@/app/admin/record-actions";
import { PhotoRecords, type PhotoRecord } from "@/app/admin/photo-records";
import { ExtractedInfo } from "@/app/admin/extracted-info";

export const instant = false;

type PageProps = {
  params: Promise<{ path?: string[] }>;
};

function FolderIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

function RecordIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5" />
    </svg>
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Los_Angeles",
  }).format(new Date(value));
}

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function Answer({ value }: { value: unknown }) {
  if (value === null || value === undefined || value === "") return <span className="blank">Not recorded</span>;
  if (typeof value === "boolean") return <span>{value ? "Yes" : "No"}</span>;
  if (typeof value === "string" || typeof value === "number") return <span>{String(value)}</span>;
  return <pre>{JSON.stringify(value, null, 2)}</pre>;
}

function RecordedFields({ definition, answers }: { definition: Record<string, unknown>; answers: Record<string, unknown> }) {
  const sections = Array.isArray(definition.sections) ? definition.sections : [];
  if (!sections.length) return <Answer value={answers} />;

  return sections.map((section, sectionIndex) => {
    if (!section || typeof section !== "object") return null;
    const item = section as { title?: unknown; fields?: unknown };
    const fields = Array.isArray(item.fields) ? item.fields : [];
    return (
      <section className="record-section" key={sectionIndex}>
        <h2>{typeof item.title === "string" && item.title ? item.title : "Recorded values"}</h2>
        <div className="answer-grid">
          {fields.map((field, fieldIndex) => {
            if (!field || typeof field !== "object") return null;
            const entry = field as { id?: unknown; label?: unknown };
            const id = typeof entry.id === "string" ? entry.id : `field-${fieldIndex}`;
            const label = typeof entry.label === "string" && entry.label ? entry.label : id;
            return (
              <div className="answer" key={id}>
                <dt>{label}</dt>
                <dd><Answer value={answers[id]} /></dd>
              </div>
            );
          })}
        </div>
      </section>
    );
  });
}

export default async function AdminRecordsPage({ params }: PageProps) {
  await connection();
  const { path = [] } = await params;

  let data;
  try {
    data = await loadAdminRecords();
  } catch {
    return (
      <main className="centered">
        <div className="notice error">
          <h1>Recorded forms are unavailable</h1>
          <p>The protected data connection could not be loaded. No public fallback is used.</p>
        </div>
      </main>
    );
  }

  const hierarchy = buildAdminHierarchy(data);
  const [regionCode, formKey, recordId] = path;
  const region = hierarchy.find((item) => item.code === regionCode);
  const form = region?.forms.find((item) => item.key === formKey);
  const record = form?.records.find((item) => item.id === recordId);
  const extractions = record?.attachments.length ? await loadRecordExtractions(record.id) : [];
  // photo logs (every record carries images, e.g. Receiving Documents) get the card grid + viewer
  const photoLog = !!form && form.records.length > 0 && form.records.every((item) => item.attachments.length > 0);
  const photoRecords: PhotoRecord[] = photoLog && region && form ? form.records.map((item) => ({
    id: item.id,
    eventAt: item.event_at,
    when: formatDate(item.event_at),
    who: item.submitted_by_display_name,
    site: item.site ?? "DES-MOINES",
    href: `/admin/${region.code}/${form.key}/${item.id}`,
    photos: item.attachments.filter((attachment) => attachment.view_url).map((attachment) => ({
      id: attachment.id,
      thumb: previewUrl(attachment.view_url) ?? attachment.view_url!,
      full: attachment.view_url!,
      fileName: attachment.file_name,
      ...(attachment.original_url ? { original: attachment.original_url } : {}),
    })),
  })) : [];
  return (
    <>
      <a className="skip-link" href="#admin-content">Skip to recorded forms</a>
      <header className="topbar">
        <div>
          <Link href="/admin" className="brand">QA Forms Admin</Link>
          <span className="access-state">Public testing</span>
        </div>
        <div className="sync">Updated {formatDate(data.generatedAt)}</div>
      </header>
      <main className="shell" id="admin-content">
        <nav className="crumbs" aria-label="Breadcrumb">
          <Link href="/admin">Recorded forms</Link>
          {region && <><span>/</span><Link href={`/admin/${region.code}`}>{region.name}</Link></>}
          {form && <><span>/</span><Link href={`/admin/${region?.code}/${form.key}`}>{form.name}</Link></>}
          {record && <><span>/</span><span>{formatDate(record.event_at)}</span></>}
        </nav>

        {!region && (
          <>
            <div className="pagehead">
              <div><h1>Recorded forms</h1><p>Open a region to browse completed and submitted log records.</p></div>
            </div>
            <div className="folder-grid">
              {hierarchy.map((item) => {
                const count = item.forms.reduce((sum, current) => sum + current.records.length, 0);
                return (
                  <Link className="folder-card" href={`/admin/${item.code}`} key={item.id}>
                    <span className="folder-icon"><FolderIcon /></span>
                    <span className="folder-copy"><strong>{item.name}</strong><small>{item.forms.length} log types</small></span>
                    <span className={`record-count${count ? " has-records" : ""}`} aria-label={`${count} ${count === 1 ? "record" : "records"}`}>{count}</span>
                  </Link>
                );
              })}
            </div>
          </>
        )}

        {region && !form && (
          <>
            <div className="pagehead"><div><h1>{region.name}</h1><p>Select a log type to see its recorded forms.</p></div></div>
            <div className="folder-grid">
              {region.forms.map((item) => (
                <Link className="folder-card" href={`/admin/${region.code}/${item.key}`} key={item.id}>
                  <span className="folder-icon record"><RecordIcon /></span>
                  <span className="folder-copy"><strong>{item.name}</strong><small>{item.code}</small></span>
                  <span className={`record-count${item.records.length ? " has-records" : ""}`} aria-label={`${item.records.length} ${item.records.length === 1 ? "record" : "records"}`}>{item.records.length}</span>
                </Link>
              ))}
              {!region.forms.length && <div className="notice"><h2>No versioned log types yet</h2><p>This region will appear here as its forms are added to the backend.</p></div>}
            </div>
          </>
        )}

        {region && form && !record && photoLog && (
          <>
            <div className="pagehead">
              <div><h1>{form.name}</h1><p>Delivery paperwork photographed on the iPad · newest first</p></div>
            </div>
            <PhotoRecords records={photoRecords} returnTo={`/admin/${region.code}/${form.key}`} />
          </>
        )}

        {region && form && !record && !photoLog && (
          <>
            <div className="pagehead">
              <div><h1>{form.name}</h1><p>{form.code} · newest records first</p></div>
            </div>
            <div className="record-list">
              {form.records.map((item) => (
                <article className="record-row" key={item.id}>
                  <Link className="record-row-main" href={`/admin/${region.code}/${form.key}/${item.id}`}>
                    <span className="folder-icon record"><RecordIcon /></span>
                    <span className="record-main"><strong>{formatDate(item.event_at)}</strong><small>{item.submitted_by_display_name} · Version {item.version?.version ?? "unknown"}</small></span>
                  </Link>
                  {item.attachments.length > 0 && (
                    <div className="record-row-images" aria-label="Images for this record">
                      {item.attachments.map((attachment) => (
                        <div className="record-list-attachment" key={attachment.id}>
                          {attachment.view_url ? (
                            <a className="record-list-attachment-preview" href={attachment.view_url} target="_blank" rel="noreferrer" aria-label="Open attached image">
                              {/* eslint-disable-next-line @next/next/no-img-element -- signed private URLs expire before the image optimizer cache */}
                              <img src={previewUrl(attachment.view_url) ?? undefined} alt="" loading="lazy" decoding="async" />
                            </a>
                            ) : null}
                          <DeleteAttachmentButton recordId={item.id} attachmentId={attachment.id} fileName={attachment.file_name} returnTo={`/admin/${region.code}/${form.key}`} />
                        </div>
                      ))}
                    </div>
                  )}
                  <DeleteRecordButton recordId={item.id} returnTo={`/admin/${region.code}/${form.key}`} />
                </article>
              ))}
              {!form.records.length && <div className="notice"><h2>No recorded forms yet</h2><p>The folder is ready. New submissions will appear here after the record-saving flow is connected.</p></div>}
            </div>
          </>
        )}

        {region && record && form && (
          <article className="record-view">
            <div className="record-title">
              <div><h1>{form.name}</h1><p>{form.code} · Version {record.version?.version ?? "unknown"}</p></div>
              <div className="record-actions"><DeleteRecordButton recordId={record.id} returnTo={`/admin/${region.code}/${form.key}`} /></div>
            </div>
            <dl className="record-meta">
              <div><dt>Event time</dt><dd>{formatDate(record.event_at)}</dd></div>
              <div><dt>Received</dt><dd>{formatDate(record.received_at)}</dd></div>
              <div><dt>Recorded by</dt><dd>{record.submitted_by_display_name}</dd></div>
              <div><dt>Source</dt><dd>{record.source.replace("_", " ")}</dd></div>
              <div><dt>Record ID</dt><dd className="mono">{record.id}</dd></div>
            </dl>
            <RecordedFields definition={record.version?.definition ?? {}} answers={record.answers} />
            {form.key === "receiving-documents" && <ExtractedInfo attachments={record.attachments} extractions={extractions} formatDate={formatDate} />}
            <section className="record-section">
              <h2>Attachments</h2>
              {record.attachments.length ? (
                <ul className="attachment-list">
                  {record.attachments.map((attachment) => <li key={attachment.id}>
                    {attachment.view_url ? <a className="attachment-preview" href={attachment.view_url} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element -- signed private URLs expire before the image optimizer cache */}
                      <img src={attachment.view_url} alt="Uploaded document" />
                    </a> : <RecordIcon />}
                    <span className="attachment-copy"><small>{attachment.field_path} · {attachment.content_type} · {formatBytes(attachment.byte_size)}</small></span>
                    <DeleteAttachmentButton recordId={record.id} attachmentId={attachment.id} fileName={attachment.file_name} returnTo={`/admin/${region.code}/${form.key}/${record.id}`} />
                  </li>)}
                </ul>
              ) : <p className="blank">No attachment metadata recorded.</p>}
            </section>
            {record.history && (
              <>
                <section className="record-section">
                  <h2>Revision history</h2>
                  <div className="history-list">
                    {record.history.revisions.map((revision, index) => (
                      <details className="history-card" key={revision.id} open={index === record.history!.revisions.length - 1}>
                        <summary>
                          <span><strong>Revision {revision.revision_number}</strong><small>{revision.origin} · {formatDate(revision.created_at)}</small></span>
                          <span>{revision.created_by_display_name}</span>
                        </summary>
                        <dl className="history-meta">
                          <div><dt>Event time</dt><dd>{formatDate(revision.event_at)}</dd></div>
                          <div><dt>Revision hash</dt><dd className="mono">{revision.revision_hash}</dd></div>
                          {revision.previous_hash && <div><dt>Previous hash</dt><dd className="mono">{revision.previous_hash}</dd></div>}
                        </dl>
                        {revision.correction_reason && <p className="history-reason"><strong>Correction reason:</strong> {revision.correction_reason}</p>}
                        <div className="history-answers"><Answer value={revision.answers} /></div>
                      </details>
                    ))}
                  </div>
                </section>
                <section className="record-section history-columns">
                  <div>
                    <h2>Reviews</h2>
                    <ul className="evidence-list">
                      {record.history.reviews.map((review) => <li key={review.id}>
                        <strong>{review.decision.replace("_", " ")}</strong>
                        <span>{review.reviewer_display_name} · {formatDate(review.reviewed_at)}</span>
                        {review.comments && <p>{review.comments}</p>}
                      </li>)}
                      {!record.history.reviews.length && <li className="blank">No review history recorded.</li>}
                    </ul>
                  </div>
                  <div>
                    <h2>Signatures</h2>
                    <ul className="evidence-list">
                      {record.history.signatures.map((signature) => <li key={signature.id}>
                        <strong>{signature.meaning.replaceAll("_", " ")}</strong>
                        <span>{signature.signed_by_display_name} · {formatDate(signature.signed_at)}</span>
                        <small className="mono">Revision {record.history!.revisions.find((revision) => revision.id === signature.revision_id)?.revision_number ?? "?"} · {signature.revision_hash}</small>
                      </li>)}
                    </ul>
                  </div>
                </section>
                <section className="record-section">
                  <h2>Audit trail</h2>
                  <ol className="audit-list">
                    {record.history.auditEvents.map((event) => <li key={event.id}>
                      <span className="audit-dot" aria-hidden="true" />
                      <div><strong>{event.event_type.replaceAll("_", " ")}</strong><small>{event.actor_display_name} · {formatDate(event.occurred_at)}</small></div>
                    </li>)}
                  </ol>
                </section>
              </>
            )}
          </article>
        )}

        {regionCode && !region && <div className="notice error"><h1>Region not found</h1><p><Link href="/admin">Return to recorded forms</Link></p></div>}
        {region && formKey && !form && <div className="notice error"><h1>Log type not found</h1><p><Link href={`/admin/${region.code}`}>Return to {region.name}</Link></p></div>}
        {form && recordId && !record && <div className="notice error"><h1>Record not found</h1><p><Link href={`/admin/${region?.code}/${form.key}`}>Return to {form.name}</Link></p></div>}
      </main>
    </>
  );
}
