import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";

const BUCKET = "qa-record-attachments";
const ORGANIZATION_ID = "10000000-0000-0000-0000-000000000001";
const FACILITY_ID = "10000000-0000-0000-0000-000000000010";
const MAX_PAGES = 10;
const MAX_FILES = 20;  // each scanned page may carry its raw camera photo
const MAX_BYTES = 6 * 1024 * 1024;
const allowedTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/heic", "heic"],
  ["image/heif", "heif"],
]);
const allowedOrigins = new Set([
  "https://nwf-qa-forms.vercel.app",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
]);
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type FileDescription = {
  name: string;
  type: string;
  size: number;
};

type FinalAttachment = FileDescription & {
  id: string;
  pendingPath: string;
  sha256: string;
  originalOf?: string;  // set on a raw camera photo: the id of its cropped page in this save
};

function response(origin: string, body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Cache-Control": "no-store",
      "Vary": "Origin",
    },
  });
}

async function sha256(value: string | ArrayBuffer) {
  const input = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", input);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function validFiles(files: unknown): files is FileDescription[] {
  return Array.isArray(files) && files.length >= 1 && files.length <= MAX_FILES && files.every(
    (file) => file && typeof file === "object" &&
      typeof file.name === "string" && file.name.length >= 1 && file.name.length <= 180 &&
      typeof file.type === "string" && allowedTypes.has(file.type) &&
      Number.isInteger(file.size) && file.size >= 1 && file.size <= MAX_BYTES,
  );
}

