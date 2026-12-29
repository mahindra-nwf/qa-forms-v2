import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// Write-only door for the local document pipeline: it may add extraction results for Receiving
// Documents pages and nothing else. The laptop holds only this function's key, never a Supabase key.
const FACILITY_ID = "10000000-0000-0000-0000-000000000010";
const MAX_BODY_BYTES = 300_000;

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const modernKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const secretKey = modernKeys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const expectedHash = Deno.env.get("EXTRACTION_KEY_SHA256");
  if (!supabaseUrl || !secretKey || !expectedHash) {
    return Response.json({ error: "Backend is not configured" }, { status: 503 });
  }

  // comparing hashes: response timing reveals nothing useful about the key itself
  const suppliedKey = request.headers.get("x-extraction-key") ?? "";
  if (!suppliedKey || await sha256(suppliedKey) !== expectedHash) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let input: Record<string, unknown>;
  try {
    const body = await request.text();
    if (body.length > MAX_BODY_BYTES) {
      return Response.json({ error: "Result is too large" }, { status: 413 });
    }
    input = JSON.parse(body);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { sourceSha256, pipeline, needsReview, processedAt, result } = input ?? {};
  if (
    typeof sourceSha256 !== "string" || !/^[0-9a-f]{64}$/.test(sourceSha256) ||
    typeof pipeline !== "string" || pipeline.length < 3 || pipeline.length > 200 ||
    typeof needsReview !== "boolean" ||
    typeof processedAt !== "string" || Number.isNaN(Date.parse(processedAt)) ||
    !result || typeof result !== "object" || Array.isArray(result)
  ) {
    return Response.json({ error: "Invalid extraction" }, { status: 400 });
  }

  const headers = {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    "Content-Type": "application/json",
  };

  try {
    // the same photo can be saved on more than one record; every copy gets the result
    const found = await fetch(
      `${supabaseUrl}/rest/v1/record_attachments?select=id&facility_id=eq.${FACILITY_ID}&field_id=eq.documents&sha256=eq.${sourceSha256}`,
      { headers },
    );
    if (!found.ok) throw new Error(`Attachment lookup returned ${found.status}`);
    const attachments = await found.json() as Array<{ id: string }>;
    if (!attachments.length) {
      return Response.json({ error: "No stored page matches this image" }, { status: 404 });
    }

    for (const attachment of attachments) {
      const stored = await fetch(`${supabaseUrl}/rest/v1/rpc/store_attachment_extraction`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          p_attachment_id: attachment.id,
          p_source_sha256: sourceSha256,
          p_pipeline: pipeline,
          p_needs_review: needsReview,
          p_result: result,
          p_processed_at: processedAt,
        }),
      });
      if (!stored.ok) throw new Error(`Store returned ${stored.status}: ${await stored.text()}`);
    }
    return Response.json({ stored: attachments.length });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Could not store the extraction" }, { status: 502 });
  }
});
