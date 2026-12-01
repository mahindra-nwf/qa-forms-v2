import { z } from "zod";

const supabaseEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

const supabaseServerEnvSchema = supabaseEnvSchema.extend({
  SUPABASE_SECRET_KEY: z.string().min(1),
});

type SupabaseEnvSource = Record<string, string | undefined>;

export function readSupabaseEnv(source: SupabaseEnvSource = process.env) {
  return supabaseEnvSchema.safeParse(source);
}

export function hasSupabaseEnv(source?: SupabaseEnvSource) {
  return readSupabaseEnv(source).success;
}

export function readSupabaseServerEnv(source: SupabaseEnvSource = process.env) {
  return supabaseServerEnvSchema.safeParse(source);
}
