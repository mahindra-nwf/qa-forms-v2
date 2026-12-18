import { describe, expect, it } from "vitest";
import { previewUrl } from "@/lib/admin/image-url";

describe("previewUrl", () => {
  it("turns a private signed object URL into a transformed preview URL", () => {
    const result = previewUrl("https://example.supabase.co/storage/v1/object/sign/bucket/file.jpg?token=test");
    expect(result).toContain("/storage/v1/render/image/sign/bucket/file.jpg");
    expect(result).toContain("width=360");
    expect(result).toContain("height=480");
    expect(result).toContain("resize=cover");
  });

  it("leaves non-Supabase URLs unchanged", () => {
    const value = "https://example.com/file.jpg";
    expect(previewUrl(value)).toBe(value);
  });
});
