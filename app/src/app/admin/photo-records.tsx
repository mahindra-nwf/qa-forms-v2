"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { runDelete } from "@/app/admin/record-actions";
import { buildZip, type ZipEntry } from "@/lib/admin/zip";

export type Site = "DES-MOINES" | "KENT";
export const SITES: { value: Site; label: string }[] = [
  { value: "DES-MOINES", label: "Des Moines" },
  { value: "KENT", label: "Kent" },
];

export type PhotoRecord = {
  id: string;
  eventAt: string;
  when: string;
  who: string;
  site: Site;
  href: string;
  photos: { id: string; thumb: string; full: string; fileName: string; original?: string }[];  // original: raw camera photo of a scanned page
};

// Supabase signed URLs accept ?download=<name> to send the file as an attachment
// (the <a download> attribute is ignored for other domains)
function downloadUrl(url: string, name: string) {
  const next = new URL(url);
  next.searchParams.set("download", name);
  return next.toString();
}

function stampOf(record: PhotoRecord) {
  // plant time (Pacific), e.g. 20261214-1412
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(record.eventAt)).map((part) => [part.type, part.value]));
  return { stamp: `${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}`, date: new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute)) };
}

function fileName(record: PhotoRecord, page: number) {
  const { stamp } = stampOf(record);
  return `receiving-${stamp}-page${page + 1}.jpg`;
}

function downloadPages(record: PhotoRecord) {
  // one click per page, a moment apart, so the browser keeps them all
  record.photos.forEach((photo, page) => {
    window.setTimeout(() => {
      const link = document.createElement("a");
      link.href = downloadUrl(photo.full, fileName(record, page));
      link.rel = "noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
    }, page * 400);
  });
}

