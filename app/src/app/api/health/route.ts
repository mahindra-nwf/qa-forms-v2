import { NextResponse } from "next/server";
import { readSupabaseEnv } from "@/lib/env";

export async function GET() {
  const env = readSupabaseEnv();
  if (!env.success) {
    return NextResponse.json(
      { status: "unconfigured", supabase: false },
      { status: 503 },
    );
  }

  try {
    const response = await fetch(
      new URL("/auth/v1/health", env.data.NEXT_PUBLIC_SUPABASE_URL),
      {
        cache: "no-store",
        headers: {
          apikey: env.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        },
      },
    );

    return NextResponse.json(
      { status: response.ok ? "ok" : "unavailable", supabase: response.ok },
      { status: response.ok ? 200 : 503 },
    );
  } catch {
    return NextResponse.json(
      { status: "unavailable", supabase: false },
      { status: 503 },
    );
  }
}
