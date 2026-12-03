import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import {
  parseRegulatedDraftReadRequest,
  parseRegulatedDraftRequest,
} from "../_shared/regulated-draft-request.ts";

const allowedOrigins = new Set([
  "https://nwf-qa-forms.vercel.app",
  "https://qa-forms-khaki.vercel.app",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
]);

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
  return createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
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

function databaseError(origin: string, error: { code?: string; message?: string }) {
  console.error(error);
  if (error.code === "42501") return response(origin, { error: "You cannot save this draft" }, 403);
  if (error.code === "P0002" || error.code === "23503") return response(origin, { error: "The draft form was not found" }, 404);
  if (error.code === "40001") return response(origin, { error: "This draft changed on another device. Reload it before saving again." }, 409);
  if (error.code === "55000") return response(origin, { error: "This record is no longer a draft" }, 409);
  if (error.code === "22023" || error.code === "23514") return response(origin, { error: "The draft data does not match this form" }, 400);
  return response(origin, { error: "The draft could not be saved" }, 500);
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
  if (request.method !== "POST") return response(origin, { error: "Method not allowed" }, 405);

  const client = serviceClient();
  if (!client) return response(origin, { error: "Draft service is not configured" }, 503);
  const actorUserId = await authenticatedUserId(client, request);
  if (!actorUserId) return response(origin, { error: "Authentication is required" }, 401);

  let requestBody: unknown;
  try {
    requestBody = await request.json();
  } catch {
    return response(origin, { error: "Request must be valid JSON" }, 400);
  }
  const draftRequest = parseRegulatedDraftRequest(requestBody);
  const readRequest = parseRegulatedDraftReadRequest(requestBody);
  if (!draftRequest && !readRequest) {
    return response(origin, { error: "Draft details are invalid" }, 400);
  }
  const facilityId = (draftRequest ?? readRequest)!.facilityId;

  const membership = await client
    .from("facility_memberships")
    .select("organization_id,facility_id")
    .eq("facility_id", facilityId)
    .eq("user_id", actorUserId)
    .eq("active", true)
    .in("role", ["operator", "qa", "admin"])
    .maybeSingle<{ organization_id: string; facility_id: string }>();
  if (membership.error) return databaseError(origin, membership.error);
  if (!membership.data) return response(origin, { error: "You do not have access to this facility" }, 403);

  if (readRequest?.action === "list-drafts") {
    const result = await client
      .from("record_workflows")
      .select("id,region_id,form_template_id,form_version_id,event_at,draft_revision,updated_at")
      .eq("organization_id", membership.data.organization_id)
      .eq("facility_id", membership.data.facility_id)
      .eq("created_by_user_id", actorUserId)
      .eq("status", "draft")
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(101);
    if (result.error) return databaseError(origin, result.error);

    const resultRows = result.data ?? [];
    const rows = resultRows.slice(0, 100);
    const regionIds = [...new Set(rows.map((row) => row.region_id))];
    const templateIds = [...new Set(rows.map((row) => row.form_template_id))];
    const [regions, templates] = await Promise.all([
      regionIds.length
        ? client.from("regions").select("id,code,name").in("id", regionIds)
        : Promise.resolve({ data: [], error: null }),
      templateIds.length
        ? client.from("form_templates").select("id,key,name,code,category").in("id", templateIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (regions.error) return databaseError(origin, regions.error);
    if (templates.error) return databaseError(origin, templates.error);
    const regionById = new Map(regions.data.map((region) => [region.id, region]));
    const templateById = new Map(templates.data.map((template) => [template.id, template]));

    return response(origin, {
      drafts: rows.map((row) => ({
        workflowId: row.id,
        draftRevision: row.draft_revision,
        eventAt: row.event_at,
        savedAt: row.updated_at,
        formVersionId: row.form_version_id,
        region: regionById.get(row.region_id) ?? null,
        template: templateById.get(row.form_template_id) ?? null,
      })),
      hasMore: resultRows.length > 100,
    });
  }

  if (readRequest?.action === "get-draft") {
    const workflow = await client
      .from("record_workflows")
      .select("id,region_id,form_template_id,form_version_id,event_at,draft_answers,draft_revision,updated_at")
      .eq("id", readRequest.workflowId)
      .eq("organization_id", membership.data.organization_id)
      .eq("facility_id", membership.data.facility_id)
      .eq("created_by_user_id", actorUserId)
      .eq("status", "draft")
      .maybeSingle();
    if (workflow.error) return databaseError(origin, workflow.error);
    if (!workflow.data) return response(origin, { error: "The draft was not found" }, 404);

    const [region, template, version] = await Promise.all([
      client.from("regions").select("code,name").eq("id", workflow.data.region_id).single(),
      client.from("form_templates").select("key,name,code,category").eq("id", workflow.data.form_template_id).single(),
      client.from("form_versions").select("id,version,definition").eq("id", workflow.data.form_version_id).single(),
    ]);
    if (region.error) return databaseError(origin, region.error);
    if (template.error) return databaseError(origin, template.error);
    if (version.error) return databaseError(origin, version.error);

    return response(origin, {
      workflowId: workflow.data.id,
      draftRevision: workflow.data.draft_revision,
      eventAt: workflow.data.event_at,
      savedAt: workflow.data.updated_at,
      answers: workflow.data.draft_answers,
      region: region.data,
      template: template.data,
      formVersion: version.data,
    });
  }

  const body = draftRequest!;

  let identity: {
    region_id: string;
    form_template_id: string;
    form_version_id: string;
  };

  if (body.workflowId) {
    const workflow = await client
      .from("record_workflows")
      .select("region_id,form_template_id,form_version_id")
      .eq("id", body.workflowId)
      .eq("organization_id", membership.data.organization_id)
      .eq("facility_id", membership.data.facility_id)
      .eq("created_by_user_id", actorUserId)
      .maybeSingle<typeof identity>();
    if (workflow.error) return databaseError(origin, workflow.error);
    if (!workflow.data) return response(origin, { error: "The draft was not found" }, 404);
    identity = workflow.data;
  } else {
    const region = await client
      .from("regions")
      .select("id")
      .eq("organization_id", membership.data.organization_id)
      .eq("facility_id", membership.data.facility_id)
      .eq("code", body.regionCode)
      .eq("active", true)
      .maybeSingle<{ id: string }>();
    if (region.error) return databaseError(origin, region.error);
    if (!region.data) return response(origin, { error: "The region was not found" }, 404);

    const template = await client
      .from("form_templates")
      .select("id")
      .eq("organization_id", membership.data.organization_id)
      .eq("key", body.templateKey)
      .eq("active", true)
      .eq("record_classification", "regulated_record")
      .eq("approval_required", true)
      .eq("submission_identity", "authenticated_user")
      .maybeSingle<{ id: string }>();
    if (template.error) return databaseError(origin, template.error);
    if (!template.data) return response(origin, { error: "The regulated form was not found" }, 404);

    const version = await client
      .from("form_versions")
      .select("id")
      .eq("organization_id", membership.data.organization_id)
      .eq("form_template_id", template.data.id)
      .eq("status", "published")
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string }>();
    if (version.error) return databaseError(origin, version.error);
    if (!version.data) return response(origin, { error: "The published form version was not found" }, 404);

    identity = {
      region_id: region.data.id,
      form_template_id: template.data.id,
      form_version_id: version.data.id,
    };
  }

  const saved = await client.rpc("save_regulated_draft", {
    p_workflow_id: body.workflowId,
    p_organization_id: membership.data.organization_id,
    p_facility_id: membership.data.facility_id,
    p_region_id: identity.region_id,
    p_form_template_id: identity.form_template_id,
    p_form_version_id: identity.form_version_id,
    p_actor_user_id: actorUserId,
    p_event_at: body.eventAt,
    p_answers: body.answers,
    p_expected_draft_revision: body.expectedDraftRevision,
    p_idempotency_key: body.idempotencyKey,
  });
  if (saved.error || !saved.data) return databaseError(origin, saved.error ?? {});

  const workflow = await client
    .from("record_workflows")
    .select("id,draft_revision,status,updated_at")
    .eq("id", saved.data)
    .eq("created_by_user_id", actorUserId)
    .single();
  if (workflow.error) return databaseError(origin, workflow.error);
  return response(origin, {
    workflowId: workflow.data.id,
    draftRevision: workflow.data.draft_revision,
    status: workflow.data.status,
    savedAt: workflow.data.updated_at,
  });
});
