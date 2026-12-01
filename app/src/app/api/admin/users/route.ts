import { NextResponse } from "next/server";
import { createUserSchema, operatorEmail } from "@/lib/auth/credentials";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const input = createUserSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return NextResponse.json({ error: "Invalid user details" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const actorId = claims?.claims.sub;

  if (claimsError || !actorId || claims.claims.aal !== "aal2") {
    return NextResponse.json({ error: "Administrator MFA is required" }, { status: 403 });
  }

  const { data: actorMembership } = await supabase
    .from("facility_memberships")
    .select("role, active")
    .eq("facility_id", input.data.facilityId)
    .eq("user_id", actorId)
    .maybeSingle();

  if (!actorMembership?.active || actorMembership.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required" }, { status: 403 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: "User service unavailable" }, { status: 503 });
  }

  const isOperator = input.data.role === "operator";
  const email = isOperator
    ? operatorEmail(input.data.username!)
    : input.data.email!;

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password: input.data.credential,
    email_confirm: true,
    app_metadata: { account_type: isOperator ? "operator" : "staff" },
  });

  if (createError || !created.user) {
    return NextResponse.json({ error: "User could not be created" }, { status: 409 });
  }

  const { error: provisionError } = await admin.rpc("provision_user_membership", {
    p_user_id: created.user.id,
    p_display_name: input.data.displayName,
    p_username: input.data.username ?? null,
    p_auth_mode: isOperator ? "operator_pin" : "email_password",
    p_facility_id: input.data.facilityId,
    p_role: input.data.role,
    p_region_ids: input.data.regionIds,
  });

  if (provisionError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return NextResponse.json({ error: "User access could not be created" }, { status: 500 });
  }

  return NextResponse.json({ userId: created.user.id }, { status: 201 });
}
