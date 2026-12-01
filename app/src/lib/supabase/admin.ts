import { createClient } from "@supabase/supabase-js";
import { readSupabaseServerEnv } from "@/lib/env";

export function createAdminClient() {
  const env = readSupabaseServerEnv();
  if (!env.success) throw new Error("Supabase server environment is not configured");

  return createClient(
    env.data.NEXT_PUBLIC_SUPABASE_URL,
    env.data.SUPABASE_SECRET_KEY,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    },
  );
}
