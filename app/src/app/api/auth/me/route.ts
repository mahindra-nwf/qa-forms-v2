import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;

  if (claimsError || !userId) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const [{ data: profile }, { data: memberships }, { data: regions }] = await Promise.all([
    supabase.from("profiles").select("id, username, display_name, auth_mode, active").single(),
    supabase
      .from("facility_memberships")
      .select("organization_id, facility_id, role, active")
      .eq("user_id", userId),
    supabase
      .from("regions")
      .select("id, organization_id, facility_id, code, name, display_order, active")
      .order("display_order"),
  ]);

  return NextResponse.json({ profile, memberships: memberships ?? [], regions: regions ?? [] });
}
