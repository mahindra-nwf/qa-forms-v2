import { NextResponse } from "next/server";
import { operatorEmail, operatorLoginSchema } from "@/lib/auth/credentials";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const invalidLogin = () =>
  NextResponse.json({ error: "Invalid username or PIN" }, { status: 401 });

export async function POST(request: Request) {
  const input = operatorLoginSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return invalidLogin();

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: "Authentication service unavailable" }, { status: 503 });
  }

  const { data: loginState } = await admin
    .from("operator_login_states")
    .select("locked_until")
    .eq("username", input.data.username)
    .maybeSingle();

  if (loginState?.locked_until && new Date(loginState.locked_until) > new Date()) {
    return NextResponse.json(
      { error: "Too many attempts. Try again later" },
      { status: 429, headers: { "Retry-After": "900" } },
    );
  }

  const supabase = await createClient();
  const { data: signIn, error: signInError } = await supabase.auth.signInWithPassword({
    email: operatorEmail(input.data.username),
    password: input.data.pin,
  });

  if (signInError || !signIn.user) {
    await admin.rpc("record_operator_login_failure", { p_username: input.data.username });
    return invalidLogin();
  }

  const [{ data: profile }, { data: memberships }] = await Promise.all([
    supabase
      .from("profiles")
      .select("display_name, auth_mode, active")
      .eq("id", signIn.user.id)
      .maybeSingle(),
    supabase
      .from("facility_memberships")
      .select("facility_id, role, active")
      .eq("user_id", signIn.user.id),
  ]);

  const operatorMemberships = memberships?.filter(
    (membership) => membership.active && membership.role === "operator",
  );

  if (
    !profile?.active ||
    profile.auth_mode !== "operator_pin" ||
    !operatorMemberships?.length
  ) {
    await supabase.auth.signOut();
    await admin.rpc("record_operator_login_failure", { p_username: input.data.username });
    return invalidLogin();
  }

  await admin.rpc("clear_operator_login_failures", { p_username: input.data.username });

  return NextResponse.json({
    userId: signIn.user.id,
    displayName: profile.display_name,
    facilities: operatorMemberships.map((membership) => membership.facility_id),
  });
}
