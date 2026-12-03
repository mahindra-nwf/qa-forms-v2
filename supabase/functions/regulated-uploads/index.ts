import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import {
  detectImageContentType,
  imageContentTypeMatches,
  sha256Hex,
  supportedImageTypes,
} from "../_shared/verified-image.ts";

const BUCKET = "qa-record-attachments";
const MAX_BYTES = 6 * 1024 * 1024;
const allowedOrigins = new Set([
  "https://nwf-qa-forms.vercel.app",
  "https://qa-forms-khaki.vercel.app",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
]);
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const hashPattern = /^[0-9a-f]{64}$/;

type Reservation = {
  id: string;
  workflow_id: string;
  pending_path: string;
  final_path: string;
  file_name: string;
  content_type: string;
  byte_size: number;
  client_sha256: string;
  status: "reserved" | "verified" | "attached" | "expired";
  reserved_by_user_id: string;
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

function serviceClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const modernKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const secret = modernKeys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !secret) return null;
  return {
    client: createClient(url, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
    publicUrl: url.includes("kong:8000") ? "http://127.0.0.1:56421" : url,
    url,
  };
}

async function authenticatedUserId(
  client: ReturnType<typeof createClient>,
  request: Request,
) {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.toLowerCase().startsWith("bearer ")) return null;
  const token = authorization.slice(7).trim();
  if (!token) return null;
  const { data, error } = await client.auth.getUser(token);
  return error ? null : data.user?.id ?? null;
}

function validReserveBody(body: Record<string, unknown>) {
  const fieldPath = String(body.fieldPath ?? body.fieldId ?? "");
  return uuidPattern.test(String(body.workflowId ?? "")) &&
    uuidPattern.test(String(body.idempotencyKey ?? "")) &&
    /^[a-z][a-zA-Z0-9]*(\.[0-9]+\.[a-z][a-zA-Z0-9]*)?$/.test(fieldPath) &&
    ["paper_log", "form_field", "supporting"].includes(String(body.purpose ?? "")) &&
    typeof body.fileName === "string" && body.fileName.trim().length >= 1 && body.fileName.length <= 180 &&
    typeof body.contentType === "string" && supportedImageTypes.has(body.contentType) &&
    Number.isInteger(body.byteSize) && Number(body.byteSize) >= 1 && Number(body.byteSize) <= MAX_BYTES &&
    typeof body.sha256 === "string" && hashPattern.test(body.sha256);
}

async function downloadReservation(
  client: ReturnType<typeof createClient>,
  reservation: Reservation,
) {
  const pending = await client.storage.from(BUCKET).download(reservation.pending_path);
  if (!pending.error) return { file: pending.data, alreadyMoved: false };
  const final = await client.storage.from(BUCKET).download(reservation.final_path);
  if (final.error) throw pending.error;
  return { file: final.data, alreadyMoved: true };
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
        "Access-Control-Allow-Headers": "authorization, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin",
      },
    });
  }
  if (request.method !== "POST") {
    return response(origin, { error: "Method not allowed" }, 405);
  }

  const service = serviceClient();
  if (!service) return response(origin, { error: "Upload service is not configured" }, 503);
  const actorUserId = await authenticatedUserId(service.client, request);
  if (!actorUserId) return response(origin, { error: "Authentication is required" }, 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return response(origin, { error: "Request must be valid JSON" }, 400);
  }

  if (body.action === "reserve") {
    if (!validReserveBody(body)) {
      return response(origin, { error: "Upload details are invalid" }, 400);
    }
    const fieldPath = String(body.fieldPath ?? body.fieldId);
    const { data, error } = await service.client.rpc("reserve_regulated_upload", {
      p_workflow_id: body.workflowId,
      p_actor_user_id: actorUserId,
      p_field_id: fieldPath,
      p_purpose: body.purpose,
      p_file_name: body.fileName.trim(),
      p_content_type: body.contentType,
      p_byte_size: body.byteSize,
      p_client_sha256: body.sha256,
      p_idempotency_key: body.idempotencyKey,
    });
    const reservation = data?.[0];
    if (error || !reservation) {
      console.error(error);
      const forbidden = error?.code === "42501";
      return response(origin, { error: forbidden ? "You cannot upload evidence for this record" : "Could not reserve the upload" }, forbidden ? 403 : 409);
    }
    const signed = await service.client.storage
      .from(BUCKET)
      .createSignedUploadUrl(reservation.pending_path, { upsert: false });
    if (signed.error) {
      console.error(signed.error);
      return response(origin, { error: "Could not prepare the private upload" }, 502);
    }
    const uploadUrl = new URL(signed.data.signedUrl, service.publicUrl).toString()
      .replace(service.url, service.publicUrl);
    return response(origin, {
      uploadId: reservation.upload_id,
      uploadUrl,
      expiresAt: reservation.expires_at,
    });
  }

  if (body.action !== "verify" || !uuidPattern.test(String(body.uploadId ?? ""))) {
    return response(origin, { error: "Unknown or invalid upload action" }, 400);
  }

  const { data, error } = await service.client
    .from("regulated_upload_reservations")
    .select("id,workflow_id,pending_path,final_path,file_name,content_type,byte_size,client_sha256,status,reserved_by_user_id")
    .eq("id", body.uploadId)
    .maybeSingle<Reservation>();
  if (error || !data) return response(origin, { error: "Upload reservation was not found" }, 404);
  if (data.reserved_by_user_id !== actorUserId) {
    return response(origin, { error: "You cannot verify this upload" }, 403);
  }
  if (data.status === "verified" || data.status === "attached") {
    return response(origin, { uploadId: data.id, verified: true });
  }
  if (data.status !== "reserved") {
    return response(origin, { error: "Upload reservation is no longer active" }, 409);
  }

  try {
    const { file, alreadyMoved } = await downloadReservation(service.client, data);
    const bytes = await file.arrayBuffer();
    const detectedType = detectImageContentType(bytes);
    const verifiedHash = await sha256Hex(bytes);
    if (
      bytes.byteLength !== data.byte_size ||
      !imageContentTypeMatches(detectedType, data.content_type) ||
      verifiedHash !== data.client_sha256
    ) {
      return response(origin, { error: "Uploaded image does not match its reservation" }, 422);
    }

    if (!alreadyMoved) {
      const moved = await service.client.storage
        .from(BUCKET)
        .move(data.pending_path, data.final_path);
      if (moved.error) {
        const final = await service.client.storage.from(BUCKET).download(data.final_path);
        if (final.error || await sha256Hex(await final.data.arrayBuffer()) !== verifiedHash) {
          throw moved.error;
        }
      }
    }

    const verified = await service.client.rpc("verify_regulated_upload", {
      p_upload_id: data.id,
      p_actual_content_type: data.content_type,
      p_actual_byte_size: bytes.byteLength,
      p_actual_sha256: verifiedHash,
    });
    if (verified.error) throw verified.error;
    return response(origin, { uploadId: data.id, verified: true });
  } catch (uploadError) {
    console.error(uploadError);
    return response(origin, { error: "The uploaded image could not be verified" }, 502);
  }
});