function validAttachments(
  attachments: unknown,
  recordId: string,
): attachments is FinalAttachment[] {
  const prefix = `pending/${recordId}/`;
  if (!validFiles(attachments)) return false;
  const items = attachments as FinalAttachment[];
  const pages = new Set(items.filter((item) => item.originalOf === undefined).map((item) => item.id));
  const rawOf = items.filter((item) => item.originalOf !== undefined).map((item) => item.originalOf);
  return pages.size >= 1 && pages.size <= MAX_PAGES &&
    rawOf.every((id) => typeof id === "string" && pages.has(id)) &&
    new Set(rawOf).size === rawOf.length &&
    items.every((item) =>
      uuidPattern.test(item.id) &&
      item.pendingPath.startsWith(prefix) &&
      /^[0-9a-f]{64}$/.test(item.sha256)
    );
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin") ?? "";
  if (!allowedOrigins.has(origin)) {
    return Response.json({ error: "Origin is not allowed" }, { status: 403 });
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin",
      },
    });
  }

  if (request.method !== "POST") {
    return response(origin, { error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const modernKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const secretKey = modernKeys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !secretKey) {
    return response(origin, { error: "Submission service is not configured" }, 503);
  }

  const supabase = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const publicSupabaseUrl = supabaseUrl.includes("kong:8000")
    ? "http://127.0.0.1:56421"
    : supabaseUrl;
  const ip = (request.headers.get("x-forwarded-for") ??
    request.headers.get("cf-connecting-ip") ?? "unknown").split(",")[0].trim();
  const fingerprint = await sha256(`${secretKey}:${ip}`);
  const { error: rateError } = await supabase.rpc(
    "consume_public_submission_rate_limit",
    { p_fingerprint: fingerprint },
  );
  if (rateError) {
    const limited = rateError.message.includes("rate limit exceeded");
    return response(
      origin,
      { error: limited ? "Too many submission attempts. Try again later." : "Submission service is unavailable" },
      limited ? 429 : 503,
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return response(origin, { error: "Request must be valid JSON" }, 400);
  }

  if (body.action === "start") {
    if (!validFiles(body.files)) {
      return response(origin, { error: "Add 1–10 supported photos, no larger than 6 MB each." }, 400);  // up to 20 files with raw photos
    }

    const recordId = crypto.randomUUID();
    const uploads = [];
    for (const file of body.files) {
      const id = crypto.randomUUID();
      const extension = allowedTypes.get(file.type)!;
      const path = `pending/${recordId}/${id}.${extension}`;
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .createSignedUploadUrl(path, { upsert: false });
      if (error) {
        await supabase.storage.from(BUCKET).remove(uploads.map((item) => item.path));
        console.error(error);
        return response(origin, { error: "Could not prepare the photo upload" }, 502);
      }
      uploads.push({
        id,
        path,
        uploadUrl: new URL(data.signedUrl, publicSupabaseUrl).toString()
          .replace(supabaseUrl, publicSupabaseUrl),
        name: file.name,
        type: file.type,
        size: file.size,
      });
    }
    return response(origin, { recordId, uploads });
  }

  if (body.action !== "finalize") {
    return response(origin, { error: "Unknown submission action" }, 400);
  }

  const recordId = typeof body.recordId === "string" ? body.recordId : "";
  const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
  const uploaderName = typeof body.uploaderName === "string" ? body.uploaderName.trim() : "";
  const eventAt = typeof body.eventAt === "string" ? body.eventAt : "";
  // plant the iPad is at; older app versions send none, which was always Des Moines
  const site = body.site === undefined ? "DES-MOINES" : body.site;
  if (site !== "DES-MOINES" && site !== "KENT") {
    return response(origin, { error: "Choose the plant (Des Moines or Kent) before saving." }, 400);
  }
  if (!uuidPattern.test(recordId) || !uuidPattern.test(idempotencyKey) ||
      uploaderName.length < 2 || uploaderName.length > 120 ||
      Number.isNaN(Date.parse(eventAt)) ||
      !validAttachments(body.attachments, recordId)) {
    return response(origin, { error: "Submission details are invalid" }, 400);
  }

  const attachments = body.attachments;
  const pendingPaths = attachments.map((item) => item.pendingPath);
  const { data: existing } = await supabase
    .from("log_records")
    .select("id")
    .eq("organization_id", ORGANIZATION_ID)
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existing) {
    await supabase.storage.from(BUCKET).remove(pendingPaths);
    return response(origin, { recordId: existing.id, duplicate: true });
  }

  const movedPaths: string[] = [];
  const metadata = [];
  try {
    for (const attachment of attachments) {
      const { data: file, error: downloadError } = await supabase.storage
        .from(BUCKET)
        .download(attachment.pendingPath);
      if (downloadError) throw downloadError;
      const bytes = await file.arrayBuffer();
      if (bytes.byteLength !== attachment.size ||
          (file.type && file.type !== attachment.type) ||
          await sha256(bytes) !== attachment.sha256) {
        throw new Error("Uploaded photo did not match its submitted metadata");
      }

      const extension = allowedTypes.get(attachment.type)!;
      const storagePath = `${ORGANIZATION_ID}/${FACILITY_ID}/${recordId}/${attachment.id}.${extension}`;
      const { error: moveError } = await supabase.storage
        .from(BUCKET)
        .move(attachment.pendingPath, storagePath);
      if (moveError) throw moveError;
      movedPaths.push(storagePath);
      metadata.push({
        id: attachment.id,
        storage_path: storagePath,
        file_name: attachment.name,
        content_type: attachment.type,
        byte_size: attachment.size,
        sha256: attachment.sha256,
        original_of: attachment.originalOf ?? null,
      });
    }

    const { data: committedId, error: commitError } = await supabase.rpc(
      "commit_receiving_documents",
      {
        p_record_id: recordId,
        p_idempotency_key: idempotencyKey,
        p_uploader_name: uploaderName,
        p_event_at: eventAt,
        p_attachments: metadata,
        p_site: site,
      },
    );
    if (commitError) throw commitError;
    if (committedId !== recordId) {
      await supabase.storage.from(BUCKET).remove(movedPaths);
    }
    return response(origin, { recordId: committedId });
  } catch (error) {
    await supabase.storage.from(BUCKET).remove([...pendingPaths, ...movedPaths]);
    console.error(error);
    return response(origin, { error: "The record could not be saved. Please retry." }, 502);
  }
});
