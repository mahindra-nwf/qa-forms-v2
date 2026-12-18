import { describe, expect, it } from "vitest";
import { extractImageUrls } from "@/lib/admin/thumbnail-source";

describe("extractImageUrls", () => {
  it("normalizes escaped signed URLs, removes duplicates, and limits the preview set", () => {
    const first = "https:\\/\\/example.supabase.co\\/storage\\/v1\\/object\\/sign\\/bucket\\/one.jpg?token=one";
    const second = "https://example.supabase.co/storage/v1/object/sign/bucket/two.jpg?token=two";
    const html = `${first} ${first} ${second}`;

    expect(extractImageUrls(html)).toEqual([
      "https://example.supabase.co/storage/v1/object/sign/bucket/one.jpg?token=one",
      second,
    ]);
  });
});
