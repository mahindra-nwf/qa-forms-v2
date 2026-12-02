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
  if (request.method !== "GET") {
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

  const get = async (path: string) => {
    const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
      headers: { apikey: secretKey },
    });
    if (!response.ok) throw new Error(`Data API returned ${response.status}`);
    return response.json();
  };

  try {
    // shortcut: return the newest 500 records; add cursor pagination before pilot volume exceeds this.
    const [regions, assignments, templates, versions, records, attachmentRows] =
      await Promise.all([
        get(`regions?select=id,code,name,display_order&facility_id=eq.${FACILITY_ID}&order=display_order.asc`),
        get(`region_form_assignments?select=region_id,form_template_id,display_order,active&facility_id=eq.${FACILITY_ID}&active=eq.true&order=display_order.asc`),
        get(`form_templates?select=id,key,name,code,category,active&organization_id=eq.${ORGANIZATION_ID}&order=name.asc`),
        get(`form_versions?select=id,form_template_id,version,status,definition&organization_id=eq.${ORGANIZATION_ID}&order=version.desc`),
        get(`log_records?select=id,region_id,form_template_id,form_version_id,status,answers,submitted_by_name,event_at,received_at,source&facility_id=eq.${FACILITY_ID}&order=received_at.desc&limit=500`),
        get(`record_attachments?select=id,log_record_id,field_id,storage_path,file_name,content_type,byte_size,sha256,created_at&facility_id=eq.${FACILITY_ID}&order=created_at.asc`),
      ]);

    const attachments = await Promise.all(attachmentRows.map(async (attachment: Record<string, unknown>) => {
      const path = String(attachment.storage_path ?? "");
      const encodedPath = path.split("/").map(encodeURIComponent).join("/");
      const signed = await fetch(
        `${supabaseUrl}/storage/v1/object/sign/${ATTACHMENT_BUCKET}/${encodedPath}`,
        {
          method: "POST",
          headers: {
            apikey: secretKey,
            Authorization: `Bearer ${secretKey}`,
            "Content-Type": "application/json",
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
      return {
        ...attachment,
        storage_path: undefined,
        view_url: signedPath ? new URL(signedPath, supabaseUrl).toString() : null,
      };
    }));

    return Response.json(
      {
        generatedAt: new Date().toISOString(),
        regions,
        assignments,
        templates,
        versions,
        records,
        attachments,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Could not load recorded forms" }, { status: 502 });
  }
});
