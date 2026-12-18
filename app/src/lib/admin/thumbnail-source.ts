export function extractImageUrls(html: string) {
  const normalized = html.replaceAll("\\/", "/").replaceAll("\\u0026", "&");
  const matches = normalized.match(/https:\/\/[^"\\\s]+\/storage\/v1\/object\/sign\/[^"\\\s]+/g) ?? [];
  return [...new Set(matches.map((value) => value.replaceAll("&amp;", "&")))].slice(0, 24);
}
