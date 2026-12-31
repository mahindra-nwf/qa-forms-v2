# Project change log

Newest entries first. Every entry records what changed, why, affected files or schema, and verification that was actually performed.

## 2026-12-31 — Scanner notices hand shake and photos that are mostly dark

**Owner request:** A badly shaken photo of a computer screen was accepted as "Looks good"; fix it.

**Cause:** The blur check (Laplacian variance) counts sharp edges in any direction. Hand shake smears one direction and leaves crisp streaks, so it passed. Nothing checked whether a crop with hand-set corners looks like paper.

**Change** (`public/marker-crop.js`, texts in `public/index.html`): the blur check also measures sharpness along 8 directions and uses the weakest (`SHAKE_MIN` 150). A picture whose middle grey is under 100 (`PAPER_GREY`) gets a new warning that most of it is dark and it doesn't look like a paper page. Both only suggest a retake; "Save anyway" stays. The blur message now says to hold the iPad still, instead of "before it captures". The laptop's old test pages keep the old check.

**Verification:** Built app in the browser. 76 real photos: the same one blurry page is flagged as before, none gets the new dark warning. 19 of them with shake added in software (1.3% of the photo's long side, three directions): 19 flagged, 12 with the old check. A drawn computer-screen picture with shake: both warnings, in English and Spanish; a sharp page still says "Looks good". The owner's original photo was not available, and this was not tried on the iPad.

## 2026-12-31 — Version label (v2.1) in the top-left corner

**Owner request:** Show v2.1 in the top-left corner of the screen.

**Change:** The app header (`public/index.html`) starts with "v2.1", before the app name, on every screen that shows the header. It also tells whether an iPad has loaded the newest version. The number is plain text and is raised by hand with a release.

**Verification:** Built app in the browser: home, a region, and Receiving Documents in English and Spanish at iPad portrait size, and a region at iPad landscape and phone width. The header keeps its height. Not tried on the iPad.

## 2026-12-31 — Scan screens say "page corners" instead of "magnets"

**Owner request:** Do not mention magnets; say corners of the page instead.

**Change:** Text only, in English and Spanish (`public/index.html`, `public/marker-crop.js`, `public/scan-test.html`): "Page corners not found", "Found 2 page corners", and the matching instructions and retake reasons. Reopening the corner screen from "Adjust corners" is now titled "Adjust corners". How the page is found has not changed: the magnets still work as before, and code comments and internal names still call them magnets.

**Verification:** Built app in the browser: every scan screen with 4, 2, 1 and 0 magnets in the photo and with a blank photo, in both languages; the word appears on none of them. Not tried on the iPad.

## 2026-12-31 — Scanner library hosted with the app

**Owner request:** Host the scanner's OpenCV file in the app, so scanning does not depend on OpenCV's website.

**Change:**
- `public/opencv-4.10.0.js` (new, 10.4 MB, about 3.4 MB compressed): the unmodified OpenCV.js 4.10.0 from `docs.opencv.org`, SHA-256 `e9aa95159522347410aba2321a72b19a71764de737b29030a341439ab60ea724`, with its Apache 2.0 license next to it. `.gitattributes` keeps it byte for byte.
- `public/marker-crop.js`: loads that file, and OpenCV's website only if it fails.
- `vercel.json`: the file is cached for a year without re-checking. Its name carries the version, so a new version needs a new file name (also in `marker-crop.js` and `build-static.js`).
- `build-static.js`: copies the file and its license into the build.

**Verification:** Built app in the browser, nothing saved or sent: a 4-magnet and a no-magnet photo with OpenCV's website blocked, the app's file missing (backup used, same page size), and both down ("Use photo without cropping" offered). The scan test page loads the app's file too. Not tried on the iPad.

## 2026-12-31 — Open camera uses the page scanner

**Owner request:** Give Open camera the auto-crop scan logic, without breaking the old camera button on iPads that have not been reloaded.

**Change (`public/index.html`, frontend only):**
- Receiving Documents "Open camera" now runs the scanner: crop by magnets, or corners set by hand with 0–2 magnets, turned upright, checked, cleaned page and raw photo both kept. The separate "Scan with auto-crop camera (test)" button is gone, because it did the same. "Upload from device" is unchanged and does not crop.
- "Use photo without cropping" appears while the scanner loads for the first time and whenever it fails, so a worker never loses a photo the old button would have kept.
- The scan screens say "Scan page" instead of "Scan test · magnet crop", and no longer mention the OCR laptop. The copy to the laptop is still sent in the background when it can be reached.
- No server change. A page opened before this deploy keeps its old Open camera until it is reloaded (by hand, or by the weekly update), and its saves are still accepted.

**Verification:** Built app in the browser at iPad size, with saves answered by a fake server. Open camera with a 4-magnet and a no-magnet photo, the scanner library stalled, failed and crashing, retaking a page, the 10-page limit, a mixed save (2 plain, 2 scanned with their raw photos), and Spanish. The page that was live before this change, served next to it, still took a photo and saved it the old way. Nothing reached the real server. Not tried on the iPad.

## 2026-12-31 — iPads update themselves once a week

**Owner request:** Have the app check for an update every week, or update when someone reloads it.

**Change:** `public/index.html`: a page left open for 7 days reloads itself, which brings the newest version (a manual reload always did). It waits while the form on screen has unsaved work (any tap, entry or photo in it, cleared by a successful save), until nobody has used the iPad for 2 minutes, and until the site answers. It checks every 10 minutes. Pages opened before this change need one manual reload to get it.

**Verification:** Built app in the browser with the clock moved forward and saves answered by a fake server: no reload at 6 days, while offline, just after use, or with a photo in the form; after a save and 5 idle minutes it reloaded and came back to the same form. Not tried on the iPad.

## 2026-12-29 — Extracted information kept on each Receiving Documents record

**Agent:** Claude

**Owner request:** A section in the record details that keeps everything the local document pipeline extracts, so its output is not wasted and documents need not be re-run.

**Change:**
- Migration `20261229200000_attachment_extractions.sql`: `attachment_extractions` (one immutable row per page per pipeline run; no browser access) and the service-only `store_attachment_extraction`, which accepts Receiving Documents pages only and checks the photo's SHA-256. Admin deletion of a record or image removes its rows.
- New Edge Function `attachment-extractions`: write-only, with its own key (function secret `EXTRACTION_KEY_SHA256`). The laptop gets no Supabase key.
- `admin-records`: `GET ?extractionsFor=<record id>` returns the newest result per page. The normal response is unchanged.
- Admin record page: "Extracted information" section per page (summary, review flags, fields, items, full text), labeled as machine-read.
- MCP `get_recorded_form` includes `machineExtracted`, so agents can read a document without opening its image.
- The sender is `tools/push_results.py` in the separate OCR project.

**Verification:** Local only: migration applied; 193 pgTAP checks, database lint, 47 app tests, TypeScript and ESLint pass. End to end on the local stack with 7 real page results on 4 test records: wrong or missing keys and bad input refused, re-sending added no rows, a photo saved on two records reached both, and the page (desktop and 375 px) and MCP showed the results. Test records removed.

**Hosted (owner approved 2026-12-29):** migration applied with `supabase db push` (dry run first, only this file; older hosted migrations carry different timestamps, so it ran from a temporary folder with placeholders for them), `attachment-extractions` and `admin-records` deployed with JWT verification off, and the admin deployed to production. 54 page results on 36 records were uploaded; read back through the live MCP, all 54 equal the pipeline output on the right photo. A read and an unread record page both open. 92 of the 146 stored photos are not read yet; pickup is manual.

## 2026-12-28 — Receiving Documents: page thumbnails no longer overlap

**Owner report:** iPad photo of two scanned pages overlapping on the form, with their labels running into each other.

**Cause:** The form's big layout shows page photos 160 px wide, but each page's slot stayed 120 px, so every page covered part of the one before it.

**Change:** `public/index.html` (CSS only): the slot is as wide as its photo, with a wider gap between pages. "At least one photo is required." now shows only while there is no photo.

**Verification:** Built app in the browser at iPad size with 5 pages (2 scanned, 3 plain): no photo, label or button overlaps another page, in English and Spanish, and the hint hides once a page is in. Nothing was submitted. Not tried on the iPad.

## 2026-12-28 — Corner screen: Retake and Done only

**Owner request:** Rename "Use these corners" to "Done", remove Reset, keep Retake.

**Change:** `public/corner-edit.js`: the button bar is Retake (in the form) and Done ("Listo" in Spanish); Back stays at the top. Text on this screen can no longer be selected, because dragging on the iPad was highlighting the instructions. The two unused Spanish entries are gone from `public/index.html`.

**Verification:** Built app in the browser at iPad size with a no-magnet photo: dragging a corner, Done, Adjust corners and the Spanish labels work, and dragging over the text selects nothing. Nothing was submitted. Not tried on the iPad.

## 2026-12-28 — Scan buttons without emojis

**Owner request:** No camera emojis on the buttons.

**Change:** The scan buttons are plain text: Retake, Next page, Adjust corners, Save, Use these corners (`public/index.html`, `public/corner-edit.js`) and Scan a page (`public/scan-test.html`). The back arrow and the ✓/✗ on the result banner stay.

**Verification:** Built app in the browser with a 2-magnet photo: corner, result and saved screens show no icons on the buttons, in English and Spanish. Nothing was submitted.

## 2026-12-28 — Scan screens in Spanish; "Whole photo" removed

**Owner request:** After taking a picture with the scan (test) button, remove the "Whole photo" button and have the buttons change to Spanish.

**Change:**
- `public/corner-edit.js`: the corner screen no longer has "Whole photo" (also gone from the scan test page, which shares it). Back, Retake, Reset and Use these corners stay.
- `public/index.html`: the Receiving Documents Spanish wording (`ES`, `ES_PATTERNS`) now covers the scan screens: buttons, titles, instructions, retake reasons and the saved screen. They follow the English/Español switch like the rest of the form; `toSpanish` also keeps a leading 📷 ✓ ✗ ✎. The scan test page has no switch and stays English.

**Verification:** Built app in the browser, with a real 4-magnet photo and copies with magnets blanked to 2, 1 and 0: corner, result and saved screens in Spanish, every scanner message translated, and English unchanged after switching back. Nothing was submitted. Not tried on the iPad.

## 2026-12-28 — Receiving Documents: Capture_test button removed

**Owner request:** Remove the Capture_test button.

**Change:** `public/index.html` is back to its version before the button (98ffa21). "Scan with auto-crop camera (test)" is unchanged. The laptop's `/capture` page still exists; nothing in the app links to it.

## 2026-12-28 — Receiving Documents: Capture_test button

**Owner request:** A new "Capture_test" button on the live app, to test the OCR laptop's ArUco (magnet) live-camera capture page before going live.

**Change:** `public/index.html` only. Under the Receiving Documents scan button, "Capture_test" opens `${OCR_BASE}/capture` (the laptop's `E:\ocr\capture.html`: live camera, auto-capture when the page with its magnets is in view, quick check, Send) in a new tab. It is a plain link: nothing from the form is sent, and photos taken there are saved on the laptop, not in Supabase. The iPad must be on the laptop's Wi-Fi and have accepted the laptop's certificate once.

## 2026-12-18 — Scan test page: one button

**Owner request:** One button on the scan test page.

**Change:** `public/scan-test.html` has a single "📷 Scan a page" button (back camera on the iPad; browsers on a computer open a file picker), doing what the form's scan button does: 3–4 magnets crop by themselves, 0–2 open the corner screen. Choose from Photos and the no-magnet button are gone, and with them `run()`'s `edgesOnly` option in `public/marker-crop.js`, which only that button used. Code in 39a9dc3; this entry and the FEATURE_MAP line follow it.

**Verification:** Both scripts parse (`node --check`). Live page checked in the browser after the deploy: one button, and a 2-magnet, a 3-magnet and a no-magnet photo behave as before.

## 2026-12-18 — One or two magnets: set the page corners by hand too

**Owner request:** With 1–2 magnets, open the corner screen instead of only suggesting a retake.

**Change:**
- `public/marker-crop.js`: with fewer than 3 usable magnets, `run()` returns `askCorners` and a starting guess: the page-edge crop's corners (8% in from the photo corners when it has none), with each magnet's centre put on the corner nearest to it (`metrics.magnet_corners`) and the magnets in `result.magnets`. `run(canvas, { corners, markers })` paints those magnets out of the cleaned page, as a magnet crop does. The 0-magnet result also carries `askCorners`. The retake text for 1–2 magnets is now "Found N magnets. Set the page corners by hand, or keep at least 3 magnets in the photo."
- `public/corner-edit.js`: `marked` circles (on a magnet) are drawn green until moved.
- `public/index.html`, `public/scan-test.html`: open the corner screen whenever `askCorners` is set, titled "Found N magnets" ("Green circles are on the magnets. Drag the yellow ones onto the other page corners.") or "No magnets found". ✎ Adjust corners starts from the corners last set. 3–4 magnets are unchanged.

**Verification:** Local build in the browser with the owner's iPad photos. Test page: a 2-magnet photo opened "Found 2 magnets" with green circles on both magnets; after moving the yellow ones, the cut used the set corners, and the corner areas where the magnets were came out paper-coloured (brightness 212) where the same cut without painting them out was dark (76–79). A second 2-magnet photo: Back gave the new retake text. A 3-magnet photo still cropped by itself (1051×1349, no corner screen); a no-magnet photo still opened "No magnets found". Form: the 2-magnet photo opened the screen with 📷 Retake; Use these corners → "cut at the corners you set" with ✎ Adjust corners; Adjust reopened it; Back kept the hand-set crop. Nothing was saved. Not yet tried on an iPad.

## 2026-12-18 — No magnets: set the page corners by hand

**Owner request:** When no ArUco magnets are found, ask the worker to set the page corners by hand.

**Change:**
- `public/corner-edit.js` (new, served by `build-static.js`): a full-screen "No magnets found" screen showing the photo with 4 circles on the page-edge crop's guess (8% in from the photo corners when it has none). The worker drags them onto the page corners; a magnifier beside the finger shows the corner from the full-size photo. Buttons: Reset (back to the guess), Whole photo, ✓ Use these corners, and ← Back (keeps the scanner's own page-edge result).
- `public/marker-crop.js`: `run(canvas, { corners })` crops exactly at the given corners (ordered by angle around their middle, so two circles dragged past each other still make one sheet), then runs the same picture checks and turns the page upright. `metrics.crop_method` is `manual`.
- `public/index.html` (scan button): with 0 magnets the corner screen opens before the result, with 📷 Retake on it; the result then says the page was cut at the corners you set and offers ✎ Adjust corners. 1–2 magnets still suggest a retake; 3–4 magnets are unchanged.
- `public/scan-test.html`: the same, for Take photo, Choose from Photos and the no-magnet button; the result card shows how far the corners were moved from the scanner's guess.

**Verification:** Local build in the browser with real photos. Test page: a no-magnet photo opened the screen on the guess; a drag moved a corner with the magnifier showing the text under it; Use these corners gave a cut at the new corners ("corners set by hand, moved up to 521 px from the scanner's guess"); a 3-magnet photo skipped the screen and cropped by the magnets as before (1051×1349); Back on the no-magnet button gave the page-edge result. Form: the screen opened with 📷 Retake; Use these corners → "cut at the corners you set" with ✎ Adjust corners; Adjust reopened the screen and Back kept the hand-set crop; 📷 Retake from the screen closed it and checked the new photo. Nothing was saved in these tests. Not yet tried on an iPad.

## 2026-12-18 — Scan test page: 4K live view removed

**Owner request:** Remove the video live view and keep using the iPadOS camera.

**Change:** `public/scan-test.html` and the `docs/FEATURE_MAP.md` row are back to their state before the live view (commit c27d5b2): the page has Take photo, Choose from Photos and the no-magnet scan, all on the iPadOS camera screen or the photo library. Nothing on the page uses the browser's camera stream now.

**Verification:** The page matches its version before c27d5b2 exactly; no `getUserMedia` left in it.

## 2026-12-18 — Scan test page: 4K live view

**Owner request:** A 4K live-view button on the scan test page, to compare its quality with the iPadOS camera screen.

**Change:** `public/scan-test.html` only (the form is unchanged). "🎥 4K live view" opens the browser's camera stream (`getUserMedia`, back camera, 3840×2160 asked for) inside the page and draws the page outline on top while aiming: yellow while holding steady, green when capturing, orange when the page runs off the frame, red with a message when no page or only 1–2 magnets are found. The outline is found on a 960 px copy of each frame (magnets first, page edges with no magnets). After 0.6 s steady (or the round shutter button) it takes 4 full-size frames, keeps the sharpest (Laplacian variance of the middle of the page at full resolution), stops the camera and scans that frame with the same `MarkerCrop.run` as the other buttons. The result card names the frame size and the stream's reported size and frame rate. These photos are video frames, so they are expected to be below the camera screen's photos; the button is for comparing the two.

**Verification:** Local build in the browser, with a fake 4K back camera (a canvas stream showing real photos). A magnet photo: outline found from 3 magnets, captured by itself when steady, 3840×2160 frame, "Looks good", magnet crop, turned 90°. A no-magnet photo whose page runs off the frame: orange outline and "Page edge cut off – move back a little", no auto-capture; the shutter captured it and the scan said the page is cut off. The camera stops after a capture and on Close. Outline detection took about 30 ms per frame on this laptop (15 ms magnets, 14 ms edges). Not yet tried on an iPad.

## 2026-12-18 — Scanner fix: margin trim read freed memory; no-magnet button on the scan test page

**Owner request:** A button on the scan test page for the best no-magnet version (crop by the page edges).

**Change:**
- `public/marker-crop.js`: `trimMargins` deleted its Lab image and kept reading the freed memory, while `edgeOffset` created new Mats that reused it. After an edge crop had run on the same page, a following magnet crop could trim an extra side (seen: 1051×1217 instead of 1051×1349, 132 px cut). It now copies the pixels before freeing them, like the other direct reads in the file. This affected the live scan button too (a no-magnet scan followed by a magnet scan).
- `public/marker-crop.js`: `run(canvas, { edgesOnly: true })` skips the magnets and crops by the page edges (the browser port of the laptop crop with the later fixes: outlines off the photo rejected, one wrong corner rebuilt, sheet-shape warning). The form calls `run(canvas)` and is unchanged.
- `public/scan-test.html`: "📄 No-magnet scan (page edges only)" uses it; each result says which crop was used.

**Verification:** Local build in the browser. Before the fix, a fresh page with a no-magnet scan then a magnet scan of the same photo gave 1051×1217 (trimmed top, left, right) twice in a row; after the fix the same sequence gives 1051×1349 (trimmed top, left), matching the laptop's `scan_markers.scan` on that photo (1349×1051 before turning, trimmed top and left). Repeated magnet runs give the same result. The no-magnet button ignored the magnets on a magnet photo and reported the stacked sheets as cut off; the normal button still crops by the magnets.

## 2026-12-18 — Scan test page (saves nothing)

**Owner request:** A dummy web page to test the camera scanning on the iPad.

**Change:** `public/scan-test.html` (new, copied into the build by `build-static.js`), served at `/scan-test.html` and not linked from the app. It runs the same scanner as the Receiving Documents button (`marker-crop.js`, full-size photo up to 4096 px) and shows the verdict, the cleaned page next to the raw photo (tap for actual size), and the numbers: photo and page size, magnets found, rotation, check time and the scanner's metrics. "Take photo" opens the same camera as the form; "Choose from Photos" takes a picture from the library, to compare with photos from the Camera app. Nothing is uploaded, saved or sent.

**Verification:** Local static build in the browser: a magnet photo gave "Looks good" with 3 magnets (fourth inferred), turned 90°, full size kept; a 3264×2448 iPad photo through "Choose from Photos" was worked on at full size (2445×3136 cleaned page, 1.5 MB); actual-size zoom opened and closed; the page made no network requests besides its own files and OpenCV.

## 2026-12-18 — Scan button keeps full camera detail

**Owner request:** Keep the full detail of the camera photo in the cleaned page.

**Change:** `public/index.html`: the scan button's photo was shrunk to 2560 px before cropping; it now goes into the scanner at full size (up to 4096 px, which covers every iPad camera and stays inside Safari's canvas limit). The cleaned page is saved at JPEG quality 0.9; only a page over the form's 6 MB limit is saved at lower quality, then smaller. `marker-crop.js` was already cutting the page out of the full image it is given (it only detects on small copies), so it is unchanged.

