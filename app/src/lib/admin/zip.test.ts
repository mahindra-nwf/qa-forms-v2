import { describe, expect, it } from "vitest";
import { buildZip, crc32 } from "./zip";

describe("zip", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("writes a stored zip with one central entry per file", async () => {
    const zip = buildZip([
      { name: "a/page1.jpg", data: new Uint8Array([1, 2, 3]), date: new Date(2026, 11, 14, 14, 12) },
      { name: "b/page1.jpg", data: new Uint8Array([4, 5]), date: new Date(2026, 11, 14, 14, 12) },
    ]);
    const bytes = new DataView(await zip.arrayBuffer());
    expect(bytes.getUint32(0, true)).toBe(0x04034b50);
    const end = bytes.byteLength - 22;
    expect(bytes.getUint32(end, true)).toBe(0x06054b50);
    expect(bytes.getUint16(end + 10, true)).toBe(2);
    // central directory starts right after the two local entries
    expect(bytes.getUint32(end + 16, true)).toBe(30 + 11 + 3 + 30 + 11 + 2);
  });
});
