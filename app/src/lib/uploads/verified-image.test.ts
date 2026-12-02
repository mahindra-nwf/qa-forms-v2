import { describe, expect, it } from "vitest";
import {
  detectImageContentType,
  imageContentTypeMatches,
  sha256Hex,
} from "../../../../supabase/functions/_shared/verified-image";

describe("regulated upload image verification", () => {
  it("detects JPEG and PNG signatures from bytes rather than filenames", () => {
    expect(detectImageContentType(new Uint8Array([0xff, 0xd8, 0xff, 0x00]))).toBe("image/jpeg");
    expect(
      detectImageContentType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe("image/png");
  });

  it("distinguishes HEIC and HEIF compatible brands", () => {
    expect(detectImageContentType(new TextEncoder().encode("....ftypheic"))).toBe("image/heic");
    expect(detectImageContentType(new TextEncoder().encode("....ftypmif1"))).toBe("image/heif");
    expect(detectImageContentType(new TextEncoder().encode("....ftypmif1....heic"))).toBe("image/heic");
    expect(imageContentTypeMatches("image/heif", "image/heic")).toBe(true);
  });

  it("rejects bytes without a supported image signature", () => {
    expect(detectImageContentType(new TextEncoder().encode("not an image"))).toBeNull();
  });

  it("produces a stable lowercase SHA-256 digest", async () => {
    await expect(sha256Hex(new TextEncoder().encode("qa-forms"))).resolves.toBe(
      "dadf31d188d92de287797bd68454909313d77294c0ccf3e6d692fdf4cd7889b7",
    );
  });
});