**Verification:** Local static build in the browser with an iPad sample photo (3264×2448): the scanner received the full photo (previously 2560×1920) and returned a 2445×3136 cleaned page of 1.5 MB in 1.5 s on the laptop; the raw photo stayed the untouched 2.1 MB original. The size guard on a worst-case full-size noise page: 4.9 MB at full size under 6 MB, half size under a 2 MB limit, and a clear error under an impossible limit. Not yet measured on the iPad.

## 2026-12-18 — Scan panel: Back to form button

**Owner request:** A back button on the scan screens (seen on the iPad on a "Retake suggested" result).

**Change:** `public/index.html`: every scan screen now has "← Back to form" at the top (Spanish "← Volver al formulario"), staying in view while the panel scrolls. It closes the scan without adding anything to the form, like Cancel; a page already saved stays in the form.

**Verification:** Local static build in the browser: a scan result showed the button; tapping it closed the panel with no page added; in Spanish the button read "← Volver al formulario" and closed the panel the same way.

## 2026-12-17 — Scanned pages keep the raw camera photo; admin shows the cropped page with "View raw photo"

**Owner request:** When a page is scanned with the auto-crop camera, upload both the raw photo and the processed (cropped) page. The admin page shows only the cropped page, with an option to view the raw photo.

**Change:**
- iPad (`public/index.html`): Save in the scan panel now adds the cleaned page to the form's document pages, with the untouched camera file kept as its raw photo (re-saved as JPEG only if it is over 6 MB or an unsupported type). "Retake that one" replaces that page; a copy still goes to the scanning laptop in the background, and a failed laptop copy no longer blocks. On submit, each scanned page uploads right after its raw photo's page, and the raw photo carries `originalOf` (the page's attachment id). Pages from Open camera / Upload are unchanged.
- Database (`supabase/migrations/20261217233000_receiving_documents_raw_photos.sql`): `record_attachments.original_of` (nullable, references the page). `commit_receiving_documents` keeps its signature; it accepts up to 10 pages plus at most one raw photo per page (20 files), rejects a raw photo that does not point at a page of the same save, and counts pages only. `admin_delete_record_attachment` deletes a page together with its raw photo.
- Save function (`receiving-documents-submit`): up to 20 files; validates the page/raw links; stores `original_of`.
- Admin (`admin-records` function, `app/src/lib/admin/records.ts`, `app/src/app/admin/[[...path]]/page.tsx`, `app/src/app/admin/photo-records.tsx`): raw photos are not listed as pages; each page carries `original_url`, and the viewer shows a "View raw photo" / "View cropped page" toggle (Open original and Download follow what is shown; the raw download ends in `-raw.jpg`). Grid, page count and zip export use the cropped pages only.

**Verification:** Local database (127.0.0.1:56421 was held by a WSL relay, so tests went through a temporary relay container to the local gateway; removed afterwards): page + raw save stored both with the link, documents count 1, both files byte-identical on download; old flow (1 page, no raw) still saves; raw pointing at an unknown page, two raws for one page, raw pointing at a raw, raw pointing at itself, and 11 pages were all rejected (400); 10 pages + 10 raws saved. Admin delete of one page removed the page and its raw photo (rows and files). Local iPad page in the browser with real magnet photos: scan → Save added page 1 with its raw photo; "Retake that one" replaced page 1; a "Retake suggested" photo saved with "Save anyway" became page 2; form Save uploaded 4 files and stored both raw photos byte-identical to the camera files. Local admin (Next dev): the delivery shows 2 pages; the viewer toggles to the raw photo and back. Admin typecheck, lint, 44 unit tests pass; all 180 pgTAP checks pass (9 new in `supabase/tests/receiving_raw_photos_test.sql`). Deployed 2026-12-18 to the hosted project `qa-forms`, in order: migration `20261217233000` (dry run first showed only this migration), `receiving-documents-submit` v6 and `admin-records` v9 (deployed function source compared with the repository before replacing it: no differences in strings or the admin key hash), then `https://nwf-qa-forms.vercel.app` and `https://qa-forms-admin.vercel.app` from commit `00e68f8`. Live checks: a start request with 12 files returns 200 (the old limit was 10); `index.html`, `marker-crop.js` and `doc_ori.onnx` on the live site are byte-identical to the build; the admin Receiving Documents page still lists the same 55 records and 79 pages and its viewer ships "View raw photo". No live save with a raw photo has been made yet.

## 2026-12-17 — Receiving Documents: auto-crop scan button (test)

**Owner request:** A camera button on Receiving Documents that crops the page by the four ArUco magnets on its corners, turns it upright and checks the photo on the iPad, suggesting a retake when it is not good enough while still letting the worker save. The scanner was built and tested in the OCR project (`E:\ocr`; private repos `receiving-doc-reader` and `doc-scanner-browser`).

**Change:**
- `public/marker-crop.js` (new): in-browser scanner on OpenCV.js 4.10, loaded from `docs.opencv.org` on the first scan. Finds ArUco markers 0–3 (DICT_4X4_50): 4 magnets crop the page at any size, 3 magnets infer the fourth corner, 1–2 magnets suggest a retake. With no magnets it finds the page by its edges (port of the laptop's crop), rebuilds one wrong corner from the other three using the A4/Letter shape, and warns when the outline does not look like one sheet. Checks focus, darkness and glare and paints out the magnets.
- `public/doc_ori.onnx` (new, 6.8 MB): PaddleOCR `PP-LCNet_x1_0_doc_ori` converted to ONNX; turns the cleaned page upright in the browser.
- `public/index.html`: "Scan with auto-crop camera (test)" opens the iPad camera; a full-screen panel shows the cleaned page with "Looks good" or "Retake suggested" and its reasons, with Retake and Save (Save anyway). Save sends the photo, the cleaned page and the check results to the scanning laptop (`OCR_BASE`, default `https://10.200.5.101:8443`, same Wi-Fi only).
- `build-static.js`: copies `marker-crop.js` and `doc_ori.onnx` into the build.

**Verification:** Browser scanner against the laptop's Python crop on the owner's photos: magnets found identically and page corners within 1 px on 12 magnet photos; edge crop found/not-found agreed on 54 of 54 sample photos with corners within 8 px on 53; the upright model agreed with PaddleOCR on 215 of 216 turned pages. After each deploy the live `marker-crop.js` and `doc_ori.onnx` were byte-compared with the tested files. The owner tested the button on the iPad. Deployed to `https://nwf-qa-forms.vercel.app` by direct deploys from the working tree (2026-12-16 and 2026-12-17).

## 2026-12-16 — Plant switch above the language switch

**Owner request:** Show the Plant switch above the English | Español switch on Receiving Documents.

**Change:** The Plant switch now renders directly under the title, before the language switch, with 10 px space above it. The small "Plant" label in front of it was removed at the owner's request (the switch keeps its accessible name). File: `public/index.html`.

**Verification:** Local Receiving Documents (port 8082): Plant switch under the title, language switch below it, no overlap.

## 2026-12-16 — Receiving Documents records the plant (Des Moines or Kent), locked with a code

**Owner request:** Use the same app at both plants, Des Moines and Kent, and keep each plant's receiving photos apart. Lock the plant on each iPad with a code. The owner confirmed every delivery saved before this change came from Des Moines.

**Change:**
- iPad (`public/index.html`): Receiving Documents shows a Plant switch (Des Moines | Kent). After picking a plant, a code of at least 4 digits locks it; the iPad keeps only a SHA-256 hash of the code in local storage (no code is in the repository). Changing the plant needs the code. Save is refused until a plant is chosen, and the save sends `site`. Spanish wording added for the new text. A forgotten code is reset by clearing the site's data in Safari settings.
- Database (`supabase/migrations/20261216120000_receiving_documents_site.sql`): `log_records.site` (`DES-MOINES` | `KENT`, default `DES-MOINES`, so all existing rows are Des Moines) with an index; `commit_receiving_documents` gains `p_site` (default `DES-MOINES`, other values rejected). `supabase/tests/recorded_forms_test.sql` updated for the new signature.
- Save function (`supabase/functions/receiving-documents-submit/index.ts`): accepts `site`; a request without it (older app) saves as Des Moines; anything else returns 400.

**Verification:** Local database: migration applied; a KENT save stored KENT, a save without the plant stored DES-MOINES, an unknown plant was rejected; all 30 recorded-forms pgTAP checks passed. Local iPad page (port 8082): save without a plant shows the message; short and mismatched codes rejected; lock survives reload; wrong code does not unlock; right code unlocks and relocking works. Hosted: migration `20261216120000_receiving_documents_site` applied with `supabase db push` (dry run first, only this file); `receiving-documents-submit` version 5 is ACTIVE with JWT verification off as before.

## 2026-12-14 — Admin: export photos as a zip

**Owner request:** An "export all" button that downloads all the images as one zip.

**Change:** The Receiving Documents admin toolbar gains "Export all (N) as zip". It exports what the date filter and uploader search show: fetches each full-size photo, builds a stored (uncompressed) zip in the browser, one folder per delivery named by plant time and uploader (e.g. `20261214-1412 Obed/page1.jpg`), and saves `receiving-documents-YYYY-MM-DD.zip`. Shows progress; if a signed link has expired (≈10 min) it asks the user to reload. Files: `app/src/lib/admin/zip.ts` (new, with `zip.test.ts`), `app/src/app/admin/photo-records.tsx`, `app/src/app/globals.css`.

**Verification:** `npm test` 44/44 (CRC-32 and zip structure), tsc and eslint clean. Preview with real records: full export of 59 photos completed; a 4-photo export produced a 10.8 MB zip with the expected folder names and JPEG data. Promoted to production; live page shows the button. The zip was not opened in Windows Explorer.

## 2026-12-14 — Language switch only on logs with Spanish wording

**Owner report:** The English | Español switch showed on every log, but only Receiving Documents is translated.

**Change:** The switch now renders only for logs listed in `SPANISH_LOGS` (currently Receiving Documents) and is removed from the header on home and region pages. Pages without the switch always show English, even when the iPad's saved choice is Spanish; returning to Receiving Documents restores Spanish. File: `public/index.html`.

**Verification:** Local (port 8083): home has no switch; Receiving Documents switches to Spanish (h1 and header); opening Log 025 afterwards shows English with no switch; back on Receiving Documents Spanish returns. No console errors.

## 2026-12-14 — Admin: download photo pages

**Owner request:** The Receiving Documents review page had no download option.

**Change:** The ⋯ menu on each delivery card gains "Download page" / "Download all N pages", and the photo viewer gains a Download button. Files download at full size via Supabase's `?download=<name>` on the signed URL, named by plant time and page (e.g. `receiving-20261214-1412-page1.jpg`). File: `app/src/app/admin/photo-records.tsx`.

**Verification:** tsc and eslint clean, `npm test` 42/42. Preview checked with real records; `curl` confirmed `Content-Disposition: attachment; filename=receiving-…-page1.jpg`. Promoted to production; live page shows the menu items and Pacific-time file names. An actual browser save was not exercised.

## 2026-12-14 — Admin: photo logs as a card grid with a zoomable viewer

**Owner request:** Make reviewing captured Receiving Documents photos easier; owner approved a mock built from the real records.

**Change:** On the admin site, a log whose records all carry images (Receiving Documents) now shows delivery cards in a grid (date, uploader, page count, page thumbnails), a date-range filter and uploader search, and a full-screen viewer (−/100%/+ zoom, scroll-wheel zoom toward the pointer, double-click zoom, drag to pan, rotate, open original, page strip, arrow keys). Delete record moved to a ⋯ menu; Delete page sits in the viewer; both still confirm. Other logs keep the old list. Thumbnail request size raised to 360 × 480. Files: `app/src/app/admin/photo-records.tsx` (new), `app/src/app/admin/[[...path]]/page.tsx`, `app/src/app/admin/record-actions.tsx` (shared `runDelete`), `app/src/app/globals.css`, `app/src/lib/admin/image-url.ts` + test.

**Verification:** `npm test` 42/42, `tsc --noEmit` and eslint on admin files clean. Vercel preview checked against real records (41 cards, viewer opens and zooms, no console errors), then promoted to production; live page shows 41 deliveries · 59 pages. Known gap: the Supabase render endpoint returns full-size images (image transformations not active), so thumbnails are still full photos and load slowly.

**Note:** Built on top of another session's uncommitted admin work (delete buttons, preview URLs) that was already live; deployed from the `app/` working tree, not from a commit.

## 2026-12-14 — Camera icon on Open camera; English | Español switch

**Owner request:** Show a camera icon with small text under it on the Open camera tile, and turn the language button into a toggle switch between English and Spanish.

**Change:** Inline SVG camera icon (theme colour) above a small "Open camera" label; 80 px icon in landscape so the page still fits. The language button is now a two-sided pill switch (English | Español, active side filled, role=switch); tapping a side selects it. Files: `public/index.html`, `docs/CHANGELOG.md`.

**Verification:** Local Receiving Documents at 820 × 1180 and 1180 × 820: no scrolling. Switch tested both ways (h1 and active side change), no console errors.

## 2026-12-14 — Open camera first and big; Upload from device as a slim bar

**Owner request:** Workers pick Open camera about 97% of the time, so make it the dominant button (owner sketch: big camera tile on top, small upload below), then make the upload bar thinner and sleeker.

**Change:** Receiving Documents tiles reordered (camera first). Portrait: camera tile fills the free height, upload is a 52 px solid light-blue bar below. Landscape: camera 4/5 width, upload 1/5. Files: `public/index.html`, `docs/CHANGELOG.md`.

**Verification:** Local at 820 × 1180 (camera 444 px, upload 52 px) and 1180 × 820: page height equals the viewport, no scrolling.

## 2026-12-14 — Center wrapped text in the upload tiles

**Owner report:** On the iPad, "Subir desde el dispositivo" wrapped onto two left-aligned lines.

**Change:** `.doc-add.big .photo-btn` in `public/index.html` gets `text-align: center` and inner padding. Files: `public/index.html`, `docs/CHANGELOG.md`.

**Verification:** Local Receiving Documents in Spanish at 820 × 1180: both tile labels centered; page still fits one screen.

## 2026-12-14 — Language button under the log title

**Owner direction:** Put the language button below the log title, give it more space, label it "Cambiar a español", make the text bigger, and colour it to fit the theme.

**Change:** `public/index.html`: log pages render a language button under the title (the header one is hidden there via `body:has(.sheethead)`); list pages keep the header button. Labels are "Cambiar a español" / "Switch to English"; clicks are handled by one delegated listener for every `[data-lang]`. The button is 20 px text on log pages (18 px in the header) with the theme accent-soft background and accent text. Receiving Documents tile height was rebalanced (`max(150px, 100dvh − 724px − safe-area top)`) so the page still fits one screen. Files: `public/index.html`, `docs/CHANGELOG.md`.

**Verification:** Local Receiving Documents page: button 18 px below the title, toggles English ↔ Spanish both ways, header copy hidden on log pages and shown on region pages; page height equalled the viewport at 1180 × 820 and 820 × 1180; no console errors.

## 2026-12-14 — Receiving Documents fills the iPad screen

**Owner direction:** Use the empty space below the Receiving Documents form.

**Change:** CSS in `public/index.html`, scoped with `form.sheet:has(.doc-add.big)` so only photo-upload pages change: the Upload from device / Open camera tiles grow to `max(180px, 100dvh − 640px − safe-area top)` with 30 px text; section titles, hint, uploader label and input, Save button, and document thumbnails are larger. Other logs are unchanged. Files: `public/index.html`, `docs/CHANGELOG.md`.

**Verification:** Local page at 1180 × 820 (tiles 180 px) and 820 × 1180 (tiles 540 px): page height equalled the viewport with no scrolling before photos are added.

## 2026-12-14 — iPad home-screen app opens full screen

**Owner direction:** The owner added the web app to the iPad home screen and wants it to open without the address bar, as a step toward running it under Guided Access.

**Change:** `public/index.html` head gains `apple-mobile-web-app-capable`, `mobile-web-app-capable`, a black-translucent status bar, the home-screen title "QA Forms", and a viewport with `viewport-fit=cover` and pinch-zoom disabled. The header pads by `env(safe-area-inset-*)` so it stays below the clock/battery bar. The icon must be removed and re-added on the iPad for iPadOS to apply the change. Files: `public/index.html`, `docs/CHANGELOG.md`.

**Verification:** Local page loaded with the new tags and no console errors. Standalone mode can only be confirmed on the iPad after re-adding the icon; not yet observed.

## 2026-12-14 — Larger, centered Save button on every log

**Owner direction:** Make the Save button centered and bigger.

**Change:** CSS in `public/index.html` stacks the form save bar: any save message is centered above a wide (min 280 px, 20 px text) centered Save button; an empty message line takes no space. Applies to every log; Save stays disabled where saving is not connected. Files: `public/index.html`, `docs/CHANGELOG.md`.

**Verification:** Local Receiving Documents page showed the centered, larger Save button with no gap above it.

## 2026-12-14 — Receiving Documents: remove the "stored privately" note

**Owner direction:** Remove the "Photos are stored privately when you save." line under the Receiving Documents form.

**Change:** The save-status area in `public/index.html` now starts empty on savable forms; it still shows validation, progress, success, and error messages. The matching Spanish dictionary entry was removed. Files: `public/index.html`, `docs/CHANGELOG.md`.

**Verification:** Local Receiving Documents page rendered with only the Save button in the bar and no console errors.

## 2026-12-14 — English / Español toggle; simpler Receiving Documents header

**Owner direction:** Add a button so workers can switch the form screens between English and Spanish; remove the Full screen button (it did not work reliably); remove the description box and the "Photos · Each delivery" line from Receiving Documents.

**Change:** `public/index.html` gains an Español/English header button. The page is still built in English; when Spanish is selected, text nodes and placeholder/title/aria-label/alt attributes found in an inline `ES` dictionary (plus `ES_PATTERNS` for messages with numbers) are swapped in place, and a MutationObserver translates content added later. Swapping in place keeps typed entries and selected photos when the language changes mid-form. Saved answers stay English (`<option>`s keep their English value). The choice is stored per device in `localStorage.lang`. Only the header and Receiving Documents (including its save messages) are translated so far; other logs show English until their wording is added. The uncommitted Full screen button was removed. Receiving Documents drops its `description`; a new optional `hideMeta` flag (added to `app/src/lib/forms/schema.ts`) hides the code/frequency line on that log only.

**Files:** `public/index.html`, `regions/RECEIVING-SHIPPING/logs/receiving-documents.json`, `app/src/lib/forms/schema.ts`, `docs/CHANGELOG.md`. No database, Supabase function, or Storage change. The hosted catalog version of Receiving Documents was not republished; the removed description and `hideMeta` are display-only and the save path does not read them.

**Verification:** Local server at iPad width (768 × 1024): Spanish rendered for the whole Receiving Documents page; a typed uploader name survived switching languages both ways; the empty-photo save warning appeared in Spanish; the language persisted across reload; no console errors. Forms tests: 4 files, 20 tests passed. No production record was created.

## 2026-12-03 — 24/7 laptop OCR worker implementation plan

**Owner direction:** Prepared a self-contained handoff for another GPT to build a 24/7 Windows laptop service that extracts text locally from Receiving Documents images, stores immutable derived results in Supabase, displays them in the admin dashboard, and exposes them through a read-only MCP text tool.

**Plan boundary:** The first slice is limited to Receiving Documents and does not change original images, official answers, approval state, signatures, or record history. The laptop must use a narrow server-mediated worker credential rather than a Supabase administrator key and accepts no inbound connection. The plan deliberately uses a small relational job ledger before introducing another queue product, requires measured OCR benchmarking before model selection, and keeps human correction deferred until authenticated attribution exists.

**Files:** Added `docs/OCR_WORKER_IMPLEMENTATION_PLAN.md`; updated `CLAUDE.md`, `docs/BUILD_PLAN.md`, `docs/FEATURE_MAP.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, and `docs/CHANGELOG.md`. No application code, dependency, database schema, Supabase function, Storage object, Vercel deployment, worker credential, or production record changed.

**Verification:** Read the current project memory, build plan, feature map, architecture, decisions, existing attachment/record migrations, Receiving Documents commit path, admin bridge, and MCP record/image implementation. Reviewed the current Supabase changelog and official Queues/Edge Function authentication guidance plus official PaddleOCR Windows/model guidance. Confirmed the new Markdown file exists and all internal project-file references are valid. No code or database tests were run because this change is documentation only.

## 2026-12-03 — Direct MCP access to recorded forms and images

**Agent-readable admin data:** Added a stateless, read-only MCP endpoint at `/api/mcp` to the admin application. `list_recorded_forms` returns saved-record summaries and attachment IDs, `get_recorded_form` returns the exact saved answers, form version, and history, and `read_record_image` returns one private attachment directly as MCP image content. Images larger than 3,000,000 bytes use a fresh short-lived private resource link so the MCP response stays below Vercel's 4.5 MB body limit. List and detail results never expose signed URLs or Storage paths.

**Boundary:** The endpoint reuses the existing server-only `admin-records` bridge and adds no database migration, anonymous table read, Storage policy, or write action. MCP tools are marked read-only, non-destructive, and idempotent; responses are not cached, and browser-origin requests are limited to the same deployment or local development. The endpoint deliberately shares the dashboard's owner-requested public MVP posture, which makes records easier to enumerate than the HTML dashboard; both surfaces must receive application authentication before broader or production use.

**Files:** `app/src/app/api/mcp/route.ts`, `app/src/lib/mcp/admin-records.ts`, `app/src/lib/mcp/admin-records.test.ts`, `app/package.json`, `app/package-lock.json`, `app/tsconfig.json`, `app/.gitignore`, `app/.env.example`, `app/README.md`, `CLAUDE.md`, `docs/FEATURE_MAP.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, and `docs/CHANGELOG.md`. Added exact dependencies `mcp-handler` 2.5.0, `@modelcontextprotocol/server` 2.4.0, and test client `@modelcontextprotocol/client` 2.4.0. The production Next.js type collection excludes two existing tests whose imports live outside Vercel's `app/` source package; they remain in the normal Vitest run. No database row, attachment, Storage object, form definition, or policy changed.

**Verification:** All 39 application tests passed, including URL redaction, exact form retrieval, inline image content, and large-image link fallback. ESLint, TypeScript, and the Next.js production build passed. An official MCP 2.4.0 client completed the local protocol handshake and discovered all three tools; the local record call failed closed as expected because local development intentionally lacks the hosted admin bridge variables. Production deployment `dpl_Frc7BtuWsdHTaeZE7nJi85WqyKMX` reached `READY` and was aliased to `qa-forms-admin.vercel.app`. The same official client discovered all three hosted tools, listed three real records, opened one exact record, and received its JPEG attachment as `text` plus inline `image` content without logging the base64 data. A request carrying an unapproved browser Origin returned HTTP 403 with `no-store` and `nosniff`; Vercel reported no `/api/mcp` runtime errors after the checks. No database record, attachment, or Storage object was created or changed during verification.

## 2026-12-03 — Fresh Receiving Documents form after save

**Ready for the next delivery:** A successful Receiving Documents upload now clears the selected photo previews, uploader name, file controls, pending upload state, and submission idempotency key. The Save button returns to its ready state while the successful record confirmation remains visible, so the same tablet can immediately record the next delivery without reloading. Failed saves still retain the same photos and pending record for the existing Retry flow.

**Files:** `public/index.html`, `docs/FEATURE_MAP.md`, and `docs/CHANGELOG.md`. No database schema, stored record, attachment, form definition, or security setting changed.

**Verification:** A local Playwright flow used a mocked submission service to select a photo, enter an uploader, complete a save, and confirm that the success message remained visible while the photo preview and uploader cleared, all file controls re-enabled, and Save returned enabled for the next record; the browser console had no errors. The inline module passed JavaScript syntax checking, root static generation passed, all 35 application tests passed, and ESLint, TypeScript, and the Next.js production build passed. Production deployment `dpl_8sgcc8AvF7MxwXhfeCtCsvzxPtXa` reached `READY` with no alias error on `nwf-qa-forms.vercel.app`. Live inspection confirmed the exact Receiving Documents route rendered, the deployed reset code was present, the Save control was enabled, and the browser console had no errors. Vercel reported no error or fatal runtime logs for the deployment; no production record was created during verification.

## 2026-12-03 — Disconnected the former frontend URL

**Single public address:** Disconnected `qa-forms-khaki.vercel.app` from the current v2 Vercel project at the owner's request. `https://nwf-qa-forms.vercel.app` is now the only supported production frontend address.

**Backend cleanup:** Removed the former origin from Receiving Documents submission, regulated draft access, and regulated attachment upload. Local development origins remain allowed, but hosted browser submissions must now originate from `https://nwf-qa-forms.vercel.app`.

**Files:** `CLAUDE.md`, `docs/FEATURE_MAP.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/CHANGELOG.md`, `supabase/functions/receiving-documents-submit/index.ts`, `supabase/functions/regulated-records/index.ts`, and `supabase/functions/regulated-uploads/index.ts`. No database row, attachment, Storage object, form definition, or security policy changed.

**Verification:** Vercel lists only `nwf-qa-forms.vercel.app` on the current v2 project. The supported URL returned HTTP 200 and the former URL returned HTTP 404. Hosted `receiving-documents-submit` version 4, `regulated-records` version 5, and `regulated-uploads` version 5 are `ACTIVE`; preflights from the supported origin returned HTTP 204 for all three functions, while the former origin returned HTTP 403. All 35 application tests passed, and ESLint, TypeScript, and the Next.js production build passed.

## 2026-12-03 — Canonical frontend URL changed to nwf-qa-forms

**Public address:** Changed the canonical v2 frontend address from `https://qa-forms-khaki.vercel.app` to `https://nwf-qa-forms.vercel.app`. Renamed the unrelated older Vercel project to `nwf-qa-forms-legacy`, disconnected the requested address from it, and attached the address to the current v2 project `qa-forms`. The prior `qa-forms-khaki` address remains available as a transition fallback.

**Backend continuity:** Added the new frontend origin to the CORS allowlists for Receiving Documents submission, regulated draft access, and regulated attachment upload. The prior origin remains allowed during the transition so existing bookmarks and installed shortcuts do not suddenly lose save access.

**Files:** `README.md`, `CLAUDE.md`, `docs/FEATURE_MAP.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/CHANGELOG.md`, `supabase/functions/receiving-documents-submit/index.ts`, `supabase/functions/regulated-records/index.ts`, and `supabase/functions/regulated-uploads/index.ts`. No database row, attachment, Storage object, form definition, or security policy changed.

**Verification:** Vercel reports `nwf-qa-forms.vercel.app` verified on the current v2 project, alongside the retained transition address. The new root page and `form-data.js` both returned HTTP 200. Hosted `receiving-documents-submit` version 3, `regulated-records` version 4, and `regulated-uploads` version 4 are `ACTIVE`; approved-origin preflights from the new and transition addresses returned HTTP 204 for all three functions, while an unapproved origin returned HTTP 403. All 35 application tests passed, and ESLint, TypeScript, the Next.js production build, and root static generation passed.

## 2026-12-03 — Removed redundant admin summary counters

**Simpler headers:** Removed the large Records summary card from the admin landing page and recorded-form list header. The smaller counters on region and log-type cards remain the single at-a-glance indicator, so record location stays visible without repeating the same total above the folders.

**Files:** `app/src/app/admin/[[...path]]/page.tsx`, `app/src/app/globals.css`, and `docs/CHANGELOG.md`. No record data, attachment, backend service, or security setting changed.

**Verification:** All 35 application tests passed. ESLint, TypeScript, and the Next.js production build passed. Admin deployment `dpl_3qJSUDuSsc84HQsFUtrfZyYgubqV` reached `READY` with no alias error. Live inspection confirmed the large summary card is absent from both the admin landing page and the Receiving Documents record-list page, while the region and log-type count badges remain visible.

## 2026-12-03 — Record counters on admin folders

**At-a-glance navigation:** Added a dedicated numeric record badge to every region and log-type card in the admin browser. Nonzero badges use the dashboard accent so the path containing records stands out immediately; zero badges remain muted. Each badge exposes a singular or plural record label to assistive technology, and the compact fixed-size treatment remains stable on narrow screens. Replaced the stale “Protected” header label with “Public testing” so the UI matches the intentionally unprotected MVP deployment.

**Files:** `app/src/app/admin/[[...path]]/page.tsx`, `app/src/app/globals.css`, `CLAUDE.md`, `docs/FEATURE_MAP.md`, and `docs/CHANGELOG.md`. No record data, attachment, backend service, or security setting changed.

**Verification:** All 35 application tests passed. ESLint, TypeScript, and the Next.js production build passed. Admin deployment `dpl_DVqVwMPHgP7gumfGbipEgne2x8qi` reached `READY` with no alias error. Live desktop inspection showed `1` on Receiving and Shipping and `1` on Receiving Documents, with muted zero badges elsewhere and the corrected Public testing header. Portrait inspection at 375 px and landscape inspection at 667 × 375 px showed readable cards without horizontal overflow; measured badges remained 36 × 32 px and assistive labels announced “1 record” versus “0 records.”

## 2026-12-02 — Public MVP admin and real-record timestamp fix

**Real saved records:** Updated the admin payload parser to accept the timezone-offset timestamps returned by Supabase/PostgREST, including microseconds and `+00:00`. The previous UTC-only parser rejected a valid Receiving Documents record and caused the dashboard to show “Recorded forms are unavailable” even though its database row, attachment metadata, and private Storage object were present. Added a regression test using the exact timestamp shape.

**Temporary public testing:** Disabled Vercel Authentication on `qa-forms-admin` at the owner's request while the MVP is being built and tested. The server-only Supabase bridge and private Storage bucket remain unchanged, but anyone with the dashboard URL can now view log data and the short-lived signed image links embedded in record pages. Access control must be restored before broader or production use.

**Files:** `app/src/lib/admin/records.ts`, `app/src/lib/admin/records.test.ts`, `CLAUDE.md`, `docs/FEATURE_MAP.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, and `docs/CHANGELOG.md`. No database record, attachment metadata, or Storage object was changed or deleted.

**Verification:** All 35 application tests passed. ESLint, TypeScript, and the Next.js production build passed. Admin deployment `dpl_VKEYEto9DSmN7hfFcDD7xi1f9Vp1` reached `READY` with no alias error. An unauthenticated request to the exact saved Receiving Documents route returned HTTP 200 without redirecting and rendered the record id, Attachments section, `image.jpg`, and an image element; the unavailable-data message was absent. Vercel project settings report SSO protection disabled.

## 2026-12-02 — Stable frontend-to-catalog form identity

**One identity rule:** Added `form-identity.js` as the shared source for converting a region code and JSON filename into the immutable Supabase template key. Both the public server and catalog generator use it, eliminating a duplicated naming rule that could otherwise send a future draft to the wrong template.

**Public form bridge:** Every regional log listing now includes `templateKey`. When a line or product log opens, its internal submission snapshot carries `formIdentity: { regionCode, templateKey }` beside answers and attachments. Legacy plant/product-library screens receive `null` because they are outside the current 53-form regional catalog. No visual layout or Save-button behavior changed.

**Files:** `form-identity.js`, `server.js`, `scripts/generate-form-catalog.mjs`, `public/index.html`, `app/src/lib/forms/form-identity.test.ts`, and shared project documentation.

**Verification:** All 34 application tests passed, including all 53 unique regional keys and the Receiving Documents exception. The catalog generator reproduced the committed Supabase catalog migration byte-for-byte. Static generation, JavaScript syntax checks, ESLint, TypeScript, and the Next.js production build passed. Public deployment `dpl_HzK2vKB8jiPzYxaSBfezbBEUjGHj` reached `READY` with no alias error. Live checks found keys on all 6 RM1, 6 RM2, 29 Sushi, 5 Receiving & Shipping, and 7 Floater logs; Receiving Documents retained `receiving-documents`. The production page carries that identity into the collector and still disables regulated Save.

## 2026-12-01 — Private regulated draft list and resume

**Creator-only reads:** Extended `regulated-records` with `list-drafts` and `get-draft`. Both require a verified Supabase user and active facility membership, and both filter by the server-derived actor id. A creator can list up to the first 100 current drafts in stable newest-first order; the response explicitly reports whether more exist. Another authenticated operator receives an empty list and cannot infer a workflow through the exact-record endpoint.

**Exact-version resume:** `get-draft` returns the saved answers, current draft revision, event/save times, region and template metadata, and the exact immutable form-version definition bound to the workflow. Resume does not silently replace an older draft with the currently published definition.

**Files:** `supabase/functions/regulated-records/index.ts`, `supabase/functions/_shared/regulated-draft-request.ts`, `app/src/lib/forms/regulated-draft-request.test.ts`, and shared project documentation.

**Verification:** All 32 application tests, ESLint, TypeScript, the Next.js production build, and all 171 pgTAP checks passed. A local authenticated creator created a draft, received one-item list data, and reopened matching answers and the exact form version; a second authenticated operator received zero drafts and HTTP 404 for the creator's workflow. The local database was reset afterward. Hosted `regulated-records` version 3 is `ACTIVE` with JWT verification enabled. Live probes returned HTTP 204 for approved-origin preflight, 401 for an unauthenticated draft read, and 403 for an unapproved origin. Hosted Supabase retained zero workflows and revisions; no production record was created.

## 2026-12-01 — Authenticated regulated draft service

**Narrow workflow surface:** Added hosted `regulated-records` with one action, `save-draft`. It creates or updates an attributable non-official regulated draft and deliberately does not expose submit, correction, review, approval, or signature actions while the owner-selected login and reauthentication experience remains deferred.

**Server-derived identity:** The function requires a valid Supabase user token, derives the actor with `auth.getUser`, verifies an active operator/QA/admin facility membership, resolves new drafts from stable region and template keys, and uses the workflow's stored immutable form identity for updates. Organization, actor, region ids, form ids, and published version ids are never accepted from browser claims. The service-only database transaction remains the final authorization and version-validation boundary.

**Conflict and origin safety:** Draft creates require expected revision 0. Updates require the caller's current draft revision, and stale writes return HTTP 409 instead of overwriting another device's changes. Only the production frontend and local development origins receive CORS access. Database errors are translated to limited user-facing messages without returning internal SQL details.

**Files:** `supabase/functions/regulated-records/index.ts`, `supabase/functions/regulated-records/deno.json`, `supabase/functions/_shared/regulated-draft-request.ts`, `app/src/lib/forms/regulated-draft-request.test.ts`, and shared project documentation.

**Verification:** All 30 application tests, ESLint, TypeScript, and the Next.js production build passed. All 171 pgTAP checks passed after a clean local reset. The local Edge runtime loaded the function, and a temporary authenticated operator created revision 1, advanced it to revision 2, and received HTTP 409 for a stale retry; the local database was reset afterward. Hosted `regulated-records` version 1 is `ACTIVE` with JWT verification enabled. Live probes returned HTTP 204 for approved-origin preflight, 401 without authentication, and 403 for an unapproved origin. Hosted Supabase retained zero workflows, revisions, and upload reservations; no production record was created.

## 2026-12-01 — Canonical frontend submission snapshots for all forms

**Form-to-backend bridge:** Added one dependency-free collector for every current JSON form definition. It produces a canonical answer snapshot for scalar fields, fixed and repeating table rows, row types, and matrix marks while keeping photo evidence separate from answers. Blank dynamic rows and unchecked-only rows are omitted; fixed rows remain present so the database can enforce the exact published form version.

**Exact attachment identity:** Top-level photos keep their field id. Table photos are remapped from the browser's possibly sparse row indexes to the same compact zero-based rows stored in the answer snapshot, producing paths such as `checks.0.labelPhoto`. A photo also keeps its table row alive even when no text was entered, so evidence can never point at a missing answer row.

**Scope control:** Every rendered form now exposes the same submission snapshot internally, but this change does not enable regulated Save buttons or connect them to the service-only workflow. Receiving Documents retains its existing no-approval submission path. Login, reauthentication, and regulated workflow screens remain deferred to the owner-selected identity experience.

**Files:** `public/form-data.js`, `public/index.html`, `build-static.js`, `app/src/lib/forms/form-data.test.js`, `app/vitest.config.ts`, and shared project documentation.

**Hosting and verification:** Public deployment `dpl_3CAroEzunYPuEfLeM2fGbkL7vS1W` reached `READY`, received the production alias without error, and serves the module from `https://qa-forms-khaki.vercel.app/form-data.js`. The production page imports the collector as an ES module. All 26 application tests passed, including sparse-row attachment remapping and unchecked-checkbox pruning; ESLint, TypeScript, the Next.js production build, root static generation, and JavaScript syntax checking passed. No regulated save path or production record was created.

## 2026-12-01 — Exact row and column identity for attached photos

**Evidence address:** Added immutable `field_path` to regulated upload reservations, regulated revision attachments, and official record attachments while retaining the root `field_id` for grouping. Top-level and paper photos use one-segment paths; repeating-table photos use `tableId.zeroBasedRow.columnId`, so an auditor can distinguish files such as `checks.3.labelPhoto2` instead of seeing only “Checks.”

**Validation and propagation:** Reservation validation now proves that the root is a real table in the exact form version and that the terminal column is published as `photo` or `photos`. Scalar columns and malformed paths are rejected. Revision submission copies the path from the verified reservation; approval copies it to the official attachment through a compatibility trigger that also preserves Receiving Documents.

**Admin and upload service:** `regulated-uploads` accepts `fieldPath` (with simple `fieldId` compatibility for top-level fields). `admin-records` returns the path, and the protected completed-record view displays it next to the filename, media type, and size.

**Files/schema:** `supabase/migrations/20261202022000_attachment_field_paths.sql`, `supabase/tests/regulated_workflow_test.sql`, `supabase/functions/regulated-uploads/index.ts`, `supabase/functions/admin-records/index.ts`, admin application files, and shared project documentation.

**Verification:** A clean local reset applied all fourteen migrations. All 171 pgTAP checks passed, including exact-path columns, valid `checks.0.labelPhoto` reservation, scalar-column and malformed-path rejection, and preservation through final approval. All 20 application tests, ESLint, TypeScript, the Next.js production build, database lint, and all warning-level database advisors passed. Hosted migration `attachment_field_paths` applied successfully with zero workflows/reservations/attachments. Hosted `regulated-uploads` version 3 and `admin-records` version 5 are active. Admin deployment `dpl_3qoUEK6zwhkDvsjNYrSii9ibM5yw` reached `READY` with no alias error; an authenticated protected fetch returned HTTP 200 and the exact five-region/53-log zero-record state, while an unauthenticated request returned HTTP 302 to Vercel sign-in. Hosted Supabase reported all three path columns and no warning-level security, performance, or health issues. No fake production record was created.

## 2026-12-01 — Authenticated regulated photo upload service

**Narrow authenticated surface:** Added `regulated-uploads` with only `reserve` and `verify` actions. Supabase JWT verification stays enabled, the function calls `auth.getUser` rather than trusting actor ids in request JSON, and the database rechecks membership, workflow ownership/state, and published attachment fields. Only the approved production origin and local frontend origins receive CORS access.

**Object verification:** Reservation returns a short-lived signed URL for a private pending path. Verification downloads the object, detects JPEG/PNG/HEIC/HEIF from byte signatures instead of filename extension, checks the exact byte count and SHA-256, moves the object to its workflow-scoped final path, and calls the service-only database verifier. Retries recover safely when the move completed before the database call.

**Scope control:** The service does not expose draft save, submit, correction, signature, review, or approval. It is live but unused while the owner-selected login and reauthentication experience remain deferred.

**Files:** `supabase/functions/regulated-uploads/index.ts`, `supabase/functions/regulated-uploads/deno.json`, `supabase/functions/_shared/verified-image.ts`, `app/src/lib/uploads/verified-image.test.ts`, and shared project documentation.

**Verification:** All 20 application tests passed, including byte-signature detection and stable SHA-256, followed by ESLint, TypeScript, and the Next.js production build. The local Supabase Edge runtime loaded all dependencies and served the function; probes returned HTTP 403 for a bad origin, 401 without authentication, and 204 for approved-origin preflight. Hosted `regulated-uploads` version 2 is `ACTIVE` with JWT verification enabled. Live probes returned HTTP 401 without a token and 204 for approved-origin preflight. Hosted Supabase retained zero workflows, reservations, and regulated attachments, with no warning-level security, performance, or health issues.

## 2026-12-01 — Verified upload reservations for regulated evidence

**Evidence integrity:** Added server-only upload reservations scoped to one workflow, acting user, published field, file identity, and idempotency key. Reservations produce separate pending and final private Storage paths, expire after 30 minutes, and cannot be silently reused with changed metadata.

**Independent verification:** A trusted future upload service must download the object and match its media type, byte count, and SHA-256 against the reservation before marking it verified. Initial submission and corrections now accept only verified reservation ids. The database copies server-owned metadata into the immutable revision attachment and atomically consumes the reservation; raw browser metadata, cross-workflow ids, expired or unverified uploads, duplicates, and replay into another revision fail.

**Temporary file boundary:** Regulated photo reservations use the private bucket's existing JPEG, PNG, HEIC, and HEIF allowlist and 6 MB object limit (A023). Published top-level photo fields may be stricter. This does not settle D18 for other document types or form-specific requirements.

**Files/schema:** `supabase/migrations/20261202014500_regulated_verified_uploads.sql`, `supabase/tests/regulated_workflow_test.sql`, `CLAUDE.md`, and shared project documentation.

**Verification:** A clean local database reset applied all thirteen migrations. All 163 pgTAP checks passed, including service-only privileges, RLS, reservation idempotency, changed-request rejection, independent hash mismatch rejection, raw-metadata denial, atomic consumption, exact attachment identity/hash, and replay prevention across corrections. All 16 application tests, ESLint, TypeScript, and the Next.js production build passed. Database lint reported no errors or warnings, and all warning-level database advisors passed. Hosted migration `regulated_verified_uploads` applied successfully. Hosted Supabase confirmed forced RLS, zero reservations, authenticated-client denial, service-role-only reserve/verify access, and no warning-level security, performance, or health issues.

## 2026-12-01 — Exact-version validation for regulated answers

**Integrity boundary:** Added database-enforced validation for every regulated draft and submitted/corrected answer snapshot. Drafts remain partially fillable but reject unknown fields and invalid supplied values. Complete revisions additionally require every published required field, required table value, and fixed inspection row from the exact immutable `form_version_id`.

**Field coverage:** Validation covers text, dates, 24-hour times, finite numbers, booleans, published select/pass-fail options, table columns and row types, and canonical matrix marks/readings/initials. Display-only and photo fields cannot be embedded in answer JSON. Regulated form-field attachments must point to a published top-level photo field or a table that contains a photo column; paper-log attachments retain their dedicated `paperLog` identity.

**Enforcement:** Triggers run on workflow draft writes, immutable revision inserts, and regulated attachment inserts. The validator itself remains unavailable to authenticated browser roles; service code can call it for early feedback, but trigger enforcement does not depend on the caller remembering to do so.

**Files/schema:** `supabase/migrations/20261202011800_validate_regulated_form_answers.sql`, `supabase/tests/regulated_workflow_test.sql`, and shared project documentation.

**Verification:** A clean local database reset applied all twelve migrations. All 148 pgTAP checks passed, including partial drafts, exact-version unknown-field rejection, required submission data, real calendar dates, published options, fixed rows, matrix marks, validator privileges, trigger presence, and attachment field binding. All 16 application tests, ESLint, TypeScript, and the Next.js production build passed. Database lint reported no errors or warnings, and all warning-level database advisors passed. Hosted migration `validate_regulated_form_answers` applied successfully. Hosted Supabase confirmed the validator, all three enforcement triggers, authenticated-client denial, service-role access, zero workflow/revision rows, and no warning-level security, performance, or health issues.

## 2026-12-01 — Full regulated history in protected admin records

**Admin record detail:** Extended the existing completed-form view to show the full regulated history when an official snapshot came through the approval workflow. Each immutable revision shows its complete answer snapshot, actor, event time, origin, correction reason, prior hash, and revision hash. Separate evidence lists show review decisions, per-revision signatures, and the chronological audit trail.

**Protected bridge:** Extended `admin-records` to fetch only approved workflows linked to the fixed facility's official records, then retrieve their revisions, signatures, reviews, audit events, and active facility-member display names. Private attachment behavior remains unchanged: only short-lived signed view links are returned, never Storage paths.

**Compatibility:** Internal Receiving Documents records have no regulated workflow and continue to render exactly as before. The page adds history only when a linked approved workflow exists.

**Files:** `supabase/functions/admin-records/index.ts`, `app/src/lib/admin/records.ts`, `app/src/lib/admin/records.test.ts`, `app/src/app/admin/[[...path]]/page.tsx`, `app/src/app/globals.css`, and shared documentation.

**Verification:** All 16 application tests, ESLint, TypeScript, and the Next.js production build passed. The admin payload test verifies that an authenticated user's display name and exact revision history are bound to the official record. Hosted `admin-records` version 4 is active. Vercel deployment `dpl_HGx8nyTGZqVMMzJgJcm4M7CsjdwY` reached `READY` with no alias error. An authenticated protected fetch returned HTTP 200 and the exact five-region/53-log catalog with an honest zero-record state; an unauthenticated request returned HTTP 302 to Vercel SSO. No fake production record was created to simulate a history.

## 2026-12-01 — Regulated draft, revision, signature, and approval foundation

**Owner rules implemented:** Regulated records save first as attributable non-official drafts and become official only after human approval. The creator cannot approve the same revision. An approver may correct a rejected revision, but a different authorized QA/admin must approve that correction. Approved records are not editable while the post-approval amendment policy remains deferred.

**Workflow:** Added a regulated lifecycle header, append-only revision snapshots, per-revision signatures, review decisions, revision-bound attachment metadata, and append-only audit events. Draft save, initial submit, correction, and review/approval run as database transactions with organization-scoped idempotency and expected-revision conflict checks.

**Integrity:** Every revision carries `sha256(previous_hash || canonical_revision_json)` and the server-only verifier recomputes the full chain. Submission requires the template's hybrid paper-log photo. Fresh reauthentication must be within 60 seconds. Published revision evidence cannot be updated or deleted. Final approval atomically creates the immutable `log_records` snapshot already used by the admin browser.

**Security boundary:** All workflow tables use forced RLS and explicit grants. Creators can read their own records; QA/admin/auditor facility access requires AAL2. Authenticated browsers cannot execute any write or chain-verification transaction; the future login/API layer must authenticate, reauthenticate, verify uploaded objects, and then call the service-only functions.

**Files/schema:** `supabase/migrations/20261202004050_regulated_record_workflow.sql`, `supabase/tests/regulated_workflow_test.sql`, and shared project documentation.

**Verification:** A clean local reset applied all eleven migrations. All 134 pgTAP checks passed, including idempotent retry, stale-write rejection, required paper photo, rejection/correction history, independent approval, signature separation, immutable evidence, SHA-256 chain verification, RLS, and MFA visibility. All 15 application tests, ESLint, TypeScript, the Next.js production build, static generation, database lint, and all warning-level database advisors passed. Hosted migration `regulated_record_workflow` applied successfully. Hosted Supabase confirmed all six workflow tables with RLS, zero workflow/revision/signature/review/regulated-attachment/audit rows, no authenticated-client write execution, server-role execution enabled, and no warning-level security, performance, or health issues.

## 2026-12-01 — Complete five-region form catalog

**Owner direction:** Continue building the whole application after the Receiving Documents vertical slice. Expand the reusable form engine without redesigning the approved frontend or opening incomplete regulated submissions.

**Shared schema:** Expanded the strict Zod form-definition boundary from two pilot fields to all 13 field types currently used by the frontend. It validates nested tables, row types, layout clusters, matrices, notes, information blocks, and table-column references while rejecting unknown types and keys. The acceptance test loads all 53 files under `regions/*/logs/*.json`.

**Catalog:** Added a reproducible catalog generator and migration. The migration represents all five frontend regions, 53 stable templates, 53 region assignments, and one current immutable published version per template. Receiving Documents keeps its existing key and three-version history. The other 52 templates use the conservative regulated defaults: authenticated attribution, approval required, and a required hybrid paper-log photo. Their saving path remains disabled until the regulated workflow and owner-selected login are complete.

**Database model:** Extended template scope to preserve the frontend's existing `product` scope as well as `line` and `facility`. Missing display-order and category metadata use deterministic catalog-only fallbacks; the immutable JSON definitions remain byte-for-byte equivalent as parsed data.

**Files/schema:** `app/src/lib/forms/schema.ts`, `app/src/lib/forms/schema.test.ts`, `scripts/generate-form-catalog.mjs`, `supabase/migrations/20261202003348_publish_form_catalog.sql`, `supabase/tests/form_engine_test.sql`, `supabase/tests/tenancy_rls_test.sql`, and shared project documentation.

**Verification:** Local database reset applied all ten migrations. All 81 pgTAP checks passed, including five-region/53-template/53-assignment counts, version immutability, RLS isolation, and MFA rules. All 15 application tests passed, including the six form-schema checks across all 53 definitions. ESLint, TypeScript, the Next.js production build, static generation, database lint, and all warning-level database advisors passed. Hosted migration `publish_form_catalog` applied successfully. Hosted Supabase then reported 5 Northwest Frozen regions, 53 templates, 53 assignments, 53 published current versions, all 52 non-exception templates carrying the strict regulated defaults, and no warning-level security, performance, or health issues.

## 2026-12-01 — Receiving Documents end-to-end save and private photos

**Owner direction:** Build the whole application. Work proceeds as complete vertical slices so each stage is usable and testable before the same engine expands across the remaining 52 log definitions.

**Published rules:** Retired immutable Receiving Documents version 2 and published version 3 with 1–10 required JPEG, PNG, HEIC, or HEIF photos, limited to 6 MB each. These are documented as assumed pilot limits and can change only through a new version.

**Submission:** Enabled Save only for Receiving Documents in the approved frontend. It validates the typed uploader name and photo rules, requests short-lived signed upload URLs, uploads directly to private Supabase Storage, retries safely with one idempotency key, and reports success or an actionable error inline.

**Backend:** Added the private `qa-record-attachments` bucket, server-only public-submission rate events, service-role-only rate and commit transactions, attachment field identity, and the `receiving-documents-submit` Edge Function. The service restricts browser origins, rate-limits a secret-salted IP fingerprint, independently downloads and hashes every upload, moves verified objects out of the pending prefix, and atomically commits immutable record and attachment metadata.

**Admin:** Updated `admin-records` to issue 10-minute private viewing links without returning storage paths. Completed record pages show attachment thumbnails that open the original private image.

**Hosting:** Applied hosted migration `complete_receiving_documents_submission`; deployed `receiving-documents-submit` version 2 and `admin-records` version 3. Public deployment `dpl_2trqYcL5toLPiNHDmetHWo6TerzE` and protected admin deployment `dpl_FAkPJoCGKdvkUBA5TLriQbb29p8m` both reached `READY` without alias errors.

**Verification:** Local database reset applied all nine migrations. All 77 pgTAP checks and 14 application tests passed; lint, TypeScript, the Next.js production build, static generation, database lint, and database advisors passed. A local full-path test created a signed upload, stored a test image, verified its hash, committed one version-3 record with one attachment, and confirmed one private Storage object; the local database was reset afterward. The live public page visibly showed the connected Receiving Documents form and enabled Save action. The hosted submission service created a valid signed-upload request for the approved origin and rejected an unapproved origin with HTTP 403. Authenticated admin fetch loaded the Receiving Documents empty state; anonymous admin access redirected to Vercel sign-in. Hosted Supabase confirmed version 3, the 6 MB private bucket limit, 0 records, 0 attachments, 0 Storage objects, and no warning-level issues. Both Vercel projects reported no runtime errors after verification. No fake production record was created.

## 2026-12-01 — Protected recorded-form admin browser

**Owner decision:** Add an admin dashboard that follows the same region and log-folder structure as the public app but shows recorded, completed forms instead of blank templates. Protect it through Vercel while application login remains deferred.

**Database:** Added immutable `log_records` snapshots and `record_attachments` metadata with tenant-safe foreign keys, idempotency, forced RLS, reviewer-only AAL2 read policies, explicit grants, dashboard indexes, and update/delete protection. No anonymous read or direct client write path was opened.

**Dashboard:** Added a responsive Next.js browser for region → log type → recorded forms → completed form. It renders recorded answers against the exact form-version definition, shows attribution and timestamps, and provides honest empty states where no records exist.

**Protected bridge:** Added the server-only `admin-records` Supabase Edge Function. It validates a random bridge key, reads one facility with Supabase's server credential, and returns no public fallback. Only the hash is present in source; the raw key is stored as an encrypted Vercel environment variable.

**Boundary:** The dashboard browser and immutable storage foundation are implemented. The public form still cannot save, and private attachment upload/viewing, revisions, signatures, approvals, and audit events remain unfinished Phase 4 work.

**Hosting:** Created the separate Vercel project `qa-forms-admin` (`prj_4KCJAozmESzk9RMoSmaN1qOA7x8Y`) at `https://qa-forms-admin.vercel.app`. Vercel Authentication protects every deployment URL. The server-only bridge URL and key are stored as encrypted/sensitive environment variables; neither is shipped to browser JavaScript.

**Verification:** Local database reset, 62 pgTAP checks, 13 application tests, lint, TypeScript, production build, database lint, and database advisors passed. Hosted migration and Edge Function version 2 are active. Production deployment `dpl_BMRPEjq5GR7TZbbnoESYESXghnfi` reached `READY`; an anonymous request was redirected to Vercel sign-in, while an authenticated fetch loaded region → Receiving Documents → honest empty state. Hosted Supabase reported 0 records, 0 attachment rows, forced RLS on both tables, and no warning-level security, performance, or health issues. Vercel reported no production runtime errors after the live checks.

## 2026-12-01 — Approved frontend moved to Vercel

**Owner decision:** Use Vercel as the frontend host while preserving the approved root interface.

**Implementation:** Added `vercel.json` for the existing `build-static.js` generator and `_site/` output. Created Vercel project `qa-forms` and directly deployed the 222-file static build to `https://qa-forms-khaki.vercel.app`. GitHub linking was attempted but Vercel reported that its GitHub integration is not installed for this repository, so automatic deployments remain pending.

**Boundary:** This is the read-only frontend. Inputs and local photo previews are not durable records until the Supabase submission and private-storage flow is connected.

**Verification:** Local static generation and required-file checks passed; 11/11 application tests, lint, and TypeScript checks passed. Vercel production deployment `dpl_9Qrfmk1x1dokyndDShkrABbCjSDM` reached `READY` without an alias error, and the post-deploy production error scan was clean. Live-browser verification loaded all five regions, opened Receiving and Shipping, and opened Receiving Documents with the required-photo message and uploader-name field visible. The Save button remains intentionally disabled because persistence is not connected.

## 2026-12-01 — Hybrid paper-log photo requirement

**Owner decision:** During the hybrid rollout, every digital form with a paper counterpart must include at least one clear photo of the completed paper log. Forms explicitly marked `noPaper` are excluded.

**Receiving Documents:** This internal-tracking form has no separate paper version, so its template stores `paper_photo_required = false`. Its actual delivery-document image is now required. Immutable version 1 was retired unchanged and version 2 was published with the document-photo field required.

**Application and database:** Added required per-template `paper_photo_required` metadata, strengthened Receiving Documents schema validation, marked required photo areas in the approved frontend, and documented that a paper photo supplements rather than replaces the digital record controls.

**Storage boundary:** The frontend currently previews selected images only. Private Supabase Storage, durable upload, accepted formats, file-size limits, and server-side submission enforcement remain to be implemented before records can be saved.

**Verification:** Local reset applied all seven migrations; 47/47 pgTAP tests and 11/11 application tests passed. Lint, TypeScript checks, production build, database lint, and database advisors passed. Hosted `qa-forms` now reports version 1 retired unchanged, version 2 published with `document_photo_required = true`, and `paper_photo_required = false` for this `noPaper` form. Hosted security, performance, and health checks returned no warning or critical issues.

## 2026-12-01 — Receiving Documents uses provided-name attribution

**Owner decision:** For this internal-tracking form only, the required typed uploader name is sufficient and no login is required.

**Database:** Added required per-template `submission_identity` metadata with `authenticated_user` and `provided_name` choices; set Receiving Documents to `provided_name`. Future templates must choose explicitly.

**Boundary:** The typed name is attribution only. It is not a verified identity or electronic signature, and this exception does not apply to regulated forms.

**Open storage rule at that time:** The minimum was later resolved by A017 as at least one delivery-document photo. Accepted formats and file-size limits remain undecided, so durable uploads are not opened yet.

**Verification:** Local reset applied all six migrations; 45/45 pgTAP tests passed; database lint and advisors passed. Hosted query confirmed `submission_identity = provided_name`, `approval_required = false`, and `record_classification = internal_tracking`; hosted security, performance, and health checks returned no warning or critical issues.

## 2026-12-01 — Receiving Documents approval removed

**Owner decision:** A Receiving Documents entry is complete as soon as it saves successfully; no separate reviewer or QA approval is required.

**Database:** Added required per-template `approval_required` workflow metadata and set Receiving Documents to `false`. Future templates must choose this value explicitly so the internal exception cannot weaken regulated forms.

**Boundary:** This decision removes approval only. How the uploader is identified and how private files are uploaded remain open.

**Verification:** Local reset applied all five migrations; 44/44 pgTAP tests passed; database lint and advisors passed. Hosted query confirmed `approval_required = false`; hosted security, performance, and health checks returned no warning or critical issues.

## 2026-12-01 — Receiving Documents classified as internal tracking

**Owner decision:** Receiving Documents is a small personal-tracking exception and is not intended to serve as an FDA, FSIS, or other regulated compliance record.

**Database:** Added required form-template classification values `regulated_record` and `internal_tracking`; classified Receiving Documents as `internal_tracking`. Future templates must be classified explicitly.

**Effect:** Keep ordinary privacy, region access, immutable form-version, and data-loss protections. Do not automatically apply regulated-record approval, electronic-signature, retention, or audit-package rules to this form.

**Open workflow:** Whether Receiving Documents saves immediately or requires a lightweight review remains undecided.

**Verification:** Local reset applied all four migrations; 43/43 pgTAP tests passed; database lint and advisors passed. Hosted query confirmed `receiving-documents` is `internal_tracking`; hosted security, performance, and health checks returned no warning or critical issues.

## 2026-12-01 — Receiving Documents form-engine pilot

**Owner scope:** Began Phase 3 with Receiving & Shipping → Receiving Documents.

**Database:** Added `form_templates`, immutable `form_versions`, and `region_form_assignments`; enabled and forced RLS; granted authenticated clients read-only access; added operator region isolation and AAL2 access for QA/admin/auditor roles. Added the real Northwest Frozen facility configuration, the Receiving & Shipping region, and published Receiving Documents version 1 using the current frontend JSON. A follow-up migration added covering indexes for every new composite foreign key.

**Application:** Added a strict Zod schema for the two field types currently used by Receiving Documents (`photos` and `text`) plus form-specific checks requiring the documents photo field and required uploader-name field. The approved root frontend remains visually unchanged.

**Integrity:** Published definitions cannot be edited or deleted. A published version may only be retired without changing its contents; future changes create a new numbered version. Direct anonymous submissions and uploads were intentionally not added while login remains deferred.

**Hosted verification:** The `qa-forms` project contains one Receiving Documents template, published version 1, assigned to `RECEIVING-SHIPPING` at display order 1.5. All hosted security, performance, and health checks completed with no warning or critical findings. Remaining informational notices are expected for unused indexes on a new empty project and the default Auth connection setting.

**Local verification:** Database reset applied all three migrations; 42/42 pgTAP tests passed; 10/10 application tests passed; ESLint, TypeScript, production build, database lint, and database advisors passed.

**Files:** `supabase/migrations/20261201220701_receiving_documents_form_engine.sql`, `supabase/migrations/20261201221203_add_form_engine_fk_indexes.sql`, `supabase/seed.sql`, `supabase/tests/form_engine_test.sql`, `app/src/lib/forms/schema.ts`, `app/src/lib/forms/schema.test.ts`, and the shared documentation.

## 2026-12-01 — Hosted `qa-forms` Supabase project created

**Project:** Created the dedicated `qa-forms` project in the Northwest Frozen organization, West Coast (`us-west-1`). Project reference: `fhmcntcvvcwxmikipjgu`.

**Schema:** Applied hosted migration `phase_2_auth_tenancy`, creating organizations, facilities, dynamic regions, profiles, facility memberships, region assignments, and server-only operator login state.

**Security:** All seven public tables have row-level security enabled. Client grants are explicit; sensitive login lockout state is server-only. Supabase security, performance, and health checks completed with no warning or critical issues. Informational notices were limited to an empty project's unused indexes and an Auth connection setting relevant only when scaling compute.

**Application:** Added the hosted URL and publishable key to ignored `app/.env.local`. Updated the safe health route to call Supabase Auth's public health endpoint because the Data API schema root now requires a secret key. No server secret was stored, and deferred login/admin routes remain unavailable until authentication is designed.

**Existing projects:** NutriLabel, nutrilabel-staging, and NLv4 were not modified.

**Verification:** Hosted migration listed successfully; seven expected public tables exist with RLS enabled; all Supabase issue checks completed with no warning or critical findings; live `GET /api/health` returned `{"status":"ok","supabase":true}`; ESLint, TypeScript, all 7 application tests, and the production build passed after the health-route update.

## 2026-12-01 — Hosted Supabase selected for MVP

**Decision:** The MVP backend will use hosted Supabase so authorized users can access it beyond the local development computer.

**Account check:** The connected Northwest Frozen organization currently exposes three active projects: NutriLabel, nutrilabel-staging, and NLv4. They are unrelated and will not be reused or modified for QA Forms v2.

**Next control:** Create a separate QA Forms v2 Supabase project only after confirming the organization and any quoted cost.

**Database:** No hosted project or schema was changed in this documentation update.

## 2026-12-01 — MVP administrator roles combined

**Decision:** The owner will perform both the primary and backup administrator roles during the MVP.

**Release limitation:** This does not provide independent backup coverage. A separate person must be named and trained before the application is considered production-ready.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Primary system administrator confirmed

**Decision:** The owner will serve as the primary system administrator for the first release, including responsibility for users, forms, and system settings.

**Open item:** A separate backup administrator or maintainer must be named before production launch so operations do not depend on one person.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Audit-export visibility policy deferred

**Open policy:** It is not yet decided whether normal audit packages contain only approved official records or may also contain drafts and rejected submissions.

**Preparation:** Preserve every lifecycle state separately. Export scope must be explicit and permission-controlled so unofficial work is never silently presented as an official record.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Complete audit-package export required

**Decision:** Authorized users must be able to export selected records as a complete inspection package containing readable PDFs, audit history, and linked attachments.

**Integrity control:** Record the person who created the export, export time, filters, included records and files, and an integrity manifest/checksum so the delivered package can be verified.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Record-retention periods unknown

**Finding:** A company retention schedule defining how long each record category must be kept is not yet available.

**Interim safeguard:** Do not automatically delete official records, revisions, audit events, or attachments. Future retention rules must be configurable by record category and support a legal hold that prevents disposal.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Attachment rules deferred

**Open design:** The owner will decide later which forms and situations require attachments and which allow them optionally.

**Preparation:** Attachment requirements, permitted file types, and size limits will be versioned configuration. A later rule change must not alter the requirements that applied to an older record revision.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Record attachments required

**Decision:** Records must support photos, scanned documents, certificates, and other file attachments.

**Integrity control:** Each stored attachment must remain tied to the applicable record revision and retain its uploader, upload time, original filename, media type, size, and integrity checksum. Replacement or removal must not erase the historical attachment trail.

**Open design:** Which forms require attachments, when they are mandatory, allowed file types, and size limits remain to be selected.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Alert and escalation design deferred

**Open design:** The owner will define notifications and escalation for overdue records and out-of-limit results later.

**Preparation:** Preserve the due time, completion time, evaluation result, and responsible roles needed for future alerts. Adding notifications later must not require changing historical records.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Late-entry policy deferred

**Open policy:** The owner will decide later whether employees may complete a missed scheduled record after its required time and what justification will be required.

**Interim safeguard:** Store the event time and actual entry time separately. Do not provide silent backdating or overwrite the system-recorded timestamps.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Shared devices confirmed for first release

**Decision:** Employees will initially enter records on shared company tablets or computers.

**Identity control:** The application must attribute every entry, submission, correction, rejection, and approval to the individual person acting. A shared device or device session must never be treated as the person's identity or signature.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — First release limited to one facility

**Decision:** The first release will be used at one physical facility.

**Design response:** Keep the existing organization/facility separation in the backend so another facility can be added later without rebuilding the records model, but do not add unnecessary multi-facility controls to the initial interface.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Parallel rollout duration deferred

**Status:** Paper-and-digital parallel operation remains confirmed, but the owner will select its duration and exit criteria later.

**Interim safeguard:** Do not retire paper forms until the owner sets the criteria and an authorized QA decision confirms they have been met.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Parallel paper and digital rollout confirmed

**Decision:** During initial rollout, employees will use the approved paper forms and the application in parallel.

**Open item:** The duration and exit criteria have not yet been selected. Paper must not be retired merely because the application is available.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Post-approval correction policy deferred

**Open policy:** The owner wants to keep open both direct correction of an approved record and correction through a separately linked amendment.

**Interim safeguard:** Do not add direct-edit access for approved records until the policy and regulatory controls are resolved. Preserve the original data and design the record model so controlled amendments can be added without rebuilding it.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Approved form sources located

**Owner confirmation:** The existing frontend was built from approved paper forms.

**Source location:** RM1 copies of forms 045, 060, 064, 074, 091, and 095 are present as PDFs under `E:\\QA_docs`, organized by product.

**Control:** Before release, each backend form version and its limits, frequency, and corrective-action behavior must be cross-checked against the applicable approved source document. The frontend alone is not treated as the permanent regulatory source of truth.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Connectivity remains unconfirmed

**Finding:** Reliable Wi-Fi throughout production, freezer, receiving, and shipping areas is not yet confirmed.

**Design response:** Continue treating plant connectivity as unreliable until a site survey proves otherwise. Offline draft support remains scheduled immediately after the immutable-record phase so temporary outages do not cause employees to lose work.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Owner decision — Regions are retired, never deleted

**Decision:** An unused region is retired and hidden from new work. It is never deleted, and historical records permanently retain their original region reference.

**Implementation:** The Phase 2 schema already uses restrictive foreign keys and retirement fields; application delete access will not be added.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Owner decision — Independent approval after approver correction

**Decision:** When an approver corrects a submitted record, a different authorized person must approve the corrected revision. The correcting person cannot approve their own changes.

**Implementation timing:** Phase 4 approval transaction, actor-separation constraint, and authorization tests.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Owner decision — Approver correction workflow

**Decision:** An approver may correct a rejected submitted record instead of returning it to the original entrant.

**Integrity rule:** The original submitted revision remains unchanged. The system must record the correction reason, changed fields, correcting person, and timestamps in a new revision.

**Approval:** A different authorized person must approve the corrected revision, as recorded in the newer decision above.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Owner decision — Independent official-record approval

**Decision:** QA, admins, or a designated trained verifier may approve an official record. The person who entered the record may never approve that same record.

**Implementation timing:** Phase 4 database approval transaction and authorization tests.

**Database:** No schema or data changes in this documentation update.

## 2026-12-01 — Owner decision — Login design deferred

**Reason:** The owner will select the login experience later.

**Changes:**

- Marked operator and staff login as deferred.
- Kept the existing local authentication routes and database controls as disconnected provisional scaffolding.
- Directed future Codex and Claude work not to connect, expand, or treat the provisional login flow as production-approved without new owner direction.

**Database:** No schema or data changes.

**Verification:** Documentation-only decision update; `git diff --check` is run with the handoff checks.

## 2026-12-01 — Codex — Phase 2 secure backend foundation

**Reason:** Begin the real backend without changing the approved frontend, while allowing regions to change and preparing for attributable, human-approved regulated records.

**Changes:**

- Added the first database migration for organizations, facilities, configurable regions, profiles, facility roles, region assignments, and durable operator login lockout state.
- Enabled and forced RLS on every Phase 2 table, revoked default client privileges, granted only required reads, and kept provisioning/lockout functions server-only.
- Added two synthetic development organizations and the five current Northwest Frozen regions without adding people, credentials, or production records.
- Disabled public sign-up, enabled local TOTP, and required secure password changes.
- Added operator username/PIN login, logout, current-user access, server-only admin user creation, credential validation, MFA enforcement, and cleanup if database provisioning fails.
- Added pgTAP tenant/MFA tests, application tests, CI database verification, regulatory design documentation, and the approved draft-to-human-approval decision.

**Database:** `20261201192327_phase_2_auth_tenancy.sql`. No hosted or production database was changed.

**Verification:** Local database reset and seed passed; pgTAP passed 25/25 checks; database schema lint found no errors; Supabase security advisor found no issues; performance advisor found no warnings; ESLint passed; TypeScript passed; Vitest passed 7/7 tests; the Next.js production build passed. A synthetic operator login returned HTTP 200, `/api/auth/me` exposed only assigned RM1, logout returned HTTP 200, five invalid PINs returned 401, and the sixth returned 429. The database was reset afterward to remove the synthetic identity.

**Known gaps:** The approved frontend is not yet wired to these APIs. The two-minute shared-iPad lock screen, staff TOTP enrollment/challenge UI, first-admin bootstrap procedure, and live admin screen remain Phase 2 work. Exact official-record approver roles remain assumed until owner confirmation.

## 2026-12-01 — Codex — Restored the approved v2 frontend as the product UI

**Reason:** The owner clarified that the task is to build a backend for the existing v2 frontend, not create a replacement interface.

**Changes:**

- Removed the temporary Next.js home-page shell and its shell-only UI files.
- Kept the Supabase clients, authentication proxy foundation, environment validation, health route, tests, CI, and local Supabase configuration.
- Removed the shell-specific Playwright test and browser CI job; backend linting, type checks, unit tests, and production builds remain in CI.
- Updated shared project memory, architecture, feature status, decisions, and run instructions so future Codex and Claude work preserves the approved root frontend.

**Database:** No schema or data changes.

**Verification:** ESLint passed; TypeScript passed; Vitest passed 2/2 tests; the Next.js production build passed and contains only `/_not-found` plus `/api/health`; the approved frontend returned HTTP 200 at port 8080 and did not contain the removed `Foundation build` shell.

## 2026-11-30 — Codex — Phase 1 foundation and shared project memory

**Reason:** Begin the production backend rebuild while keeping all work understandable to Codex, Claude, and future contributors.

**Changes:**

- Added cross-agent maintenance rules in `CLAUDE.md` and `AGENTS.md`.
- Added the canonical feature map, architecture, and decisions record under `docs/`.
- Scaffolded the production Next.js application in `app/` while preserving the root demo.
- Added exact, locked dependencies for Supabase SSR, the UI stack, validation, unit testing, and browser testing.
- Initialized the local Supabase CLI configuration in `supabase/`.
- Added request-scoped Supabase browser/server/proxy clients and a safe backend health endpoint.
- Added a temporary Phase 1 app shell, unit test, Playwright smoke test, and CI workflow. The temporary shell was removed on 2026-12-01 after owner clarification.

**Database:** No domain migration was added. Tenancy/auth tables belong to Phase 2.

**Verification:**

- Clean Node 24 Linux container from the committed lockfile: `npm ci` completed with 0 vulnerabilities; ESLint passed; TypeScript passed; Vitest passed 2/2 tests; the Next.js production build completed successfully.
- Local Playwright Chromium run at the iPad viewport: 1/1 smoke test passed.
- Local Supabase 3.4.0 stack started successfully on isolated ports `56420–56429`.
- Disabled the optional local Supabase analytics collector after Vector could not reach Docker Desktop's log socket; database, Auth, Storage, Realtime, Studio, and the Data API remained healthy.
- Next.js was launched with the generated local publishable key without writing secrets to git. `GET /api/health` returned `200`, `status: ok`, and `supabase: true`; the home page returned `200` and rendered Regions.
- Windows-local Vitest could not load its downloaded native bundler because of Application Control. The suite was run successfully in the clean Linux/CI environment instead; security controls were not weakened.
- A later Windows-only repeat of `next build`, after all local Supabase containers were running, exhausted the machine's available Node heap during type checking. The clean Node 24 container build had already passed from the committed lockfile, so no security settings or unrelated containers were changed to force a second local build.

**Known gaps:** No hosted v2 Supabase project, no authentication, no domain tables, and no persistent form submissions yet. These are intentionally deferred by the phased build plan. Remote GitHub Actions has not run until the changes are pushed.
