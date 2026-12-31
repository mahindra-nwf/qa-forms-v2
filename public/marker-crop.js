/* Magnet (ArUco marker) page crop, in the browser.
   A port of the OCR laptop's pipeline/scan_markers.py (the crop) and the picture checks of
   pipeline/check.py (E:\ocr). Keep the two in step: same constants, same steps.
   Needs OpenCV.js 4.10 (window.cv). Not ported: the checks that need the laptop's text model
   (writing past the magnets, hardly any text) and turning the page upright; the laptop still
   does those when it reads the page.

   MarkerCrop.run(canvas) -> { verdict: 'good'|'retake', reasons, notes, metrics, page (canvas), corners, ms } */
(function () {
  'use strict';
  // --- scan_markers.py ---
  const DETECT_SIDE = 2000;                 // detection resolution (long side)
  const MARKER_IDS = [0, 1, 2, 3];          // the printed set; any order, any corner
  const CODE_BITS = {                       // 4x4 bits of DICT_4X4_50 ids 0-3 (from cv2.aruco.generateImageMarker)
    0: '1011010100110010', 1: '0000111110011010', 2: '0011001100101101', 3: '1001100101000110',
  };
  const MISSING_GRAY = 128;                 // fill for page areas outside the photo
  const MISSING_MIN = 0.005;                // >= 0.5% of the page outside the photo -> flag
  const PAD_4 = 0.015, PAD_3 = 0.05;        // margin around the magnet frame (4 found / one calculated)
  const MARKER_MM = 25.4;                   // printed black square: 1 inch
  const PAPERS = [['A4', 210.0, 297.0], ['Letter', 215.9, 279.4]];
  const EDGE_CHROMA = 6, EDGE_DARK = 25, EDGE_KEEP = 0.008, EDGE_INSIDE = 0.10;
  // --- check.py ---
  const FOCUS_MIN = 150, DARK_MAX = 85, GLARE_MAX = 0.03, MIN_PAGE_PX = 600;
  // not in check.py (2026-12-31): sharpness in the weakest direction, and the middle grey of a page that is mostly paper.
  // 76 real photos: weakest direction 211+ (one unreadable page 57), middle grey 119+; hand shake of 1.3% of the page: under 130
  const SHAKE_MIN = 150, PAPER_GREY = 100;
  const MIN_PAGE = 0.25, EDGE = 0.01;       // no magnets: page under 25% of the photo = too far; corner within 1% of the border = cut off
  // --- scan.py (no magnets: find the page by its edges) ---
  const WORK = 1000;                        // long side used for detection
  // one wrong corner (pulled out to a sheet underneath): rebuild it from the other three (owner, 2026-12-17)
  const PAPER = [0.707, 0.773];             // short/long side of A4 and Letter
  const L_ANGLE = 7.0, L_RATIO = 0.06;      // the three good corners: angle within 7 degrees of square, side ratio near a paper
  const FIX_SUPPORT = 0.5, FIX_NEAR = 0.6, FIX_GAIN = 0.05;  // the rebuilt sides must sit on real page edges
  const SHEET_ANGLE = 10, SHEET_RATIO = 0.08;  // final outline: every corner within 10 degrees of square, sides near A4/Letter, else warn

  // ---------- small geometry helpers (3x3 homographies as 9 numbers, row-major) ----------
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const mean = pts => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  const applyH = (H, p) => { const w = H[6] * p[0] + H[7] * p[1] + H[8]; return [(H[0] * p[0] + H[1] * p[1] + H[2]) / w, (H[3] * p[0] + H[4] * p[1] + H[5]) / w]; };
  function invH(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
    return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map(v => v / det);
  }
  const area = q => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
  function ptsMat(pts, type = cv.CV_32FC2) { return cv.matFromArray(pts.length, 1, type, pts.flat()); }
  function persp(src, dst) { const a = ptsMat(src), b = ptsMat(dst), M = cv.getPerspectiveTransform(a, b); const H = [...M.data64F]; [a, b, M].forEach(m => m.delete()); return H; }
  function homography(src, dst) {
    const a = ptsMat(src), b = ptsMat(dst), M = cv.findHomography(a, b, 0);
    const H = M.rows === 3 ? [...M.data64F] : null; [a, b, M].forEach(m => m.delete()); return H;
  }

  // ---------- finding the markers ----------
  let detector = null, codes = null;
  function getDetector() {
    if (!detector) {
      const params = new cv.aruco_DetectorParameters();
      params.cornerRefinementMethod = cv.CORNER_REFINE_SUBPIX ?? 1;
      detector = new cv.aruco_ArucoDetector(cv.getPredefinedDictionary(cv.DICT_4X4_50), params, new cv.aruco_RefineParameters(10, 3, true));
    }
    return detector;
  }
  function getCodes() {  // our 4 codes in all 4 rotations
    if (!codes) {
      codes = [];
      for (const id of MARKER_IDS) {
        let g = []; for (let r = 0; r < 4; r++) g.push([...CODE_BITS[id].slice(r * 4, r * 4 + 4)].map(Number));
        for (let k = 0; k < 4; k++) { codes.push([id, g.flat()]); g = g[0].map((_, c) => g.map(row => row[3 - c])); }  // rot90 (counter-clockwise)
      }
    }
    return codes;
  }
  function readQuad(gray, quad) {  // warp a candidate square and read it as one of our markers (id or null)
    const cell = 12, S = 6 * cell, H = persp(quad, [[0, 0], [S, 0], [S, S], [0, S]]);
    const M = cv.matFromArray(3, 3, cv.CV_64F, H), w = new cv.Mat(), t = new cv.Mat();
    cv.warpPerspective(gray, w, M, new cv.Size(S, S));
    cv.threshold(w, t, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    const cells = [];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) {
      let s = 0, n = 0;
      for (let y = r * cell + cell / 4; y < (r + 1) * cell - cell / 4; y++) for (let x = c * cell + cell / 4; x < (c + 1) * cell - cell / 4; x++) { s += t.data[y * S + x]; n++; }
      cells.push(s / n > 127 ? 1 : 0);
    }
    [M, w, t].forEach(m => m.delete());
    const at = (r, c) => cells[r * 6 + c];
    let ring = 0; for (let i = 0; i < 6; i++) ring += at(0, i) + at(5, i); for (let i = 1; i < 5; i++) ring += at(i, 0) + at(i, 5);
    if (ring / 20 > 0.15) return null;  // the outer ring must be black
    const bits = []; for (let r = 1; r < 5; r++) for (let c = 1; c < 5; c++) bits.push(at(r, c));
    const scored = getCodes().map(([id, code]) => [code.reduce((s, b, i) => s + (b !== bits[i]), 0), id]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const best = scored[0], second = scored.find(x => x[1] !== best[1]) || [99, null];
    return best[0] <= 2 && second[0] - best[0] >= 3 ? best[1] : null;
  }
  function secondPass(gray, have) {  // marker squares the standard detector missed (blur, shadow)
    const found = [], h = gray.rows, w = gray.cols;
    for (const block of [31, 51, 81]) {
      const t = new cv.Mat(), cnts = new cv.MatVector(), hier = new cv.Mat();
      cv.adaptiveThreshold(gray, t, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, block, 7);
      cv.findContours(t, cnts, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
      for (let i = 0; i < cnts.size(); i++) {
        const c = cnts.get(i), a = cv.contourArea(c);
        if (!(0.0004 * h * w < a && a < 0.05 * h * w)) { c.delete(); continue; }
        const hull = new cv.Mat(); cv.convexHull(c, hull, false, true); c.delete();
        let q = null;
        for (const eps of [0.03, 0.05, 0.08]) {
          const ap = new cv.Mat(); cv.approxPolyDP(hull, ap, eps * cv.arcLength(hull, true), true);
          if (ap.rows === 4) { q = []; for (let j = 0; j < 4; j++) q.push([ap.data32S[2 * j], ap.data32S[2 * j + 1]]); }
          ap.delete(); if (q) break;
        }
        hull.delete();
        if (!q) continue;
        const sides = q.map((p, j) => dist(p, q[(j + 1) % 4]));
        if (Math.min(...sides) < 0.5 * Math.max(...sides)) continue;
        const ctr = mean(q);
        if ([...have, ...found].some(([, c2]) => dist(ctr, mean(c2)) < Math.max(...sides))) continue;
        const id = readQuad(gray, q);
        if (id !== null) found.push([id, q]);
      }
      [t, cnts, hier].forEach(m => m.delete());
    }
    return found;
  }
  function findMarkers(rgba) {  // [[id, 4 corners in full-image pixels]] for our ids only
    const h = rgba.rows, w = rgba.cols, k = Math.min(1, DETECT_SIDE / Math.max(h, w));
    const small = new cv.Mat(), gray = new cv.Mat();
    if (k < 1) cv.resize(rgba, small, new cv.Size(Math.trunc(w * k), Math.trunc(h * k)), 0, 0, cv.INTER_AREA); else rgba.copyTo(small);
    cv.cvtColor(small, gray, cv.COLOR_RGBA2GRAY);
    const corners = new cv.MatVector(), ids = new cv.Mat(), rej = new cv.MatVector();
    getDetector().detectMarkers(gray, corners, ids, rej);
    let have = [];
    for (let i = 0; i < ids.rows; i++) {
      const id = ids.data32S[i], m = corners.get(i), d = m.data32F;
      if (MARKER_IDS.includes(id)) have.push([id, [[d[0], d[1]], [d[2], d[3]], [d[4], d[5]], [d[6], d[7]]]]);
      m.delete();
    }
    if (have.length < 4) have = have.concat(secondPass(gray, have));
    [small, gray, corners, ids, rej].forEach(m => m.delete());
    return have.map(([id, c]) => [id, c.map(p => [p[0] / k, p[1] / k])]);
  }

  // ---------- the page frame ----------
  function rotFit(pts, center, side) {  // square of known side and centre that best matches 4 points
    const base = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [x * side / 2, y * side / 2]);
    const m = [[0, 0], [0, 0]];
    base.forEach((b, i) => { const q = [pts[i][0] - center[0], pts[i][1] - center[1]]; for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) m[r][c] += b[r] * q[c]; });
    const ang = Math.atan2(m[0][1] - m[1][0], m[0][0] + m[1][1]), co = Math.cos(ang), si = Math.sin(ang);
    return base.map(([x, y]) => [x * co - y * si + center[0], x * si + y * co + center[1]]);
  }
  function inferFourth(cs) {  // 3 markers seen: model the flat page (A4/Letter, 1-inch magnets) and read off the 4th corner
    const centers = cs.map(mean);
    let best = null;
    for (const [paper, sw0, lh0] of PAPERS) for (const extra of [0, 10, 20, 30, 45]) {
      const sw = sw0 + extra, lh = lh0 + extra;
      for (let v = 0; v < 3; v++) {
        const others = [0, 1, 2].filter(i => i !== v);
        for (const [a, b] of [others, [...others].reverse()]) for (const [wa, hb] of [[sw, lh], [lh, sw]]) {
          const modelC = { [v]: [0, 0], [a]: [wa, 0], [b]: [0, hb] };
          const guess = [centers[a][0] + centers[b][0] - centers[v][0], centers[a][1] + centers[b][1] - centers[v][1]];
          let H = persp([centers[v], centers[a], guess, centers[b]], [modelC[v], modelC[a], [wa, hb], modelC[b]]);
          const src = [];
          for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) src.push(centers[i]);
          for (let i = 0; i < 3; i++) src.push(...cs[i]);
          let dst = null;
          for (let it = 0; it < 10; it++) {
            const model = [0, 1, 2].map(i => rotFit(cs[i].map(p => applyH(H, p)), modelC[i], MARKER_MM));
            dst = [];
            for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) dst.push(modelC[i]);
            for (let i = 0; i < 3; i++) dst.push(...model[i]);
            H = homography(src, dst);
            if (!H) break;
          }
          if (!H) continue;
          const err = Math.sqrt(src.reduce((s, p, i) => { const g = applyH(H, p); return s + (g[0] - dst[i][0]) ** 2 + (g[1] - dst[i][1]) ** 2; }, 0) / src.length);
          if (!best || err < best[0]) best = [err, applyH(invH(H), [wa, hb]), `${paper}+${extra}mm`];
        }
      }
    }
    return best ? { fourth: best[1], paper: best[2], fitErrorMm: Math.round(best[0] * 100) / 100 } : null;
  }
  function pageCorners(found) {  // frame through the marker centres, TL,TR,BR,BL by position; 3+ markers
    if (found.length > 4) found = [...found].sort((x, y) => area(y[1]) - area(x[1])).slice(0, 4);
    if (found.length < 3) return null;
    const cs = found.map(([, c]) => c), centers = cs.map(mean);
    let pts = centers.slice(), real = centers.map(() => true), paper = null;
    if (cs.length === 3) {
      const inf = inferFourth(cs);
      let fourth;
      if (inf) { fourth = inf.fourth; paper = inf.paper; } else {  // fall back: complete the parallelogram
        const d = [0, 1, 2].map(i => dist(centers[(i + 1) % 3], centers[(i + 2) % 3]));
        const v = d.indexOf(Math.max(...d)), a = (v + 1) % 3, b = (v + 2) % 3;
        fourth = [centers[a][0] + centers[b][0] - centers[v][0], centers[a][1] + centers[b][1] - centers[v][1]];
      }
      pts.push(fourth); real.push(false);
    }
    const c = mean(pts);
    const order = pts.map((p, i) => [Math.atan2(p[1] - c[1], p[0] - c[0]), i]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    pts = order.map(i => pts[i]); real = order.map(i => real[i]);
    const sums = pts.map(p => p[0] + p[1]), start = sums.indexOf(Math.min(...sums));
    pts = [...pts.slice(start), ...pts.slice(0, start)]; real = [...real.slice(start), ...real.slice(0, start)];
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    if (area(pts) < 0.05 * ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) + 1)) return null;  // in a line
    return { quad: pts, real, paper };
  }

  // ---------- flatten, paint out the magnets, grey the missing parts ----------
  function warp(src, quad, pad) {
    const [tl, tr, br, bl] = quad;
    const W = Math.trunc((dist(tr, tl) + dist(br, bl)) / 2), H = Math.trunc((dist(bl, tl) + dist(br, tr)) / 2);
    const px = W * pad, py = H * pad;
    const M = persp(quad, [[px, py], [W + px, py], [W + px, H + py], [px, H + py]]);
    const size = new cv.Size(Math.trunc(W + 2 * px), Math.trunc(H + 2 * py));
    const Mm = cv.matFromArray(3, 3, cv.CV_64F, M), out = new cv.Mat();
    cv.warpPerspective(src, out, Mm, size, cv.INTER_CUBIC, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255));
    Mm.delete();
    return { page: out, M };
  }
  function percentile(sorted, p) {  // numpy's default (linear)
    const x = (sorted.length - 1) * p / 100, lo = Math.floor(x), hi = Math.ceil(x);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (x - lo);
  }
  function paintOut(page, M, found, grow = 1.15) {
    const d = page.data, n = d.length / 4, paper = [0, 0, 0];
    for (let ch = 0; ch < 3; ch++) {  // 90th percentile of each colour (histogram: exact for 8-bit values)
      const hist = new Uint32Array(256); for (let i = ch; i < d.length; i += 4) hist[d[i]]++;
      const at = r => { let s = 0; for (let v = 0; v < 256; v++) { s += hist[v]; if (s > r) return v; } return 255; };
      const x = (n - 1) * 0.9, lo = Math.floor(x);
      paper[ch] = Math.trunc(at(lo) + (at(Math.ceil(x)) - at(lo)) * (x - lo));
    }
    for (const [, c] of found) {
      const ctr = mean(c);
      const q = c.map(p => applyH(M, [(p[0] - ctr[0]) * grow + ctr[0], (p[1] - ctr[1]) * grow + ctr[1]]).map(Math.trunc));
      const m = ptsMat(q, cv.CV_32SC2);
      cv.fillConvexPoly(page, m, new cv.Scalar(paper[0], paper[1], paper[2], 255));
      m.delete();
    }
  }

  // ---------- trim the safety margin back to the paper edge ----------
  function edgeOffset(strip, h, w, goneAny) {  // strip: Float32 Lab rows from inside the page outwards; row of the paper edge or null
    if (h < 8 || w < 20 || goneAny) return null;
    const c0 = Math.trunc(w * 0.15), c1 = Math.trunc(w * 0.85), cw = c1 - c0;
    const sub = new Float32Array(h * cw * 3);
    for (let r = 0; r < h; r++) sub.set(strip.subarray((r * w + c0) * 3, (r * w + c1) * 3), r * cw * 3);
    const m = cv.matFromArray(h, cw, cv.CV_32FC3, sub), b = new cv.Mat();
    cv.GaussianBlur(m, b, new cv.Size(5, 5), 0);
    const cols = b.data32F.slice(); [m, b].forEach(x => x.delete());
    const top = Math.max(3, Math.trunc(h / 6)), med = new Float32Array(cw * 3), tmp = new Float32Array(top);
    for (let j = 0; j < cw * 3; j++) {  // paper colour per column = median of the inside rows
      for (let r = 0; r < top; r++) tmp[r] = cols[r * cw * 3 + j];
      tmp.sort(); med[j] = top % 2 ? tmp[(top - 1) / 2] : (tmp[top / 2 - 1] + tmp[top / 2]) / 2;
    }
    const far = new Uint8Array(h * cw);
    for (let r = 0; r < h; r++) for (let j = 0; j < cw; j++) {
      const o = (r * cw + j) * 3, pj = j * 3;
      const chroma = Math.hypot(cols[o + 1] - med[pj + 1], cols[o + 2] - med[pj + 2]), darker = med[pj] - cols[o];
      far[r * cw + j] = chroma > EDGE_CHROMA || darker > EDGE_DARK ? 1 : 0;
    }
    const found = []; let steps = 0;
    for (let j = 0; j < cw; j += 3) {
      steps++;
      let cnt = 0; const rest = new Float32Array(h);
      for (let r = h - 1; r >= 0; r--) { cnt += far[r * cw + j]; rest[r] = cnt / (h - r); }
      for (let r = Math.trunc(h / 6) + 1; r < h; r++) if (rest[r] > 0.85 && far[r * cw + j]) { if (h - r >= 4) found.push(r); break; }
    }
    if (found.length < 0.6 * steps) return null;  // edge not clear along most of the side
    return Math.trunc(percentile(found.sort((a, b) => a - b), 90));
  }
  function trimMargins(page, goneInFrame, padX, padY) {
    const H = page.rows, W = page.cols, rgb = new cv.Mat(), lab8 = new cv.Mat();
    cv.cvtColor(page, rgb, cv.COLOR_RGBA2RGB); cv.cvtColor(rgb, lab8, cv.COLOR_RGB2Lab);
    const L = lab8.data.slice(); [rgb, lab8].forEach(m => m.delete());  // copy first: edgeOffset makes new Mats, which reuse the freed memory
    const ix = Math.trunc(W * EDGE_INSIDE), iy = Math.trunc(H * EDGE_INSIDE), keepX = Math.trunc(W * EDGE_KEEP), keepY = Math.trunc(H * EDGE_KEEP);
    const box = [0, 0, W, H], trimmed = [];
    // strip rows go from inside the frame to the photo edge; px(r, j) = page pixel index
    const sides = {
      top: [padY + iy, W, (r, j) => (padY + iy - 1 - r) * W + j],
      bottom: [padY + iy, W, (r, j) => (H - padY - iy + r) * W + j],
      left: [padX + ix, H, (r, j) => j * W + (padX + ix - 1 - r)],
      right: [padX + ix, H, (r, j) => j * W + (W - padX - ix + r)],
    };
    for (const [side, [n, w, px]] of Object.entries(sides)) {
      const h = Math.min(n, side === 'top' || side === 'bottom' ? H : W);
      const strip = new Float32Array(h * w * 3); let goneAny = false;
      for (let r = 0; r < h; r++) for (let j = 0; j < w; j++) {
        const i = px(r, j);
        strip.set([L[i * 3], L[i * 3 + 1], L[i * 3 + 2]], (r * w + j) * 3);
        if (goneInFrame[i]) goneAny = true;
      }
      const r = edgeOffset(strip, h, w, goneAny);
      if (r === null) continue;
      const cut = Math.max(0, n - (r + (side === 'top' || side === 'bottom' ? keepY : keepX)));
      if (cut <= 0) continue;
      trimmed.push(side);
      if (side === 'top') box[1] = cut; else if (side === 'bottom') box[3] = H - cut; else if (side === 'left') box[0] = cut; else box[2] = W - cut;
    }
    return { box, trimmed };
  }

  // ---------- picture checks (check.py) ----------
  function grayAt(page, side) {
    const g = new cv.Mat(), s = new cv.Mat(), k = side / Math.max(page.rows, page.cols);
    cv.cvtColor(page, g, cv.COLOR_RGBA2GRAY);
    cv.resize(g, s, new cv.Size(Math.round(page.cols * k), Math.round(page.rows * k)), 0, 0, cv.INTER_AREA);
    g.delete(); return s;
  }
  function focusAndBrightness(page) {
    const g = grayAt(page, 1000), h = g.rows, w = g.cols;
    const inner = g.roi(new cv.Rect(Math.trunc(w * .05), Math.trunc(h * .05), Math.trunc(w * .95) - Math.trunc(w * .05), Math.trunc(h * .95) - Math.trunc(h * .05)));
    const lap = new cv.Mat(), mu = new cv.Mat(), sd = new cv.Mat();
    cv.Laplacian(inner, lap, cv.CV_64F); cv.meanStdDev(lap, mu, sd);
    const focus = sd.data64F[0] ** 2, bright = cv.mean(g)[0];
    // hand shake smears one direction and leaves crisp streaks, which the Laplacian counts as sharp. So also measure the
    // second difference along 8 directions (2 px steps, bilinear) and keep the weakest
    let steady = Infinity;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 8, k = new Float32Array(25); k[12] = -2;
      for (const s of [1, -1]) {
        const x = 2 + s * 2 * Math.cos(a), y = 2 + s * 2 * Math.sin(a);
        for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) k[r * 5 + c] += Math.max(0, 1 - Math.abs(x - c)) * Math.max(0, 1 - Math.abs(y - r));
      }
      const K = cv.matFromArray(5, 5, cv.CV_32F, k);
      cv.filter2D(inner, lap, cv.CV_32F, K); cv.meanStdDev(lap, mu, sd); K.delete();
      steady = Math.min(steady, sd.data64F[0] ** 2);
    }
    const hist = new Uint32Array(256), px = g.data; let grey = 0, n = 0;  // middle (median) grey
    for (let i = 0; i < px.length; i++) hist[px[i]]++;
    while ((n += hist[grey]) < px.length / 2) grey++;
    [g, inner, lap, mu, sd].forEach(m => m.delete());
    return { focus, steady, bright, grey };
  }
  function glare(page) {
    const g = grayAt(page, 500), b = new cv.Mat(), o = new cv.Mat(), k = cv.Mat.ones(7, 7, cv.CV_8U);
    cv.threshold(g, b, 249, 1, cv.THRESH_BINARY);
    cv.morphologyEx(b, o, cv.MORPH_OPEN, k);
    const v = cv.mean(o)[0];
    [g, b, o, k].forEach(m => m.delete());
    return v;
  }

  // ---------- no magnets: find the sheet by its edges (port of scan.py, the laptop's v1 crop) ----------
  function order4(q) {  // TL, TR, BR, BL like scan._order: by x+y and y-x
    const s = q.map(p => p[0] + p[1]), d = q.map(p => p[1] - p[0]);
    const at = (arr, best) => q[arr.indexOf(best(...arr))];
    return [at(s, Math.min), at(d, Math.min), at(s, Math.max), at(d, Math.max)];
  }
  // corners set by hand: TL, TR, BR, BL by angle around their middle, so two handles dragged past each other still make
  // one sheet (order4 can pick the same point twice for a page turned about 45 degrees)
  function orderAround(q) {
    const cx = q.reduce((a, p) => a + p[0], 0) / 4, cy = q.reduce((a, p) => a + p[1], 0) / 4;
    const r = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    const i = r.reduce((best, p, j) => p[0] + p[1] < r[best][0] + r[best][1] ? j : best, 0);
    return r.slice(i).concat(r.slice(0, i));
  }
  function edgeScore(q, imgArea, imgW, imgH) {
    const m = ptsMat(q, cv.CV_32SC2);
    const convex = cv.isContourConvex(m), a = Math.abs(cv.contourArea(m)); m.delete();
    if (!convex) return 0;
    // an outline running off the photo is not a page (rotated boxes can)
    if (q.some(([x, y]) => x < -0.02 * imgW || x > 1.02 * imgW || y < -0.02 * imgH || y > 1.02 * imgH)) return 0;
    const frac = a / imgArea;
    if (frac < 0.2 || frac > 0.98) return 0;
    const [tl, tr, br, bl] = order4(q);
    const w = (dist(tr, tl) + dist(br, bl)) / 2, h = (dist(bl, tl) + dist(br, tr)) / 2;
    const ratio = Math.min(w, h) / Math.max(w, h);  // letter 0.77, A4 0.71
    if (ratio < 0.45) return 0;
    const pts = [tl, tr, br, bl];
    let maxCos = 0;
    for (let i = 0; i < 4; i++) {
      const a0 = pts[(i + 3) % 4], b = pts[i], c = pts[(i + 1) % 4];
      const v1 = [a0[0] - b[0], a0[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
      maxCos = Math.max(maxCos, Math.abs((v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) + 1e-6)));
    }
    return frac * (1 - maxCos) * (1 - Math.abs(ratio - 0.75));
  }
  function edgeCandidates(small) {  // small: RGBA; 4-corner outlines from edges and from the bright, grey-ish paper
    const out = [], gray = new cv.Mat(), rgb = new cv.Mat(), hsv = new cv.Mat();
    cv.cvtColor(small, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
    const edges = new cv.Mat(), edgeMask = new cv.Mat(), k5 = cv.Mat.ones(5, 5, cv.CV_8U);
    cv.Canny(gray, edges, 30, 120);
    cv.dilate(edges, edgeMask, k5, new cv.Point(-1, -1), 2);
    cv.cvtColor(small, rgb, cv.COLOR_RGBA2RGB);
    cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV);
    const bright = new cv.Mat(), ch = new cv.MatVector(), lowSat = new cv.Mat(), paper = new cv.Mat(), k15 = cv.Mat.ones(15, 15, cv.CV_8U);
    cv.threshold(gray, bright, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
    cv.split(hsv, ch);
    const sat = ch.get(1), lo = new cv.Mat(sat.rows, sat.cols, sat.type(), new cv.Scalar(0)), hi = new cv.Mat(sat.rows, sat.cols, sat.type(), new cv.Scalar(60));
    cv.inRange(sat, lo, hi, lowSat);
    cv.bitwise_and(bright, lowSat, paper);
    cv.morphologyEx(paper, paper, cv.MORPH_CLOSE, k15);
    for (const [mask, mode] of [[edgeMask, cv.RETR_LIST], [paper, cv.RETR_EXTERNAL]]) {
      const cs = new cv.MatVector(), hier = new cv.Mat();
      cv.findContours(mask, cs, hier, mode, cv.CHAIN_APPROX_SIMPLE);
      const list = [];
      for (let i = 0; i < cs.size(); i++) { const c = cs.get(i); list.push([cv.contourArea(c), c]); }
      list.sort((a, b) => b[0] - a[0]);  // stable, like Python's sorted
      list.slice(0, 10).forEach(([, c]) => {
        const hull = new cv.Mat();
        cv.convexHull(c, hull, false, true);
        const peri = cv.arcLength(hull, true);
        let got = null;
        for (const eps of [0.02, 0.03, 0.05]) {
          const ap = new cv.Mat();
          cv.approxPolyDP(hull, ap, eps * peri, true);
          if (ap.rows === 4) got = Array.from({ length: 4 }, (_, j) => [ap.data32S[2 * j], ap.data32S[2 * j + 1]]);
          ap.delete();
          if (got) break;
        }
        // else the rotated bounding box of the blob
        out.push(got || cv.RotatedRect.points(cv.minAreaRect(c)).map(p => [Math.trunc(p.x), Math.trunc(p.y)]));
        hull.delete();
      });
      list.forEach(([, c]) => c.delete());
      cs.delete(); hier.delete();
    }
    [gray, rgb, hsv, edges, edgeMask, k5, bright, ch, sat, lo, hi, lowSat, paper, k15].forEach(m => m.delete());
    return out;
  }
  // scan._support / _l_fit / _best_ray / _intersect / _fix_corner
  function support(em, p, q, n = 60) {  // em: {data, w, h}; share of points along p->q on an edge
    let hit = 0;
    const step = (0.97 - 0.03) / (n - 1);
    for (let i = 0; i < n; i++) {
      const t = i === n - 1 ? 0.97 : 0.03 + i * step;
      const x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t;
      if (x >= 0 && x < em.w && y >= 0 && y < em.h && em.data[Math.trunc(y) * em.w + Math.trunc(x)] > 0) hit++;
    }
    return hit / n;
  }
  function lFit(m, a, b) {
    const v1 = [a[0] - m[0], a[1] - m[1]], v2 = [b[0] - m[0], b[1] - m[1]], n1 = Math.hypot(...v1), n2 = Math.hypot(...v2);
    const c = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2 + 1e-9)));
    const dev = Math.abs(90 - Math.acos(c) * 180 / Math.PI), r = Math.min(n1, n2) / Math.max(n1, n2);
    return [dev, Math.min(...PAPER.map(x => Math.abs(r - x)))];
  }
  function bestRay(em, a, p, span = 10, step = 0.5) {
    const base = Math.atan2(p[1] - a[1], p[0] - a[0]), len = dist(a, p);
    let best = -1, bestT = base;
    for (let i = 0; i <= Math.round(2 * span / step); i++) {
      const t = base + (-span + i * step) * Math.PI / 180;
      const s = support(em, a, [a[0] + len * Math.cos(t), a[1] + len * Math.sin(t)]);
      if (s > best) { best = s; bestT = t; }
    }
    return bestT;
  }
  function intersect(a, ta, b, tb) {
    const da = [Math.cos(ta), Math.sin(ta)], db = [Math.cos(tb), Math.sin(tb)], den = da[0] * db[1] - da[1] * db[0];
    if (Math.abs(den) < 1e-6) return null;
    const t = ((b[0] - a[0]) * db[1] - (b[1] - a[1]) * db[0]) / den;
    return [a[0] + t * da[0], a[1] + t * da[1]];
  }
  function fixCorner(q, em) {  // q: TL,TR,BR,BL -> [q, index of the rebuilt corner or null]
    const fits = [0, 1, 2, 3].map(i => lFit(q[(i + 2) % 4], q[(i + 1) % 4], q[(i + 3) % 4]));
    const good = [0, 1, 2, 3].filter(i => fits[i][0] <= L_ANGLE && fits[i][1] <= L_RATIO);
    if (good.length === 4 || !good.length) return [q, null];
    const cost = j => fits[j][0] / L_ANGLE + fits[j][1] / L_RATIO;
    const i = good.reduce((x, y) => cost(y) < cost(x) ? y : x);
    const a = q[(i + 1) % 4], b = q[(i + 3) % 4], o = q[(i + 2) % 4];
    let guess = [a[0] + b[0] - o[0], a[1] + b[1] - o[1]];
    const x = intersect(a, bestRay(em, a, guess), b, bestRay(em, b, guess));
    if (x && dist(x, guess) < 0.15 * Math.min(dist(a, guess), dist(b, guess))) guess = x;
    const mid = (p, r) => [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2];
    const old = (support(em, a, q[i]) + support(em, b, q[i])) / 2;
    const now = (support(em, a, guess) + support(em, b, guess)) / 2;
    const near = (support(em, mid(a, guess), guess) + support(em, mid(b, guess), guess)) / 2;
    if (now < Math.max(FIX_SUPPORT, old + FIX_GAIN) || near < FIX_NEAR) return [q, null];
    const out = q.slice(); out[i] = guess;
    return [out, i];
  }
  function edgeMask(small) {  // Canny of the blurred grey, widened ~6 px (the outline sits just outside the drawn edge)
    const g = new cv.Mat(), e = new cv.Mat(), k5 = cv.Mat.ones(5, 5, cv.CV_8U);
    cv.cvtColor(small, g, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(g, g, new cv.Size(5, 5), 0);
    cv.Canny(g, e, 30, 120);
    cv.dilate(e, g, k5, new cv.Point(-1, -1), 3);
    const em = { data: g.data.slice(), w: g.cols, h: g.rows };
    [g, e, k5].forEach(m => m.delete());
    return em;
  }
  function edgeCrop(src) {  // -> { ok, score, corners (full-image TL,TR,BR,BL), page (RGBA Mat) | null }
    const h = src.rows, w = src.cols;
    let k = WORK / Math.max(h, w), small = src;
    if (k < 1) { small = new cv.Mat(); cv.resize(src, small, new cv.Size(Math.trunc(w * k), Math.trunc(h * k)), 0, 0, cv.INTER_LINEAR); }
    k = Math.min(k, 1);
    const imgArea = small.rows * small.cols;
    let best = null, bestScore = 0;
    for (const q of edgeCandidates(small)) { const sc = edgeScore(q, imgArea, small.cols, small.rows); if (sc > bestScore) { best = q; bestScore = sc; } }
    const score = Math.round(bestScore * 1000) / 1000;
    if (!(best && bestScore > 0.15)) { if (small !== src) small.delete(); return { ok: false, score, corners: null, page: null }; }
    const [quad, fixed] = fixCorner(order4(best), edgeMask(small));
    if (small !== src) small.delete();
    const rebuilt = fixed === null ? null : ['top-left', 'top-right', 'bottom-right', 'bottom-left'][fixed];
    const [tl, tr, br, bl] = quad.map(p => [p[0] / k, p[1] / k]);
    const W = Math.trunc(Math.max(dist(tr, tl), dist(br, bl))), H = Math.trunc(Math.max(dist(bl, tl), dist(br, tr)));
    const a = ptsMat([tl, tr, br, bl]), b = ptsMat([[0, 0], [W, 0], [W, H], [0, H]]), M = cv.getPerspectiveTransform(a, b), page = new cv.Mat();
    cv.warpPerspective(src, page, M, new cv.Size(W, H), cv.INTER_CUBIC);
    [a, b, M].forEach(m => m.delete());
    return { ok: true, score, rebuilt, corners: [tl, tr, br, bl].map(p => p.map(Math.round)), page };
  }
  function cutSides(corners, w, h) {  // check._cut_sides
    const s = new Set();
    for (const [x, y] of corners) {
      if (x <= w * EDGE) s.add('left');
      if (x >= w * (1 - EDGE)) s.add('right');
      if (y <= h * EDGE) s.add('top');
      if (y >= h * (1 - EDGE)) s.add('bottom');
    }
    return ['top', 'bottom', 'left', 'right'].filter(x => s.has(x));
  }

  // ---------- turn the page upright (same model as the laptop's check.py: PP-LCNet_x1_0_doc_ori, as ONNX) ----------
  const ORI_LABELS = [0, 90, 180, 270];  // how far the page is turned clockwise
  const ORI_MEAN = [0.485, 0.456, 0.406], ORI_STD = [0.229, 0.224, 0.225];
  let oriNet = null, oriLoading = null;
  function loadOrientation(url = 'doc_ori.onnx') {
    if (oriNet) return Promise.resolve(oriNet);
    if (!oriLoading) oriLoading = fetch(url).then(r => {
      if (!r.ok) throw new Error('orientation model ' + r.status);
      return r.arrayBuffer();
    }).then(buf => {
      cv.FS_createDataFile('/', 'doc_ori.onnx', new Uint8Array(buf), true, false, false);
      oriNet = cv.readNetFromONNX('doc_ori.onnx');
      return oriNet;
    }).catch(e => { oriLoading = null; throw e; });
    return oriLoading;
  }
  // preprocessing as PaddleX: longest side <= 1024 (check.py), short side 256, centre 224x224, RGB, ImageNet mean/std
  function orientation(page) {
    let img = new cv.Mat();
    cv.cvtColor(page, img, cv.COLOR_RGBA2RGB);
    const k = Math.min(1, 1024 / Math.max(img.rows, img.cols));
    if (k < 1) { const t = new cv.Mat(); cv.resize(img, t, new cv.Size(Math.round(img.cols * k), Math.round(img.rows * k)), 0, 0, cv.INTER_AREA); img.delete(); img = t; }
    const s = 256 / Math.min(img.rows, img.cols), r = new cv.Mat();
    cv.resize(img, r, new cv.Size(Math.round(img.cols * s), Math.round(img.rows * s)), 0, 0, cv.INTER_LINEAR); img.delete();
    const c = r.roi(new cv.Rect(Math.trunc((r.cols - 224) / 2), Math.trunc((r.rows - 224) / 2), 224, 224)), f = new cv.Mat();
    c.convertTo(f, cv.CV_32FC3, 1 / 255); c.delete(); r.delete();
    const d = f.data32F;
    for (let i = 0; i < d.length; i++) d[i] = (d[i] - ORI_MEAN[i % 3]) / ORI_STD[i % 3];
    const blob = cv.blobFromImage(f, 1, new cv.Size(224, 224), new cv.Scalar(0, 0, 0, 0), false, false); f.delete();
    oriNet.setInput(blob);
    const out = oriNet.forward(), p = out.data32F;
    let best = 0;
    for (let i = 1; i < 4; i++) if (p[i] > p[best]) best = i;
    blob.delete(); out.delete();
    return ORI_LABELS[best];
  }
  const UNTURN = { 90: () => cv.ROTATE_90_COUNTERCLOCKWISE, 180: () => cv.ROTATE_180, 270: () => cv.ROTATE_90_CLOCKWISE };

  // ---------- one photo ----------
  // opts.corners: 4 [x, y] in canvas pixels set by hand (corner-edit.js, after a photo with 0-2 magnets): crop exactly there;
  //   opts.markers: the magnets that photo had (result.magnets), painted out like in a magnet crop
  // result.askCorners: fewer than 3 usable magnets, so the page asks the worker to set the corners by hand, starting
  //   from result.corners (magnet centres placed already, metrics.magnet_corners says which)
  function run(canvas, opts = {}) {
    const t0 = performance.now();
    const src = cv.imread(canvas), h = src.rows, w = src.cols;
    const reasons = [], notes = [], metrics = {};
    const retake = (code, message) => reasons.push({ code, message });
    const note = (code, message) => notes.push({ code, message });
    try {
      const found = opts.corners ? [] : findMarkers(src);
      metrics.markers_found = opts.corners ? (opts.markers || []).length : found.length;
      // finishing steps for either crop: picture checks, then upright
      const finish = (cropped, corners) => {
        const { focus, steady, bright, grey } = focusAndBrightness(cropped), gl = glare(cropped);
        Object.assign(metrics, { focus: Math.round(focus), steady: Math.round(steady), brightness: Math.round(bright), middle_grey: grey, glare: Math.round(gl * 1000) / 1000 });
        if (bright < DARK_MAX) retake('dark', 'Photo is too dark. Turn on more light or move out of your own shadow.');
        else {
          if (focus < FOCUS_MIN || steady < SHAKE_MIN) retake('blurry', 'Photo is blurry. Hold the iPad still when you take it.');
          if (grey < PAPER_GREY) retake('not_paper', "Most of the picture is dark, so it doesn't look like a paper page. Check that you photographed the page, or turn on more light.");
        }
        if (gl > GLARE_MAX) retake('glare', 'Light glare on the page. Tilt the page or move away from the light.');
        // upright last: the checks above don't depend on which way up the page is
        if (oriNet) {
          const angle = orientation(cropped);
          metrics.rotation = angle;
          if (UNTURN[angle]) { const t = new cv.Mat(); cv.rotate(cropped, t, UNTURN[angle]()); cropped.delete(); cropped = t; }
        } else note('not_turned', 'The page was not turned upright here (the turning model did not load). The laptop will turn it.');
        const out = document.createElement('canvas');
        cv.imshow(out, cropped); cropped.delete();
        return { verdict: reasons.length ? 'retake' : 'good', reasons, notes, metrics, page: out,
          corners: corners.map(p => p.map(Math.round)), ms: Math.round(performance.now() - t0) };
      };
      // corners set by hand: the worker dragged the 4 corners after a photo with no magnets (owner, 2026-12-18)
      if (opts.corners) {
        const q = orderAround(opts.corners.map(([x, y]) => [Math.min(w - 1, Math.max(0, x)), Math.min(h - 1, Math.max(0, y))]));
        metrics.crop_method = 'manual';
        const [tl, tr, br, bl] = q, W = Math.trunc(Math.max(dist(tr, tl), dist(br, bl))), H = Math.trunc(Math.max(dist(bl, tl), dist(br, tr)));
        if (W < 100 || H < 100) {
          retake('no_page', 'The corners are too close together. Put them on the 4 corners of the page.');
          return { verdict: 'retake', reasons, notes, metrics, page: null, corners: null, ms: Math.round(performance.now() - t0) };
        }
        const M = persp(q, [[0, 0], [W, 0], [W, H], [0, H]]), Mm = cv.matFromArray(3, 3, cv.CV_64F, M), page = new cv.Mat();
        cv.warpPerspective(src, page, Mm, new cv.Size(W, H), cv.INTER_CUBIC);
        Mm.delete();
        if (opts.markers && opts.markers.length) paintOut(page, M, opts.markers);
        return finish(page, q);
      }
      // no magnets at all: find the page by its edges, like the laptop does (owner, 2026-12-17)
      if (found.length === 0) {
        const ec = edgeCrop(src);
        Object.assign(metrics, { crop_method: 'edges', crop_score: ec.score });
        if (ec.rebuilt) metrics.corner_rebuilt = ec.rebuilt;
        if (!ec.ok) {
          retake('no_page', "Couldn't find the page edges. Lay the page flat on a darker surface with all four corners in view.");
          return { verdict: 'retake', reasons, notes, metrics, page: null, corners: null, askCorners: true, ms: Math.round(performance.now() - t0) };
        }
        const cut = cutSides(ec.corners, w, h);
        if (cut.length) retake('cut_off', `Page is cut off at the ${cut.join(' and ')}. Move back so all four corners are in view.`);
        else {  // doesn't look like one sheet: warn, the worker can still save it
          const q = ec.corners, fits = [0, 1, 2, 3].map(i => lFit(q[i], q[(i + 1) % 4], q[(i + 3) % 4]));
          const ang = Math.max(...fits.map(x => x[0])), rat = Math.max(...fits.map(x => x[1]));
          Object.assign(metrics, { shape_angle: Math.round(ang * 10) / 10, shape_ratio: Math.round(rat * 100) / 100 });
          if (ang > SHEET_ANGLE || rat > SHEET_RATIO) retake('unsure_edges', 'The page edges look wrong: another sheet or the table may be in the crop, or part of the page cut away. Check the cleaned page, and retake with one page on a darker surface if it is not right.');
        }
        const frac = area(ec.corners) / (w * h);
        metrics.page_frac = Math.round(frac * 100) / 100;
        if (frac < MIN_PAGE) retake('too_far', 'Page is too small in the photo. Move closer.');
        return Object.assign(finish(ec.page, ec.corners), { askCorners: true });
      }
      const frame = pageCorners(found);
      if (!frame) {
        // 1-2 magnets (or magnets in a line): the worker sets the corners by hand (owner, 2026-12-18). Starting guess: the
        // page-edge crop (or 8% in from the photo corners), with each magnet's centre on the corner nearest to it
        const ec = edgeCrop(src);
        if (ec.page) ec.page.delete();
        const guess = ec.ok ? ec.corners.map(p => p.slice()) : [[w * 0.08, h * 0.08], [w * 0.92, h * 0.08], [w * 0.92, h * 0.92], [w * 0.08, h * 0.92]];
        const taken = [];
        for (const [, c] of found.slice(0, 4)) {
          const m = mean(c), free = [0, 1, 2, 3].filter(i => !taken.includes(i));
          const i = free.reduce((b, j) => dist(guess[j], m) < dist(guess[b], m) ? j : b, free[0]);
          guess[i] = m; taken.push(i);
        }
        Object.assign(metrics, { crop_method: 'needs_corners', magnet_corners: taken });
        retake('no_magnets', `Found ${found.length} page corner${found.length === 1 ? '' : 's'}. Set the others by hand, or retake the photo with all four corners in view.`);
        return { verdict: 'retake', reasons, notes, metrics, page: null, corners: guess.map(p => p.map(Math.round)), magnets: found, askCorners: true,
          ms: Math.round(performance.now() - t0) };
      }
      const { quad, real, paper } = frame, allReal = real.every(Boolean), pad = allReal ? PAD_4 : PAD_3;
      const { page, M } = warp(src, quad, pad);
      paintOut(page, M, found);
      // parts of the page that were not in the photo: flat gray (never white, it would look like blank paper)
      const ones = new cv.Mat(h, w, cv.CV_8UC1, new cv.Scalar(255)), seen = new cv.Mat(), Mm = cv.matFromArray(3, 3, cv.CV_64F, M);
      cv.warpPerspective(ones, seen, Mm, new cv.Size(page.cols, page.rows), cv.INTER_NEAREST, cv.BORDER_CONSTANT, new cv.Scalar(0));
      const frameMask = cv.Mat.zeros(page.rows, page.cols, cv.CV_8UC1), fq = ptsMat(quad.map(p => applyH(M, p).map(Math.trunc)), cv.CV_32SC2);
      cv.fillConvexPoly(frameMask, fq, new cv.Scalar(1));
      const N = page.rows * page.cols, pd = page.data, sd = seen.data, fd = frameMask.data, goneInFrame = new Uint8Array(N);
      let inFrame = 0, missingN = 0;
      for (let i = 0; i < N; i++) {
        if (sd[i] === 0) { pd[i * 4] = pd[i * 4 + 1] = pd[i * 4 + 2] = MISSING_GRAY; if (fd[i]) { goneInFrame[i] = 1; missingN++; } }
        inFrame += fd[i];
      }
      [ones, seen, Mm, frameMask, fq].forEach(m => m.delete());
      const missing = missingN / Math.max(1, inFrame);
      const W0 = page.cols, H0 = page.rows;
      const padX = Math.trunc(W0 * pad / (1 + 2 * pad)), padY = Math.trunc(H0 * pad / (1 + 2 * pad));
      const { box, trimmed } = trimMargins(page, goneInFrame, padX, padY);
      const cropped = page.roi(new cv.Rect(box[0], box[1], box[2] - box[0], box[3] - box[1])).clone();
      page.delete();
      Object.assign(metrics, { crop_method: 'markers', markers_inferred: real.filter(r => !r).length, paper,
        missing_frac: Math.round(missing * 1e4) / 1e4, margin_trimmed: trimmed });
      // check.py
      if (missing >= MISSING_MIN) retake('cut_off', `About ${Math.max(1, Math.round(100 * missing))}% of the page is outside the photo. Move back so the whole page is in the photo, then retake.`);
      const short = Math.min((dist(quad[1], quad[0]) + dist(quad[2], quad[3])) / 2, (dist(quad[3], quad[0]) + dist(quad[2], quad[1])) / 2);
      metrics.page_px = Math.round(short);
      // all 4 magnets seen: take the page whatever its size or shape (owner's rule); the size check only
      // guards photos where a corner had to be calculated
      if (short < MIN_PAGE_PX && !allReal) retake('too_far', 'Page is too small in the photo. Move closer.');
      return finish(cropped, quad);
    } finally { src.delete(); }
  }

  // load OpenCV.js once (about 10 MB, cached by the browser after the first time)
  let loading = null;
  // OpenCV first, then the page-turning model (about 7 MB, from this site); a missing model never blocks the crop
  function ready(url, modelUrl) {
    return loadCv(url).then(() => loadOrientation(modelUrl).catch(e => console.warn('upright model not loaded:', e)));
  }
  // hosted with the app; OpenCV's own site is only the backup
  const CV_URL = 'opencv-4.10.0.js', CV_BACKUP = 'https://docs.opencv.org/4.10.0/opencv.js';
  function loadCv(url = CV_URL) {
    if (window.cv && window.cv.Mat) return Promise.resolve();
    if (!loading) loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url; s.async = true;
      s.onload = () => {
        const wait = () => (window.cv && window.cv.Mat) ? resolve() : (window.cv && window.cv.then) ? window.cv.then(c => { window.cv = c; resolve(); }) : setTimeout(wait, 50);
        wait();
      };
      s.onerror = () => { loading = null; if (url === CV_URL) resolve(loadCv(CV_BACKUP)); else reject(new Error('Could not load the scanner (OpenCV). Check the internet connection and try again.')); };
      document.head.appendChild(s);
    });
    return loading;
  }
  window.MarkerCrop = { ready, run, findMarkers, pageCorners, edgeCrop, orientation, loadOrientation };
})();
