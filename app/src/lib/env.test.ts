import { describe, expect, it } from "vitest";
import {
  hasSupabaseEnv,
  readSupabaseEnv,
  readSupabaseServerEnv,
} from "./env.ts";

describe("Supabase environment", () => {
  it("accepts a URL and publishable key", () => {
    const env = {
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    };

    expect(hasSupabaseEnv(env)).toBe(true);
    expect(readSupabaseEnv(env).success).toBe(true);
  });

  it("rejects missing or malformed values", () => {
    expect(hasSupabaseEnv({})).toBe(false);
    expect(
      hasSupabaseEnv({
        NEXT_PUBLIC_SUPABASE_URL: "not-a-url",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
      }),
    ).toBe(false);
  });

  it("keeps the server secret separate from public configuration", () => {
    const publicEnv = {
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    };

    expect(readSupabaseServerEnv(publicEnv).success).toBe(false);
    expect(
      readSupabaseServerEnv({
        ...publicEnv,
        SUPABASE_SECRET_KEY: "sb_secret_test",
      }).success,
    ).toBe(true);
  });
});