/** Fetch every photo of the given records and save them as one zip, all photos side by side (no folders). */
async function exportZip(records: PhotoRecord[], onProgress: (done: number, total: number) => void) {
  const total = records.reduce((sum, record) => sum + record.photos.length, 0);
  const entries: ZipEntry[] = [];
  const safe = (value: string) => value.replace(/[\\/:*?"<>|]+/g, " ").trim() || "unknown";
  const used = new Set<string>();
  let done = 0;
  for (const record of records) {
    const { stamp, date } = stampOf(record);
    // e.g. "20261214-1412 Obed page1.jpg"; a second delivery with the same time and name gets " (2)"
    let base = `${stamp} ${safe(record.who)}`;
    for (let n = 2; used.has(base); n++) base = `${stamp} ${safe(record.who)} (${n})`;
    used.add(base);
    for (let page = 0; page < record.photos.length; page++) {
      const response = await fetch(record.photos[page].full);
      if (!response.ok) throw new Error("expired");
      entries.push({ name: `${base} page${page + 1}.jpg`, data: new Uint8Array(await response.arrayBuffer()), date });
      onProgress(++done, total);
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(buildZip(entries));
  const site = SITES.find((item) => item.value === records[0]?.site)?.label ?? "";
  link.download = `receiving-documents-${site ? site.toLowerCase().replace(/ /g, "-") + "-" : ""}${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

function readSavedSite(): Site | null {
  try {
    const saved = localStorage.getItem("admin-site");
    return saved === "KENT" || saved === "DES-MOINES" ? saved : null;
  } catch {
    return null;
  }
}

const RANGES = [
  { value: 0, label: "All dates" },
  { value: 1, label: "Last 24 hours" },
  { value: 7, label: "Last 7 days" },
  { value: 30, label: "Last 30 days" },
];

/** Receiving-style photo logs: one card per delivery, page thumbnails, and a zoomable viewer. */
export function PhotoRecords({ records, returnTo }: { records: PhotoRecord[]; returnTo: string }) {
  // the plant picked last time on this computer (read after hydration; the server always renders Des Moines)
  const savedSite = useSyncExternalStore(() => () => {}, readSavedSite, () => null);
  const [picked, setPicked] = useState<Site | null>(null);
  const site: Site = picked ?? savedSite ?? "DES-MOINES";
  const [days, setDays] = useState(0);
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<string | null>(null);
  const [open, setOpen] = useState<{ record: number; page: number } | null>(null);
  const [now] = useState(() => Date.now());
  const [exporting, setExporting] = useState<string | null>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records
      .map((record, index) => ({ record, index }))
      .filter(({ record }) => record.site === site)
      .filter(({ record }) => !days || now - Date.parse(record.eventAt) <= days * 864e5)
      .filter(({ record }) => !q || record.who.toLowerCase().includes(q));
  }, [records, site, days, query, now]);

  const pickSite = (value: Site) => {
    setPicked(value);
    setOpen(null);
    try { localStorage.setItem("admin-site", value); } catch {}
  };

  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent) => { if (!(event.target as Element).closest(".photo-menu")) setMenu(null); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menu]);

  const pages = shown.reduce((sum, item) => sum + item.record.photos.length, 0);

  return (
    <>
      <div className="site-toggle" role="radiogroup" aria-label="Plant">
        {SITES.map((item) => (
          <button key={item.value} type="button" role="radio" aria-checked={site === item.value} className={site === item.value ? "on" : ""} onClick={() => pickSite(item.value)}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="photo-toolbar">
        <select value={days} onChange={(event) => setDays(Number(event.target.value))} aria-label="Date range">
          {RANGES.map((range) => <option key={range.value} value={range.value}>{range.label}</option>)}
        </select>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search uploader" aria-label="Search uploader" />
        <span className="photo-count">{shown.length} {shown.length === 1 ? "delivery" : "deliveries"} · {pages} {pages === 1 ? "page" : "pages"}</span>
        <button
          type="button"
          className="photo-export"
          disabled={!pages || exporting !== null}
          onClick={async () => {
            setExporting("Starting…");
            try {
              await exportZip(shown.map((item) => item.record), (done, total) => setExporting(`Downloading ${done} of ${total}…`));
            } catch {
              window.alert("Some photos could not be downloaded. The photo links expire after about 10 minutes: reload the page and try again.");
            } finally {
              setExporting(null);
            }
          }}
        >
          {exporting ?? `Export all (${pages}) as zip`}
        </button>
      </div>

      <div className="photo-grid">
        {shown.map(({ record, index }) => (
          <section className="photo-card" key={record.id}>
            <div className="photo-card-head">
              <div>
                <strong>{record.when}</strong>
                <small>Uploaded by {record.who || "—"} · {record.photos.length} {record.photos.length === 1 ? "page" : "pages"}</small>
              </div>
              <div className="photo-menu">
                <button type="button" className="photo-menu-button" aria-label="More actions" aria-expanded={menu === record.id} onClick={() => setMenu(menu === record.id ? null : record.id)}>⋯</button>
                {menu === record.id && (
                  <div className="photo-menu-pop" role="menu">
                    <button role="menuitem" type="button" onClick={() => { setMenu(null); downloadPages(record); }}>{record.photos.length > 1 ? `Download all ${record.photos.length} pages` : "Download page"}</button>
                    <Link role="menuitem" href={record.href}>Open record details</Link>
                    <button role="menuitem" type="button" className="danger" onClick={() => runDelete({ recordId: record.id }, "Delete this entire record and all of its images? This cannot be undone.", returnTo)}>Delete record…</button>
                  </div>
                )}
              </div>
            </div>
            <div className="photo-pages">
              {record.photos.map((photo, page) => (
                <button type="button" className="photo-page" key={photo.id} onClick={() => setOpen({ record: index, page })} aria-label={`Open page ${page + 1}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- signed private URLs expire before the image optimizer cache */}
                  <img src={photo.thumb} alt="" loading="lazy" decoding="async" />
                  <span>Page {page + 1}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {!shown.length && (records.some((record) => record.site === site)
          ? <div className="notice"><h2>No records in this range</h2><p>Try a wider date range or clear the search.</p></div>
          : <div className="notice"><h2>No deliveries from {SITES.find((item) => item.value === site)?.label} yet</h2><p>Deliveries photographed at this plant will appear here.</p></div>)}
      </div>

      {open && <PhotoViewer record={records[open.record]} page={open.page} onPage={(page) => setOpen({ ...open, page })} onClose={() => setOpen(null)} returnTo={returnTo} />}
    </>
  );
}

function PhotoViewer({ record, page, onPage, onClose, returnTo }: { record: PhotoRecord; page: number; onPage: (page: number) => void; onClose: () => void; returnTo: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0, rot: 0 });
  const [dragging, setDragging] = useState(false);
  const [raw, setRaw] = useState(false);  // scanned pages: show the raw camera photo instead of the cropped page
  const drag = useRef<{ x: number; y: number } | null>(null);
  const photo = record.photos[page];
  const last = record.photos.length - 1;
  const showRaw = raw && !!photo.original;
  const shown = showRaw ? photo.original! : photo.full;

  const go = useCallback((next: number) => { onPage(Math.max(0, Math.min(last, next))); setView({ zoom: 1, x: 0, y: 0, rot: 0 }); setRaw(false); }, [last, onPage]);

  // zoom by factor k, keeping the point under (cx, cy) still; defaults to the middle of the photo area
  const zoomBy = useCallback((k: number, cx?: number, cy?: number) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    setView((current) => {
      const zoom = Math.min(6, Math.max(1, current.zoom * k));
      if (zoom === 1) return { ...current, zoom: 1, x: 0, y: 0 };
      const factor = zoom / current.zoom;
      const ox = (cx ?? box.left + box.width / 2) - (box.left + box.width / 2) - current.x;
      const oy = (cy ?? box.top + box.height / 2) - (box.top + box.height / 2) - current.y;
      return { ...current, zoom, x: current.x - ox * (factor - 1), y: current.y - oy * (factor - 1) };
    });
  }, []);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (event: WheelEvent) => { event.preventDefault(); zoomBy(Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomBy]);

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowLeft") go(page - 1);
      else if (event.key === "ArrowRight") go(page + 1);
      else if (event.key === "+" || event.key === "=") zoomBy(1.25);
      else if (event.key === "-") zoomBy(1 / 1.25);
      else if (event.key === "0") setView((current) => ({ ...current, zoom: 1, x: 0, y: 0 }));
    };
    document.addEventListener("keydown", keys);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", keys); document.body.style.overflow = ""; };
  }, [go, onClose, page, zoomBy]);

  return (
    <div className="photo-viewer" role="dialog" aria-modal="true" aria-label={`Page ${page + 1} of ${record.photos.length}`}>
      <div className="photo-viewer-bar">
        <span className="photo-viewer-title"><strong>Page {page + 1} of {record.photos.length}{showRaw ? " · raw photo" : ""}</strong><small>{record.when} · {record.who}</small></span>
        <span className="photo-viewer-tools">
          <span className="photo-zoom">
            <button type="button" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out">−</button>
            <button type="button" onClick={() => setView((current) => ({ ...current, zoom: 1, x: 0, y: 0 }))} title="Fit to screen">{Math.round(view.zoom * 100)}%</button>
            <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</button>
          </span>
          <button type="button" onClick={() => setView((current) => ({ ...current, rot: (current.rot + 90) % 360 }))}>Rotate ⟳</button>
          {photo.original && <button type="button" aria-pressed={showRaw} onClick={() => { setRaw((current) => !current); setView({ zoom: 1, x: 0, y: 0, rot: 0 }); }}>{showRaw ? "View cropped page" : "View raw photo"}</button>}
          <a href={shown} target="_blank" rel="noreferrer">Open original</a>
          <a href={downloadUrl(shown, showRaw ? fileName(record, page).replace(/(\.[a-z0-9]+)?$/i, "-raw$1") : fileName(record, page))} rel="noreferrer">Download</a>
          <button type="button" className="danger" onClick={() => runDelete({ recordId: record.id, attachmentId: photo.id }, `Delete page ${page + 1} (${photo.fileName})? This cannot be undone.`, returnTo)}>Delete page…</button>
          <button type="button" onClick={onClose}>Close ✕</button>
        </span>
      </div>
      <div
        ref={stage}
        className={`photo-stage${view.zoom > 1 ? " zoomed" : ""}${dragging ? " dragging" : ""}`}
        onDoubleClick={(event) => (view.zoom > 1 ? setView((current) => ({ ...current, zoom: 1, x: 0, y: 0 })) : zoomBy(2.5, event.clientX, event.clientY))}
        onPointerDown={(event) => { if (view.zoom <= 1 || (event.target as Element).closest("button")) return; drag.current = { x: event.clientX - view.x, y: event.clientY - view.y }; event.currentTarget.setPointerCapture(event.pointerId); setDragging(true); }}
        onPointerMove={(event) => { const start = drag.current; if (start) setView((current) => ({ ...current, x: event.clientX - start.x, y: event.clientY - start.y })); }}
        onPointerUp={() => { drag.current = null; setDragging(false); }}
        onPointerCancel={() => { drag.current = null; setDragging(false); }}
      >
        {page > 0 && <button type="button" className="photo-nav prev" onClick={() => go(page - 1)} aria-label="Previous page">‹</button>}
        {/* eslint-disable-next-line @next/next/no-img-element -- signed private URLs expire before the image optimizer cache */}
        <img src={shown} alt={showRaw ? `Page ${page + 1}, raw photo` : `Page ${page + 1}`} draggable={false} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom}) rotate(${view.rot}deg)`, transition: dragging ? "none" : undefined }} />
        {page < last && <button type="button" className="photo-nav next" onClick={() => go(page + 1)} aria-label="Next page">›</button>}
      </div>
      <div className="photo-strip">
        {record.photos.map((item, index) => (
          <button type="button" key={item.id} className={index === page ? "on" : ""} onClick={() => go(index)} aria-label={`Page ${index + 1}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- signed private URLs expire before the image optimizer cache */}
            <img src={item.thumb} alt="" />
          </button>
        ))}
      </div>
    </div>
  );
}
