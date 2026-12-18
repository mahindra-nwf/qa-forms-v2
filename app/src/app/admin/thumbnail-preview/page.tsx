import Link from "next/link";
import { connection } from "next/server";
import { previewUrl } from "@/lib/admin/image-url";
import { extractImageUrls } from "@/lib/admin/thumbnail-source";

export const instant = false;

const LIVE_LIST_URL = "https://qa-forms-admin.vercel.app/admin/RECEIVING-SHIPPING/receiving-documents";

export default async function ThumbnailPreviewPage() {
  await connection();

  if (process.env.NODE_ENV !== "development") {
    return <main className="centered"><div className="notice"><h1>Local preview only</h1><p>This page is available during local development.</p></div></main>;
  }

  let imageUrls: string[] = [];
  let error = "";
  try {
    const response = await fetch(LIVE_LIST_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`Source page returned ${response.status}`);
    imageUrls = extractImageUrls(await response.text());
  } catch {
    error = "The live testing page could not be read. Start the internet connection and refresh this page.";
  }

  return (
    <main className="shell thumbnail-preview-page">
      <nav className="crumbs" aria-label="Breadcrumb"><Link href="/admin">Recorded forms</Link><span>/</span><span>Local thumbnail preview</span></nav>
      <div className="pagehead">
        <div><h1>Local thumbnail preview</h1><p>Original images stay unchanged. Click any preview to open the full-resolution source.</p></div>
      </div>
      {error ? <div className="notice error"><h2>Preview unavailable</h2><p>{error}</p></div> : (
        <div className="thumbnail-preview-grid" aria-label="Optimized image previews">
          {imageUrls.map((url, index) => (
            <a className="thumbnail-preview-card" href={url} target="_blank" rel="noreferrer" key={url}>
              {/* eslint-disable-next-line @next/next/no-img-element -- this page intentionally tests direct Supabase transformed URLs */}
              <img src={previewUrl(url) ?? url} alt={`Document preview ${index + 1}`} loading="lazy" decoding="async" />
              <span>Preview {index + 1}</span>
            </a>
          ))}
          {!imageUrls.length && <div className="notice"><h2>No images found</h2><p>Refresh after the source page has loaded attachments.</p></div>}
        </div>
      )}
    </main>
  );
}
