export function previewUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    const signedObjectPath = "/storage/v1/object/sign/";
    if (!url.pathname.includes(signedObjectPath)) return value;
    url.pathname = url.pathname.replace(
      signedObjectPath,
      "/storage/v1/render/image/sign/",
    );
    url.searchParams.set("width", "360");
    url.searchParams.set("height", "480");
    url.searchParams.set("resize", "cover");
    url.searchParams.set("quality", "70");
    return url.toString();
  } catch {
    return value;
  }
}
