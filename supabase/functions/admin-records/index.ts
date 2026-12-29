import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const FACILITY_ID = "10000000-0000-0000-0000-000000000010";
const ORGANIZATION_ID = "10000000-0000-0000-0000-000000000001";
const EXPECTED_KEY_HASH = "ec3ea2d490f0da8b014033cacf33f28d04b7c9bbfe1dcaa46f4b2a928fb160e5";
const ATTACHMENT_BUCKET = "qa-record-attachments";

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (request) => {
  if (request.method !== "GET" && request.method !== "DELETE") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const suppliedKey = request.headers.get("x-admin-key") ?? "";
  if (!suppliedKey || await sha256(suppliedKey) !== EXPECTED_KEY_HASH) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const modernKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const secretKey = modernKeys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !secretKey) {
    return Response.json({ error: "Backend is not configured" }, { status: 503 });
  }

  const headers = {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    "Content-Type": "application/json",
  };

  if (request.method === "DELETE") {
    try {
      const input = await request.json() as { recordId?: unknown; attachmentId?: unknown };
      const recordId = typeof input.recordId === "string" ? input.recordId : "";
      const attachmentId = typeof input.attachmentId === "string" ? input.attachmentId : "";
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuid.test(recordId) || (attachmentId && !uuid.test(attachmentId))) {
        return Response.json({ error: "Invalid delete request" }, { status: 400 });
      }

      const rpcName = attachmentId
        ? "admin_delete_record_attachment"
        : "admin_delete_log_record";
      const rpcBody = attachmentId
        ? {
            p_record_id: recordId,
            p_attachment_id: attachmentId,
            p_facility_id: FACILITY_ID,
            p_organization_id: ORGANIZATION_ID,
          }
        : {
            p_record_id: recordId,
            p_facility_id: FACILITY_ID,
            p_organization_id: ORGANIZATION_ID,
          };
      const deleted = await fetch(`${supabaseUrl}/rest/v1/rpc/${rpcName}`, {
        method: "POST",
        headers,
        body: JSON.stringify(rpcBody),
      });
      if (!deleted.ok) {
        const errorBody = await deleted.text();
        console.error(`Could not delete ${rpcName}: ${deleted.status} ${errorBody}`);
        const protectedRecord = errorBody.includes("regulated records cannot be deleted");
        const missingRecord = errorBody.includes("record not found");
        return Response.json(
          { error: protectedRecord ? "This record is protected and cannot be deleted" : missingRecord ? "Record or image was not found" : "Delete failed" },
          { status: protectedRecord ? 409 : missingRecord ? 404 : 502 },
        );
      }

      const rows = await deleted.json() as Array<{ storage_path?: unknown }>;
      if (attachmentId && !rows.length) return Response.json({ error: "Record or image was not found" }, { status: 404 });
      const paths = rows.map((row) => row.storage_path).filter((path): path is string => typeof path === "string" && path.length > 0);
      if (paths.length) {
        const storageResponse = await fetch(`${supabaseUrl}/storage/v1/object/${ATTACHMENT_BUCKET}`, {
          method: "DELETE",
          headers,
          body: JSON.stringify({ prefixes: paths }),
        });
        if (!storageResponse.ok) {
          console.error(`Could not remove deleted attachment files: ${storageResponse.status} ${await storageResponse.text()}`);
          return Response.json({ deleted: true, warning: "The database entry was deleted, but the stored image cleanup failed." });
        }
      }
      return Response.json({ deleted: true });
    } catch (error) {
      console.error(error);
      return Response.json({ error: "Delete failed" }, { status: 502 });
    }
  }

  const get = async (path: string) => {
    const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
      headers: { apikey: secretKey },
    });
    if (!response.ok) throw new Error(`Data API returned ${response.status}`);
    return response.json();
  };

  // machine-extracted data for one record only: it is too large to send with every record list
  const extractionsFor = new URL(request.url).searchParams.get("extractionsFor");
  if (extractionsFor !== null) {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(extractionsFor)) {
      return Response.json({ error: "Invalid record" }, { status: 400 });
    }
    try {
      const rows = await get(`attachment_extractions?select=id,record_attachment_id,source_sha256,pipeline,needs_review,result,processed_at,created_at&facility_id=eq.${FACILITY_ID}&log_record_id=eq.${extractionsFor}&order=processed_at.desc,created_at.desc`) as Array<{ record_attachment_id: string }>;
      // newest run per page; older runs stay stored
      const seen = new Set<string>();
      const extractions = rows.filter((row) =>
        !seen.has(row.record_attachment_id) && seen.add(row.record_attachment_id)
      );
      return Response.json({ extractions }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      console.error(error);
      return Response.json({ error: "Could not load extracted information" }, { status: 502 });
    }
  }

  try {
    // shortcut: return the newest 500 records; add cursor pagination before pilot volume exceeds this.
    const [regions, assignments, templates, versions, records, attachmentRows, workflows, memberships] =
      await Promise.all([
        get(`regions?select=id,code,name,display_order&facility_id=eq.${FACILITY_ID}&order=display_order.asc`),
        get(`region_form_assignments?select=region_id,form_template_id,display_order,active&facility_id=eq.${FACILITY_ID}&active=eq.true&order=display_order.asc`),
        get(`form_templates?select=id,key,name,code,category,active&organization_id=eq.${ORGANIZATION_ID}&order=name.asc`),
        get(`form_versions?select=id,form_template_id,version,status,definition&organization_id=eq.${ORGANIZATION_ID}&order=version.desc`),
        get(`log_records?select=id,region_id,form_template_id,form_version_id,status,answers,submitted_by_user_id,submitted_by_name,event_at,received_at,source,site&facility_id=eq.${FACILITY_ID}&order=received_at.desc&limit=500`),
        get(`record_attachments?select=id,log_record_id,field_id,field_path,storage_path,file_name,content_type,byte_size,sha256,created_at,original_of&facility_id=eq.${FACILITY_ID}&order=created_at.asc`),
        get(`record_workflows?select=id,official_log_record_id,status,created_by_user_id,current_revision_id,created_at,updated_at&facility_id=eq.${FACILITY_ID}&official_log_record_id=not.is.null&order=updated_at.desc&limit=500`),
        get(`facility_memberships?select=user_id&facility_id=eq.${FACILITY_ID}&active=eq.true`),
      ]);

    const workflowIds = workflows.map((workflow: Record<string, unknown>) => String(workflow.id));
    const workflowFilter = workflowIds.length ? `&workflow_id=in.(${workflowIds.join(",")})` : "&workflow_id=is.null";
    const userIds = memberships.map((membership: Record<string, unknown>) => String(membership.user_id));
    const profileFilter = userIds.length ? `id=in.(${userIds.join(",")})` : "id=is.null";
    const [revisions, signatures, reviews, auditEvents, profiles] = await Promise.all([
      get(`record_revisions?select=id,workflow_id,revision_number,previous_revision_id,event_at,answers,origin,created_by_user_id,correction_reason,previous_hash,revision_hash,created_at&order=revision_number.asc${workflowFilter}`),
      get(`record_signatures?select=id,workflow_id,revision_id,signed_by_user_id,meaning,revision_hash,reauthenticated_at,signed_at&order=signed_at.asc${workflowFilter}`),
      get(`record_reviews?select=id,workflow_id,revision_id,reviewer_user_id,decision,comments,reauthenticated_at,reviewed_at&order=reviewed_at.asc${workflowFilter}`),
      get(`record_audit_events?select=id,workflow_id,revision_id,actor_user_id,event_type,details,occurred_at&order=occurred_at.asc${workflowFilter}`),
      get(`profiles?select=id,display_name&${profileFilter}`),
    ]);

    const signedRows = await Promise.all(attachmentRows.map(async (attachment: Record<string, unknown>) => {
      const path = String(attachment.storage_path ?? "");
      const encodedPath = path.split("/").map(encodeURIComponent).join("/");
      const signed = await fetch(
        `${supabaseUrl}/storage/v1/object/sign/${ATTACHMENT_BUCKET}/${encodedPath}`,
        {
          method: "POST",
          headers: {
            ...headers,
          },
          body: JSON.stringify({ expiresIn: 600 }),
        },
      );
      if (!signed.ok) {
        console.error(`Could not sign attachment ${attachment.id}: ${signed.status}`);
        return { ...attachment, storage_path: undefined, view_url: null };
      }
      const signedBody = await signed.json();
      const signedPath = signedBody.signedURL ?? signedBody.signedUrl;
      const viewUrl = signedPath
        ? new URL(`/storage/v1${signedPath}`, supabaseUrl).toString()
        : null;
      return {
        ...attachment,
        storage_path: undefined,
        view_url: viewUrl,
      };
    }));
    // a scanned page's raw camera photo is not a page of its own: hang it on its page as original_url
    const rawPhotos = new Map(signedRows
      .filter((row: Record<string, unknown>) => row.original_of)
      .map((row: Record<string, unknown>) => [String(row.original_of), row]));
    const attachments = signedRows
      .filter((row: Record<string, unknown>) => !row.original_of)
      .map((row: Record<string, unknown>) => {
        const raw = rawPhotos.get(String(row.id));
        const { original_of: _, ...page } = row;
        return raw ? { ...page, original_url: raw.view_url ?? null, original_file_name: raw.file_name ?? null } : page;
      });

    return Response.json(
      {
        generatedAt: new Date().toISOString(),
        regions,
        assignments,
        templates,
        versions,
        records,
        attachments,
        workflows,
        revisions,
        signatures,
        reviews,
        auditEvents,
        profiles,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Could not load recorded forms" }, { status: 502 });
  }
});
