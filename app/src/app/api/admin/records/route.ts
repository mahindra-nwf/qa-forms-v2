import { NextResponse } from "next/server";
import { z } from "zod";

const adminEnvironmentSchema = z.object({
  ADMIN_RECORDS_URL: z.url(),
  ADMIN_RECORDS_KEY: z.string().min(32),
});

const deleteRequestSchema = z.object({
  recordId: z.string().uuid(),
  attachmentId: z.string().uuid().optional(),
});

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "cache-control": "no-store" } });
}

export async function DELETE(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return jsonError("Cross-site deletion is not allowed", 403);

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return jsonError("Invalid delete request", 400);
  }

  const parsed = deleteRequestSchema.safeParse(input);
  if (!parsed.success) return jsonError("A record ID is required", 400);

  const { recordId, attachmentId } = parsed.data;
  const environment = adminEnvironmentSchema.safeParse(process.env);
  if (!environment.success) return jsonError("Delete service is not configured", 503);

  let response: Response;
  try {
    response = await fetch(environment.data.ADMIN_RECORDS_URL, {
      method: "DELETE",
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        "x-admin-key": environment.data.ADMIN_RECORDS_KEY,
      },
      body: JSON.stringify({ recordId, attachmentId }),
    });
  } catch (error) {
    console.error("Admin deletion request failed", error);
    return jsonError("Delete service is unavailable", 502);
  }

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof body.error === "string" ? body.error : "Delete failed";
    return jsonError(message, response.status);
  }

  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}
