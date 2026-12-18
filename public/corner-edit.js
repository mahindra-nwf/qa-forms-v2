// Drag-the-corners screen, for a photo where no magnets were found (owner request 2026-12-18): the photo is shown
// with 4 circles on the scanner's own guess of the page corners (or near the photo corners when it has none); the
// worker drags them onto the real corners and taps "Use these corners". A magnifier above the finger shows the
// corner at full detail while dragging. Used by public/index.html (scan button) and public/scan-test.html.
//
// CornerEditor.open({ image: <canvas>, corners: [[x, y] x4] | null, marked: [indexes on a magnet], title, text,
//                     extra: html for the button bar })
// Circles in `marked` sit on a magnet and are drawn green until they are moved.
//   -> Promise: 4 [x, y] in image pixels, or null (Back, or another photo was started)
// CornerEditor.close() closes it (the promise gets null).
(function () {
  'use strict';
  const PAD = 26;          // space around the photo so a circle on a photo corner can still be grabbed
  const HIT = 46;          // how close a touch must be to a circle to grab it (screen px)
  const LOUPE = 62, ZOOM = 2.5;
  const CSS = `
  .ce { position: fixed; inset: 0; z-index: 10000; background: #111; color: #fff; display: flex; flex-direction: column;
    font-family: -apple-system, system-ui, Arial, sans-serif; }
  .ce-top { display: flex; gap: 12px; align-items: center; padding: calc(10px + env(safe-area-inset-top)) 14px 10px; background: #000; }
  .ce-top b { display: block; font-size: 18px; } .ce-top span { display: block; font-size: 15px; color: #d1d5db; }
  .ce-back { font: inherit; font-size: 16px; font-weight: 600; color: #93c5fd; background: none; border: 0; padding: 8px 4px; cursor: pointer; white-space: nowrap; }
  .ce-stage { flex: 1; position: relative; min-height: 0; }
  .ce-stage canvas { position: absolute; left: 0; top: 0; touch-action: none; }
  .ce-bar { display: flex; gap: 10px; flex-wrap: wrap; padding: 12px 14px calc(12px + env(safe-area-inset-bottom)); background: #000; }
  .ce-bar > * { flex: 1; min-width: 120px; text-align: center; font: inherit; font-size: 17px; font-weight: 600; padding: 14px 10px;
    border-radius: 12px; border: 0; background: #374151; color: #fff; cursor: pointer; }
  .ce-bar .ce-ok { flex: 2; background: #16a34a; }`;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const inset = (w, h, f) => [[w * f, h * f], [w * (1 - f), h * f], [w * (1 - f), h * (1 - f)], [w * f, h * (1 - f)]];
  let cur = null;

  function close(result = null) {
    if (!cur) return;
    const c = cur; cur = null;
    window.removeEventListener('resize', c.layout);
    c.root.remove();
    c.resolve(result);
  }

  function open({ image, corners, marked = [], title = 'Set the page corners', text = 'Drag the 4 circles onto the corners of the page.', extra = '' }) {
    close(null);
    if (!document.getElementById('ce-style')) {
      const st = document.createElement('style'); st.id = 'ce-style'; st.textContent = CSS; document.head.appendChild(st);
    }
    const W = image.width, H = image.height;
    const start = (corners && corners.length === 4 ? corners : inset(W, H, 0.08)).map(p => [clamp(p[0], 0, W), clamp(p[1], 0, H)]);
    let pts = start.map(p => p.slice()), onMagnet = new Set(corners && corners.length === 4 ? marked : []);
    const root = document.createElement('div');
    root.className = 'ce';
    root.innerHTML = `<div class="ce-top"><button type="button" class="ce-back" data-ce="back">← Back</button>
        <div><b>${esc(title)}</b><span>${esc(text)}</span></div></div>
      <div class="ce-stage"><canvas></canvas></div>
      <div class="ce-bar">${extra}<button type="button" data-ce="reset">Reset</button><button type="button" data-ce="whole">Whole photo</button>
        <button type="button" class="ce-ok" data-ce="ok">✓ Use these corners</button></div>`;
    document.body.appendChild(root);
    const stage = root.querySelector('.ce-stage'), cv = root.querySelector('canvas'), g = cv.getContext('2d');
    let view = null, s = 1, ox = 0, oy = 0, drag = -1, grab = [0, 0], finger = null;
    const toScreen = p => [p[0] * s + ox, p[1] * s + oy];

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, cv.width / dpr, cv.height / dpr);
      g.drawImage(view, ox, oy, W * s, H * s);
      const q = pts.map(toScreen), path = () => { g.beginPath(); q.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
      // dim the photo outside the page
      g.beginPath(); g.rect(ox, oy, W * s, H * s);
      q.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath();
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fill('evenodd');
      path(); g.lineWidth = 3; g.strokeStyle = '#facc15'; g.stroke();
      q.forEach(([x, y], i) => {
        const green = onMagnet.has(i);
        g.beginPath(); g.arc(x, y, i === drag ? 19 : 15, 0, 2 * Math.PI);
        g.fillStyle = green ? 'rgba(34,197,94,0.4)' : 'rgba(250,204,21,0.35)'; g.fill();
        g.lineWidth = 3; g.strokeStyle = green ? '#22c55e' : '#facc15'; g.stroke();
      });
      if (drag >= 0 && finger) loupe(q[drag]);
    };
    // magnifier above the finger (below it near the top), showing the corner from the full-size photo
    const loupe = ([hx, hy]) => {
      const cw = cv.width / (window.devicePixelRatio || 1);
      const cx = clamp(finger[0], LOUPE + 4, cw - LOUPE - 4), cy = finger[1] - 120 < LOUPE + 4 ? finger[1] + 120 : finger[1] - 120;
      const [px, py] = pts[drag], half = LOUPE / (s * ZOOM);
      g.save(); g.beginPath(); g.arc(cx, cy, LOUPE, 0, 2 * Math.PI); g.clip();
      g.fillStyle = '#000'; g.fillRect(cx - LOUPE, cy - LOUPE, 2 * LOUPE, 2 * LOUPE);
      g.drawImage(image, px - half, py - half, 2 * half, 2 * half, cx - LOUPE, cy - LOUPE, 2 * LOUPE, 2 * LOUPE);
      g.restore();
      g.beginPath(); g.arc(cx, cy, LOUPE, 0, 2 * Math.PI); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
      g.beginPath(); g.moveTo(cx - 12, cy); g.lineTo(cx + 12, cy); g.moveTo(cx, cy - 12); g.lineTo(cx, cy + 12);
      g.lineWidth = 2; g.strokeStyle = '#facc15'; g.stroke();
    };
    const layout = () => {
      const dpr = window.devicePixelRatio || 1, cw = stage.clientWidth, ch = stage.clientHeight;
      cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
      s = Math.max(0.01, Math.min((cw - 2 * PAD) / W, (ch - 2 * PAD) / H));
      ox = (cw - W * s) / 2; oy = (ch - H * s) / 2;
      // a screen-size copy of the photo for drawing; the full photo is only read by the magnifier
      view = document.createElement('canvas');
      view.width = Math.max(1, Math.round(W * s * dpr)); view.height = Math.max(1, Math.round(H * s * dpr));
      view.getContext('2d').drawImage(image, 0, 0, view.width, view.height);
      draw();
    };

    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointerdown', e => {
      const [x, y] = pos(e);
      let best = -1, bd = HIT;
      pts.map(toScreen).forEach(([px, py], i) => { const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = i; } });
      if (best < 0) return;
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* moves still arrive on the canvas */ }
      drag = best; finger = [x, y]; onMagnet.delete(best);
      grab = [pts[best][0] - (x - ox) / s, pts[best][1] - (y - oy) / s];  // the circle keeps its offset from the finger
      draw();
    });
    cv.addEventListener('pointermove', e => {
      if (drag < 0) return;
      const [x, y] = pos(e);
      finger = [x, y];
      pts[drag] = [clamp((x - ox) / s + grab[0], 0, W), clamp((y - oy) / s + grab[1], 0, H)];
      draw();
    });
    const up = () => { if (drag < 0) return; drag = -1; finger = null; draw(); };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-ce]');
      if (!b) return;
      const act = b.dataset.ce;
      if (act === 'back') close(null);
      else if (act === 'reset') { pts = start.map(p => p.slice()); onMagnet = new Set(corners && corners.length === 4 ? marked : []); draw(); }
      else if (act === 'whole') { pts = inset(W, H, 0); onMagnet.clear(); draw(); }
      else if (act === 'ok') close(pts.map(p => p.map(Math.round)));
    });

    return new Promise(resolve => {
      cur = { root, resolve, layout };
      window.addEventListener('resize', layout);
      layout();
    });
  }

  window.CornerEditor = { open, close, isOpen: () => !!cur };
})();
