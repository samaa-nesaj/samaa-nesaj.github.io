/* 3D view of the site-offices compound (BCC main contractor & SAMAA consultant) with the villas around it.
   The compound boundary comes from the map; the buildings inside are an illustrative arrangement. */
(function () {
  const K = 0.27;                 // metres per drawing unit (12 m plots ≈ 44.5 units)
  const T = window.THREE;
  let st = null;                  // the open view

  const css = `
  .o3d{position:fixed;inset:0;z-index:80;background:#0b1410;display:flex;flex-direction:column;font-family:Inter,system-ui,sans-serif}
  .o3d canvas{display:block;width:100%;height:100%;touch-action:none}
  .o3d .bar{position:absolute;top:10px;left:10px;right:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap;pointer-events:none}
  .o3d .bar>*{pointer-events:auto}
  .o3d .ttl{background:rgba(255,255,255,.94);border-radius:12px;padding:8px 12px;font-weight:700;color:#17263B;font-size:14px;box-shadow:0 2px 10px rgba(0,0,0,.15)}
  .o3d .ttl small{display:block;font-weight:500;color:#64748B;font-size:11.5px}
  .o3d .sp{flex:1}
  .o3d button{border:0;border-radius:10px;background:rgba(255,255,255,.94);color:#17263B;font:600 13px Inter,system-ui,sans-serif;height:38px;padding:0 12px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.15)}
  .o3d button[aria-pressed=true]{background:#2C4428;color:#fff}
  .o3d .x{width:38px;padding:0;font-size:18px}
  .o3d .lbl{position:absolute;left:0;top:0;transform:translate(-50%,-100%);background:rgba(255,255,255,.92);color:#17263B;border-radius:8px;padding:3px 8px;font:600 12px Inter,system-ui,sans-serif;white-space:nowrap;pointer-events:none;box-shadow:0 1px 6px rgba(0,0,0,.18)}
  .o3d .lbl.v{background:transparent;box-shadow:none;color:#111;font-weight:700;text-shadow:0 0 3px #fff,0 0 3px #fff;font-size:11px;padding:0}
  .o3d .card{position:absolute;left:10px;bottom:10px;max-width:min(360px,calc(100% - 20px));background:rgba(255,255,255,.96);border-radius:14px;padding:12px 14px;color:#17263B;font-size:13.5px;box-shadow:0 4px 18px rgba(0,0,0,.2)}
  .o3d .card b{display:block;font-size:15px;margin-bottom:2px}
  .o3d .note{position:absolute;right:10px;bottom:10px;background:rgba(0,0,0,.45);color:#fff;border-radius:8px;padding:5px 9px;font-size:11.5px;max-width:60%}
  @media(max-width:600px){.o3d .note{display:none}.o3d button{height:36px;padding:0 9px;font-size:12px}}`;

  // ---------- helpers ----------
  const mat = (color, o) => new T.MeshStandardMaterial(Object.assign({color, roughness: 0.85, metalness: 0.02}, o || {}));
  function box(w, h, d, m, x, y, z, ry) { const g = new T.Mesh(new T.BoxGeometry(w, h, d), m); g.position.set(x, y + h / 2, z); if (ry) g.rotation.y = ry; g.castShadow = g.receiveShadow = true; return g; }
  function textTex(lines, opt) {
    opt = opt || {}; const W = opt.w || 512, H = opt.h || 160; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
    c.fillStyle = opt.bg || '#fff'; c.fillRect(0, 0, W, H);
    if (opt.band) { c.fillStyle = opt.band; c.fillRect(0, H - 22, W, 22); }
    c.fillStyle = opt.fg || '#17263B'; c.textAlign = 'center'; c.textBaseline = 'middle';
    lines.forEach((t, i) => { c.font = (i ? '600 ' + (opt.s2 || 30) : '800 ' + (opt.s1 || 54)) + 'px Inter, Arial, sans-serif'; c.fillText(t, W / 2, H * (lines.length === 1 ? 0.45 : i ? 0.68 : 0.33)); });
    const t = new T.CanvasTexture(cv); t.anisotropy = 4; return t;
  }
  function imgTex(src, bgc) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 200; const c = cv.getContext('2d'); c.fillStyle = bgc || '#fff'; c.fillRect(0, 0, 512, 200);
    const t = new T.CanvasTexture(cv);
    if (src) { const im = new Image(); im.onload = () => { const s = Math.min(460 / im.width, 170 / im.height); c.drawImage(im, (512 - im.width * s) / 2, (200 - im.height * s) / 2, im.width * s, im.height * s); t.needsUpdate = true; }; im.src = src; }
    return t;
  }
  const inPoly = (x, z, P) => { let ins = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins; } return ins; };

  // ---------- textures ----------
  function gravelTex(base, n, size, smooth) {
    const N = size || 256; const cv = document.createElement('canvas'); cv.width = cv.height = N; const c = cv.getContext('2d'); c.fillStyle = base; c.fillRect(0, 0, N, N);
    for (let i = 0; i < (n || 2600); i++) {
      const v = smooth ? 175 + Math.random() * 50 | 0 : 120 + Math.random() * 120 | 0; const r = smooth ? Math.random() * 0.9 + 0.3 : Math.random() * 1.9 + 0.5;
      c.fillStyle = 'rgba(' + v + ',' + (v - 5) + ',' + (v - (smooth ? 4 : 18)) + ',' + (smooth ? 0.25 : 0.35 + Math.random() * 0.55).toFixed(2) + ')';
      c.beginPath(); c.ellipse(Math.random() * N, Math.random() * N, r, r * (0.6 + Math.random() * 0.5), Math.random() * 3, 0, 7); c.fill();
      if (!smooth && Math.random() < 0.25) { c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(Math.random() * N, Math.random() * N, r * 0.4, 0, 7); c.fill(); }
    }
    if (smooth) { c.strokeStyle = 'rgba(120,120,115,.35)'; c.lineWidth = 1; for (let k = 0; k <= N; k += N / 4) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k, N); c.moveTo(0, k); c.lineTo(N, k); c.stroke(); } }
    const t = new T.CanvasTexture(cv); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; return t;
  }
  /** Crushed stone (sin / bahs): angular stones in mixed greys and beiges, with a matching bump map for relief. */
  function stoneTex() {
    const N = 1024; const mk = () => { const cv = document.createElement('canvas'); cv.width = cv.height = N; return cv; };
    const cv = mk(), bv = mk(); const c = cv.getContext('2d'), b = bv.getContext('2d');
    c.fillStyle = '#8f877a'; c.fillRect(0, 0, N, N); b.fillStyle = '#202020'; b.fillRect(0, 0, N, N);
    const tones = [[196, 190, 178], [176, 170, 160], [210, 204, 192], [160, 156, 150], [188, 176, 156], [222, 216, 205], [140, 136, 130], [200, 186, 162]];
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const stone = (x, y, r) => {
      const k = 5 + (rnd() * 3 | 0), rot = rnd() * 6.28, pts = [];
      for (let i = 0; i < k; i++) { const a = rot + i / k * 6.28 + (rnd() - 0.5) * 0.7, rr = r * (0.65 + rnd() * 0.45); pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * (0.7 + rnd() * 0.4)]); }
      const tn = tones[rnd() * tones.length | 0], v = (rnd() - 0.5) * 22;
      const path = ctx => { ctx.beginPath(); pts.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.closePath(); };
      // shadow, body, lit edge
      c.save(); c.translate(r * 0.18, r * 0.22); path(c); c.fillStyle = 'rgba(40,36,30,.45)'; c.fill(); c.restore();
      path(c); c.fillStyle = 'rgb(' + (tn[0] + v | 0) + ',' + (tn[1] + v | 0) + ',' + (tn[2] + v | 0) + ')'; c.fill();
      c.save(); path(c); c.clip(); c.translate(-r * 0.25, -r * 0.3); path(c); c.lineWidth = r * 0.35; c.strokeStyle = 'rgba(255,255,255,.28)'; c.stroke(); c.restore();
      path(b); const g = b.createRadialGradient(x - r * 0.2, y - r * 0.2, r * 0.1, x, y, r * 1.1); g.addColorStop(0, '#f0f0f0'); g.addColorStop(1, '#5a5a5a'); b.fillStyle = g; b.fill();
    };
    for (let i = 0; i < 16000; i++) { const x = rnd() * N, y = rnd() * N, r = 3 + rnd() * rnd() * 9; for (const dx of [0, -N, N]) for (const dy of [0, -N, N]) if (x + dx > -15 && x + dx < N + 15 && y + dy > -15 && y + dy < N + 15) stone(x + dx, y + dy, r); }
    const map = new T.CanvasTexture(cv), bump = new T.CanvasTexture(bv);
    for (const t of [map, bump]) { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; }
    return {map, bump};
  }
  /** Wall pictures: desert dunes, Jeddah corniche, the project master plan, a safety poster; plus a whiteboard. */
  function artTextures() {
    const mk = (w, h, draw) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new T.CanvasTexture(cv); t.anisotropy = 4; return t; };
    const dunes = mk(330, 225, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f6a04d'); g.addColorStop(0.55, '#fcd9a4'); g.addColorStop(1, '#e9b26f'); c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.fillStyle = '#fff3d6'; c.beginPath(); c.arc(w * 0.72, h * 0.38, 24, 0, 7); c.fill();
      [['#d98b45', 0.62], ['#c47534', 0.72], ['#a85f28', 0.84]].forEach(([col, y]) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, h); c.lineTo(0, h * y); c.bezierCurveTo(w * 0.3, h * (y - 0.12), w * 0.6, h * (y + 0.08), w, h * (y - 0.05)); c.lineTo(w, h); c.fill(); });
      c.strokeStyle = '#4a2c14'; c.lineWidth = 4; c.beginPath(); c.moveTo(w * 0.22, h * 0.78); c.quadraticCurveTo(w * 0.25, h * 0.55, w * 0.21, h * 0.42); c.stroke();
      c.fillStyle = '#4a2c14'; for (let i = 0; i < 7; i++) { c.save(); c.translate(w * 0.21, h * 0.42); c.rotate(-2.6 + i * 0.75); c.beginPath(); c.ellipse(22, 0, 24, 5, 0, 0, 7); c.fill(); c.restore(); } });
    const city = mk(330, 225, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0f2b4a'); g.addColorStop(0.6, '#3d6f9e'); g.addColorStop(1, '#1d4e74'); c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.fillStyle = '#0b1b2c'; let x = 0; while (x < w) { const bw = 14 + Math.random() * 26, bh = 30 + Math.random() * 90; c.fillRect(x, h * 0.72 - bh, bw, bh); x += bw + 2; }
      c.fillStyle = 'rgba(255,214,140,.8)'; for (let i = 0; i < 160; i++) c.fillRect(Math.random() * w, h * 0.72 - Math.random() * 100, 2, 2);
      c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 3; c.beginPath(); c.moveTo(w * 0.8, h * 0.72); c.lineTo(w * 0.8, h * 0.1); c.stroke(); // fountain
      c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(0, h * 0.74, w, h * 0.26); });
    const plan = mk(330, 225, (c, w, h) => { c.fillStyle = '#fbfaf6'; c.fillRect(0, 0, w, h); c.strokeStyle = '#2C4428'; c.lineWidth = 2;
      for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) { c.fillStyle = ['#A4D6AC', '#F4A259', '#ffffff'][(r * 9 + i) % 3]; c.fillRect(20 + i * 22, 30 + r * 34, 18, 26); c.strokeRect(20 + i * 22, 30 + r * 34, 18, 26); }
      c.beginPath(); c.arc(w * 0.95, h * 1.05, 120, Math.PI, Math.PI * 1.5); c.stroke(); c.beginPath(); c.arc(w * 0.95, h * 1.05, 95, Math.PI, Math.PI * 1.5); c.stroke();
      c.fillStyle = '#2C4428'; c.font = '700 18px Inter, Arial'; c.fillText('NESAJ SADAYEM', 20, h - 18); c.font = '12px Inter, Arial'; c.fillText('Master plan · 352 villas', 20, h - 4); });
    const safety = mk(225, 330, (c, w, h) => { c.fillStyle = '#ffd200'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.fillRect(0, 0, w, 60); c.fillStyle = '#ffd200'; c.font = '800 30px Inter, Arial'; c.textAlign = 'center'; c.fillText('SAFETY', w / 2, 42);
      c.fillStyle = '#fff'; c.beginPath(); c.arc(w / 2, 165, 62, Math.PI, 0); c.fill(); c.fillRect(w / 2 - 80, 160, 160, 14); c.fillStyle = '#111'; c.font = '700 24px Inter, Arial'; c.fillText('FIRST', w / 2, 230); c.font = '600 15px Inter, Arial'; c.fillText('Helmet · Vest · Boots', w / 2, 262); c.fillText('السلامة أولاً', w / 2, 292); });
    const board = mk(390, 255, (c, w, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); c.strokeStyle = '#1e5aa8'; c.lineWidth = 3; c.font = '600 20px Inter, Arial'; c.fillStyle = '#1e5aa8'; c.fillText('Snag plan – this week', 18, 34);
      c.lineWidth = 2; for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(22, 64 + i * 34); c.lineTo(36, 64 + i * 34); c.stroke(); c.fillStyle = '#333'; c.font = '16px Inter, Arial'; c.fillText(['Block 14 · 26 villas', 'Block 9 · resubmit', 'Desnag walk – Thu', 'Handover list', 'Procore update'][i], 44, 70 + i * 34); }
      c.strokeStyle = '#c0392b'; c.beginPath(); c.arc(320, 150, 40, 0, 7); c.stroke(); c.fillStyle = '#c0392b'; c.font = '700 26px Inter, Arial'; c.fillText('82%', 297, 159); });
    return [dunes, city, plan, safety, board];
  }
  function meshTex() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d'); c.strokeStyle = '#9aa3ab'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(64, 64); c.moveTo(64, 0); c.lineTo(0, 64); c.moveTo(32, -32); c.lineTo(96, 32); c.moveTo(-32, 32); c.lineTo(32, 96); c.moveTo(32, 96); c.lineTo(96, 32); c.moveTo(-32, 32); c.lineTo(32, -32); c.stroke();
    const t = new T.CanvasTexture(cv); t.wrapS = t.wrapT = T.RepeatWrapping; return t;
  }

  // ---------- one office caravan (12 × 5.8 m): office | kitchen + WC / lobby | office ----------
  const CO = {SAMAA: {band: '#2C4428', name: 'SAMAA — Consultant'}, BCC: {band: '#1E5AA8', name: 'BCC — Main contractor'}, NESAJ: {band: '#1B7A93', name: 'NESAJ — Developer'}};
  function caravan(u, inst) {
    const g = new T.Group(); const H0 = 0.45, WH = 2.7, t = 0.1; const co = CO[u.co] || CO.SAMAA;
    const wall = st.M.wall, inner = st.M.inner, band = st.M['band' + u.co] || (st.M['band' + u.co] = mat(co.band)), glass = st.M.glass;
    const W = (x0, x1, z0, z1, m, h, y) => { const b = box(Math.max(x1 - x0, t), h || WH, Math.max(z1 - z0, t), m || wall, (x0 + x1) / 2, (y || 0) + H0, (z0 + z1) / 2); g.add(b); return b; };
    // floor, skirt, roof
    g.add(box(12, H0, 5.8, st.M.skirt, 0, 0, 0)); const fl = box(11.9, 0.04, 5.7, st.M.floor, 0, H0, 0); fl.castShadow = false; g.add(fl);
    const roof = box(12.3, 0.16, 6.1, st.M.roof, 0, H0 + WH, 0); g.add(roof); st.roofs.push(roof);
    // outer walls (front has the entrance gap at x −0.49…0.46)
    W(-6, 6, -2.95, -2.85); W(-6, -0.49, 2.85, 2.95); W(0.46, 6, 2.85, 2.95); W(-6, 6, 2.85, 2.95, wall, 0.5, WH - 0.5);
    W(-6.05, -5.95, -2.9, 2.9); W(5.95, 6.05, -2.9, 2.9);
    { const yb = H0 + WH - 0.55; g.add(box(12.06, 0.32, 0.04, band, 0, yb, 2.97)); g.add(box(12.06, 0.32, 0.04, band, 0, yb, -2.97)); g.add(box(0.04, 0.32, 5.9, band, 6.07, yb, 0)); g.add(box(0.04, 0.32, 5.9, band, -6.07, yb, 0)); } // company colour band
    const meet = u.use === 'meeting';
    if (!meet) {
    // partitions: office walls with doors near the front, kitchen | WC wall, lobby wall with two doors
    W(-1.98, -1.88, -2.9, 1.55, inner); W(-1.98, -1.88, 2.77, 2.9, inner); W(1.77, 1.87, -2.9, 1.55, inner); W(1.77, 1.87, 2.77, 2.9, inner);
    W(-0.11, -0.01, -2.9, 0.01, inner); W(-1.93, -1.77, -0.04, 0.06, inner); W(-0.85, 0.8, -0.04, 0.06, inner); W(1.68, 1.82, -0.04, 0.06, inner);
    // windows
    const win = (x, z, w, h, y, side) => {
      const fr = new T.Mesh(new T.BoxGeometry(side ? 0.05 : w + 0.14, h + 0.14, side ? w + 0.14 : 0.05), st.M.frame); fr.position.set(x, H0 + y, z); g.add(fr);
      const m = new T.Mesh(new T.BoxGeometry(side ? 0.07 : w, h, side ? w : 0.07), glass); m.position.set(x, H0 + y, z); g.add(m); st.windows.push(m);
      const mu = new T.Mesh(new T.BoxGeometry(side ? 0.09 : 0.05, h, side ? 0.05 : 0.09), st.M.frame); mu.position.set(x, H0 + y, z); g.add(mu); };
    for (const s of [-1, 1]) { win(s * 4, 2.93, 1.6, 1.1, 1.5); win(s * 4, -2.93, 1.6, 1.1, 1.5); win(s * 6.03, 0, 1.4, 1.1, 1.5, true); }
    win(-0.95, -2.93, 0.8, 0.5, 2.0); win(0.95, -2.93, 0.5, 0.4, 2.2);
    g.add(box(12.3, 0.12, 0.12, st.M.roof, 0, H0 + WH + 0.04, 3.08)); g.add(box(12.3, 0.12, 0.12, st.M.roof, 0, H0 + WH + 0.04, -3.08)); // gutters
    // entrance door (open), steps and a small canopy
    const doorM = st.M['door' + u.co] || (st.M['door' + u.co] = mat(co.band, {roughness: 0.5}));
    g.add(box(0.1, 2.25, 0.16, st.M.frame, -0.54, H0, 2.92)); g.add(box(0.1, 2.25, 0.16, st.M.frame, 0.51, H0, 2.92)); g.add(box(1.15, 0.12, 0.16, st.M.frame, -0.015, H0 + 2.2, 2.92));
    const dp = new T.Group(); dp.position.set(-0.47, H0, 3.0); dp.rotation.y = -(Math.PI - 0.1); g.add(dp); // entrance door folded back against the outside wall
    const leaf = box(0.92, 2.15, 0.05, doorM, 0.46, 0, 0); dp.add(leaf); const hd = box(0.14, 0.03, 0.06, st.M.steel, 0.82, 1.0, 0.05); dp.add(hd);
    const lamp = new T.Mesh(new T.BoxGeometry(0.35, 0.12, 0.16), st.M.lamp); lamp.position.set(0, H0 + 2.48, 3.0); g.add(lamp);
    g.add(box(1.6, 0.22, 1.2, st.M.step, 0, 0, 3.5)); g.add(box(1.6, 0.22, 0.6, st.M.step, 0, 0.22, 3.2));
    g.add(box(2.2, 0.08, 1.3, st.M.roof, 0, H0 + 2.35, 3.5));
    if (((u.x * 3 + u.z) | 0) % 2 === 0) { const tk = new T.Mesh(new T.CylinderGeometry(0.55, 0.55, 1.1, 18), st.M.tank); tk.position.set(4.6, H0 + WH + 0.7, -1.6); tk.castShadow = true; g.add(tk); st.roofs.push(tk); const lid = new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 0.08, 12), st.M.tank); lid.position.set(4.6, H0 + WH + 1.29, -1.6); g.add(lid); st.roofs.push(lid); }
    }
    const ex = new T.Mesh(new T.CylinderGeometry(0.08, 0.08, 0.5, 10), st.M.red); ex.position.set(0.95, H0 + 0.9, 3.0); g.add(ex);
    if (!meet) {
    // kitchen (next to the left office) and WC (next to the right office)
    g.add(box(1.75, 0.9, 0.6, st.M.counter, -1.0, H0, -2.55)); g.add(box(0.5, 0.05, 0.4, st.M.steel, -0.7, H0 + 0.9, -2.55));
    g.add(box(0.6, 1.5, 0.6, st.M.fridge, -1.55, H0, -1.6)); g.add(box(0.5, 0.3, 0.35, st.M.dark, -1.3, H0 + 0.9, -2.6));
    const wc = new T.Mesh(new T.CylinderGeometry(0.2, 0.17, 0.42, 14), st.M.white); wc.position.set(1.3, H0 + 0.21, -2.4); g.add(wc); g.add(box(0.45, 0.35, 0.18, st.M.white, 1.3, H0 + 0.4, -2.75));
    g.add(box(0.45, 0.15, 0.35, st.M.white, 0.35, H0 + 0.8, -2.65)); g.add(box(0.45, 0.6, 0.03, st.M.mirror, 0.35, H0 + 1.25, -2.83));
    g.add(box(0.3, 1.1, 0.3, st.M.cooler, 0.5, H0, 0.25)); // water cooler in the lobby, clear of the doors
    // two engineers' desks in each office: laptop + 3 chairs each
    // each office: two desks in opposite corners (clear of the door), engineer's chair against the wall
    inst.push({x: -2.78, z: -1.95, ry: 0}, {x: -5.15, z: 1.95, ry: Math.PI}, {x: 2.67, z: -1.95, ry: 0}, {x: 5.15, z: 1.95, ry: Math.PI});
    // doors: both offices, kitchen and WC (frames + leaves, slightly open)
    const inDoor = (px, pz, w, ry, open) => { const d = new T.Group(); d.position.set(px, H0, pz); d.rotation.y = ry; g.add(d);
      d.add(box(0.08, 2.15, 0.14, st.M.frame, 0, 0, 0)); d.add(box(0.08, 2.15, 0.14, st.M.frame, w, 0, 0)); d.add(box(w + 0.08, 0.1, 0.14, st.M.frame, w / 2, 2.1, 0));
      const h = new T.Group(); h.position.set(0.04, 0, 0); h.rotation.y = open; d.add(h); h.add(box(w - 0.1, 2.05, 0.045, st.M.innerDoor, (w - 0.1) / 2 + 0.02, 0, 0)); h.add(box(0.12, 0.03, 0.05, st.M.steel, w - 0.22, 1.0, 0.05)); };
    // office doors hinge on the front side and open flat against the long front wall
    inDoor(-1.93, 2.75, 1.12, Math.PI / 2, Math.PI / 2 * 0.97); inDoor(1.82, 2.75, 1.12, Math.PI / 2, -Math.PI / 2 * 0.97);
    inDoor(1.68, 0.01, 0.88, Math.PI, -Math.PI / 2 * 0.97); // WC door opens flat against the long partition
    } else {
      // meeting room: one open space, a conference table for 12, a screen and a whiteboard
      const tz = -0.35, TL = 6.4, TD = 1.4;
      g.add(box(TL, 0.06, TD, st.M.desk, 0, H0 + 0.72, tz));
      for (const x of [-TL / 2 + 0.9, 0, TL / 2 - 0.9]) g.add(box(0.5, 0.72, 0.5, st.M.deskPanel, x, H0, tz));
      const chair = (x, z, ry) => { const c = new T.Group(); c.position.set(x, H0, z); c.rotation.y = ry; g.add(c);
        c.add(box(0.48, 0.08, 0.48, st.M.chair, 0, 0.44, 0)); c.add(box(0.48, 0.55, 0.06, st.M.chair, 0, 0.52, -0.24)); c.add(box(0.06, 0.44, 0.06, st.M.steel, 0, 0, 0)); };
      for (let i = 0; i < 5; i++) { const x = -TL / 2 + 0.75 + i * (TL - 1.5) / 4; chair(x, tz - TD / 2 - 0.42, 0); chair(x, tz + TD / 2 + 0.42, Math.PI); }
      chair(-TL / 2 - 0.5, tz, Math.PI / 2); chair(TL / 2 + 0.5, tz, -Math.PI / 2);
      const tv = box(0.06, 0.95, 1.65, st.M.dark, -5.9, H0 + 1.05, tz); g.add(tv);
      g.add(box(0.03, 0.85, 1.55, st.M.screen, -5.86, H0 + 1.1, tz));
      g.add(box(0.45, 0.6, 1.2, st.M.counter, -5.6, H0, tz));
      g.add(box(0.3, 1.1, 0.3, st.M.cooler, 5.6, H0, 2.4));
    }
    // framed pictures and a whiteboard on the office walls
    const pic = (px, pz, ry, w, h, m) => { const f = box(w + 0.1, h + 0.1, 0.03, st.M.picFrame, 0, 0, 0); const p = new T.Group(); p.position.set(px, H0 + 1.55 - (h + 0.1) / 2, pz); p.rotation.y = ry; p.add(f); const art = new T.Mesh(new T.PlaneGeometry(w, h), m); art.position.set(0, (h + 0.1) / 2, 0.02); p.add(art); g.add(p); };
    const arts = st.arts, k0 = (u.x * 7 + u.z * 3) | 0;
    for (const s of [-1, 1]) {
      pic(s * 5.93, -1.85, -s * Math.PI / 2, 1.0, 0.68, arts[(k0 + (s > 0 ? 1 : 0)) & 3]);   // outer side wall
      pic(s * 5.35, -2.83, 0, 0.85, 0.58, arts[(k0 + (s > 0 ? 3 : 2)) & 3]);                // back wall
      if (meet) { if (s > 0) pic(5.93, -0.35, -Math.PI / 2, 1.8, 1.0, st.arts[4]); continue; }
      pic(s * 1.98 + (s > 0 ? -0.05 : 0.05) * -1, -0.9, s * Math.PI / 2 * -1 + Math.PI, 1.3, 0.85, st.arts[4]); // whiteboard on the partition
    }
    g.position.set(u.x, 0, u.z); g.rotation.y = (u.rot || 0) * Math.PI / 180;
    const info = meet ? {title: co.name + ' · Meeting room', text: 'Meeting room caravan: conference table for 12, screen and whiteboard.'} : {title: co.name, text: 'Office caravan: 2 offices (2 engineers’ desks each, laptop and 3 chairs per desk), kitchen next to the left office, WC next to the right office.'};
    g.traverse(m => { if (m.isMesh) m.userData.info = info; });
    return g;
  }
  function furnish(S, desks) {
    // desks are in caravan-local coordinates (x, z, ry); everything is instanced for speed
    const n = desks.length; const mk = (geo, m, count) => { const im = new T.InstancedMesh(geo, m, count); im.castShadow = true; im.receiveShadow = true; S.add(im); return im; };
    const top = mk(new T.BoxGeometry(1.4, 0.05, 0.7), st.M.desk, n), pan = mk(new T.BoxGeometry(1.36, 0.66, 0.04), st.M.deskPanel, n), side = mk(new T.BoxGeometry(0.04, 0.72, 0.66), st.M.deskPanel, n * 2);
    const lb = mk(new T.BoxGeometry(0.34, 0.02, 0.24), st.M.dark, n), ls = mk(new T.BoxGeometry(0.34, 0.22, 0.015), st.M.screen, n);
    const seat = mk(new T.BoxGeometry(0.46, 0.08, 0.46), st.M.chair, n * 3), back = mk(new T.BoxGeometry(0.46, 0.5, 0.06), st.M.chair, n * 3), post = mk(new T.CylinderGeometry(0.03, 0.03, 0.42, 6), st.M.steel, n * 3);
    const o = new T.Object3D(), Md = new T.Matrix4(), Mc = new T.Matrix4(), w = new T.Matrix4(), loc = new T.Matrix4();
    const mat4 = (x, y, z, ry, rx) => { o.position.set(x, y, z); o.rotation.set(rx || 0, ry || 0, 0); o.updateMatrix(); return o.matrix.clone(); };
    const put = (im, i, base, x, y, z, ry, rx) => { w.multiplyMatrices(base, mat4(x, y, z, ry, rx)); im.setMatrixAt(i, w); };
    let c = 0;
    for (let k = 0; k < n; k++) {
      const d = desks[k]; Md.multiplyMatrices(d.parent, mat4(d.x, 0.45, d.z, d.ry));
      put(top, k, Md, 0, 0.74, 0); put(pan, k, Md, 0, 0.38, 0.31); put(side, 2 * k, Md, -0.68, 0.37, 0); put(side, 2 * k + 1, Md, 0.68, 0.37, 0);
      put(lb, k, Md, 0, 0.78, -0.05); put(ls, k, Md, 0, 0.9, 0.08, 0, 0.25);
      // engineer's chair behind the desk; two visitors' chairs in front, facing each other
      for (const [cx, cz, cry] of [[0, -0.78, 0], [-0.55, 0.98, Math.PI / 2], [0.55, 0.98, -Math.PI / 2]]) {
        Mc.multiplyMatrices(Md, mat4(cx, 0, cz, cry));
        put(seat, c, Mc, 0, 0.46, 0); put(back, c, Mc, 0, 0.75, -0.22); put(post, c, Mc, 0, 0.21, 0); c++;
      }
    }
    for (const im of [top, pan, side, lb, ls, seat, back, post]) im.instanceMatrix.needsUpdate = true;
  }
  function car(color) {
    const g = new T.Group(); const body = mat(color, {roughness: 0.3, metalness: 0.45}), glassC = mat('#1f2a35', {roughness: 0.12, metalness: 0.6}), tyre = mat('#16191c'), rim = mat('#b8bec4', {metalness: 0.7, roughness: 0.3});
    g.add(box(1.82, 0.5, 4.5, body, 0, 0.32, 0));                         // lower body
    g.add(box(1.7, 0.12, 1.2, body, 0, 0.82, 1.45)); g.add(box(1.7, 0.1, 0.9, body, 0, 0.82, -1.75)); // bonnet, boot
    const cab = new T.Mesh(new T.BoxGeometry(1.62, 0.56, 2.2), glassC); cab.position.set(0, 1.1, -0.2); g.add(cab);
    g.add(box(1.66, 0.07, 1.9, body, 0, 1.38, -0.25));                     // roof
    for (const s of [-1, 1]) { g.add(box(0.06, 0.5, 0.08, body, s * 0.8, 0.84, 0.88)); g.add(box(0.06, 0.5, 0.08, body, s * 0.8, 0.84, -1.28)); }
    g.add(box(0.42, 0.1, 0.04, mat('#fffbe8', {emissive: new T.Color('#222')}), -0.6, 0.62, 2.26)); g.add(box(0.42, 0.1, 0.04, mat('#fffbe8', {emissive: new T.Color('#222')}), 0.6, 0.62, 2.26));
    g.add(box(0.4, 0.1, 0.04, mat('#b3121b'), -0.62, 0.66, -2.26)); g.add(box(0.4, 0.1, 0.04, mat('#b3121b'), 0.62, 0.66, -2.26));
    g.add(box(1.84, 0.16, 0.1, mat('#2b2f33'), 0, 0.22, 2.25)); g.add(box(1.84, 0.16, 0.1, mat('#2b2f33'), 0, 0.22, -2.25)); // bumpers
    for (const [x, z] of [[-0.82, 1.45], [0.82, 1.45], [-0.82, -1.4], [0.82, -1.4]]) {
      const w = new T.Mesh(new T.CylinderGeometry(0.34, 0.34, 0.24, 18), tyre); w.rotation.z = Math.PI / 2; w.position.set(x, 0.34, z); g.add(w);
      const h = new T.Mesh(new T.CylinderGeometry(0.2, 0.2, 0.25, 12), rim); h.rotation.z = Math.PI / 2; h.position.set(x, 0.34, z); g.add(h);
    }
    g.traverse(m => { if (m.isMesh) m.castShadow = true; });
    return g;
  }
  function palm() {
    const g = new T.Group(); const trunk = new T.Mesh(new T.CylinderGeometry(0.18, 0.28, 6, 8), mat('#8B6B47')); trunk.position.y = 3; trunk.castShadow = true; g.add(trunk);
    const leaf = mat('#3F7D3A');
    for (let i = 0; i < 8; i++) { const l = new T.Mesh(new T.ConeGeometry(0.35, 3.2, 4), leaf); l.position.set(Math.cos(i * 0.785) * 1.3, 5.8, Math.sin(i * 0.785) * 1.3); l.rotation.z = Math.cos(i * 0.785) * -1.1; l.rotation.x = Math.sin(i * 0.785) * 1.1; l.castShadow = true; g.add(l); }
    return g;
  }
  /** People with jointed legs and arms: engineers (hi-vis vest + helmet), staff in thobe and shemagh, workers in coveralls. */
  function person(kind, tint) {
    const g = new T.Group(); const skin = mat(['#c99a6e', '#a8754d', '#e0b48d'][Math.random() * 3 | 0]);
    const cl = kind === 'thobe' ? {top: '#f4f4f2', leg: '#f4f4f2'} : kind === 'worker' ? {top: '#2f4f86', leg: '#2f4f86'} : {top: tint || '#d7e3f0', leg: '#2b3138'};
    const limb = (len, r, m) => { const p = new T.Group(); const c = new T.Mesh(new T.CylinderGeometry(r, r * 0.9, len, 8), m); c.position.y = -len / 2; c.castShadow = true; p.add(c); return p; };
    const legs = [], arms = [];
    for (const s of [-1, 1]) {
      const L = limb(0.86, 0.075, mat(cl.leg)); L.position.set(s * 0.1, 0.92, 0); g.add(L); legs.push(L);
      const shoe = new T.Mesh(new T.BoxGeometry(0.11, 0.07, 0.26), mat(kind === 'thobe' ? '#6b4a2e' : '#1d1f22')); shoe.position.set(0, -0.86, 0.05); L.add(shoe);
      const A = limb(0.62, 0.055, mat(cl.top)); A.position.set(s * 0.26, 1.48, 0); g.add(A); arms.push(A);
      const hand = new T.Mesh(new T.SphereGeometry(0.05, 8, 6), skin); hand.position.y = -0.66; A.add(hand);
    }
    const torso = new T.Mesh(new T.BoxGeometry(0.42, 0.6, 0.24), mat(cl.top)); torso.position.y = 1.22; torso.castShadow = true; g.add(torso);
    const neck = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, 0.08, 8), skin); neck.position.y = 1.56; g.add(neck);
    const head = new T.Mesh(new T.SphereGeometry(0.12, 14, 10), skin); head.position.y = 1.7; head.scale.set(0.9, 1.08, 0.95); head.castShadow = true; g.add(head);
    if (kind === 'thobe') {
      const robe = new T.Mesh(new T.CylinderGeometry(0.21, 0.27, 1.0, 12), mat('#f4f4f2')); robe.position.y = 0.55; robe.castShadow = true; g.add(robe);
      const scm = mat(Math.random() < 0.5 ? '#c8102e' : '#ffffff', {side: T.DoubleSide});
      const cap = new T.Mesh(new T.SphereGeometry(0.145, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), scm); cap.position.y = 1.7; cap.scale.set(1, 1.15, 1.05); g.add(cap);
      const drape = new T.Mesh(new T.CylinderGeometry(0.15, 0.2, 0.34, 14, 1, true, Math.PI * 0.35, Math.PI * 1.3), scm); drape.position.set(0, 1.56, -0.01); g.add(drape);
      const agal = new T.Mesh(new T.TorusGeometry(0.12, 0.018, 6, 16), mat('#111')); agal.rotation.x = Math.PI / 2; agal.position.y = 1.78; g.add(agal);
    } else {
      const vest = new T.Mesh(new T.BoxGeometry(0.44, 0.48, 0.26), mat(kind === 'worker' ? '#ff7a00' : '#d7f21a', {emissive: new T.Color('#1a1a00')})); vest.position.y = 1.27; g.add(vest);
      for (const y of [1.18, 1.34]) { const st = new T.Mesh(new T.BoxGeometry(0.45, 0.03, 0.27), mat('#e6e6e6', {metalness: 0.5, roughness: 0.2})); st.position.y = y; g.add(st); }
      const hat = new T.Mesh(new T.SphereGeometry(0.14, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(kind === 'worker' ? '#f2c230' : '#ffffff', {roughness: 0.4})); hat.position.y = 1.76; g.add(hat);
      const brim = new T.Mesh(new T.CylinderGeometry(0.16, 0.16, 0.02, 16), hat.material); brim.position.set(0, 1.76, 0.03); g.add(brim);
    }
    g.userData.rig = {legs, arms, phase: Math.random() * 6};
    return g;
  }
  function animatePerson(p, moving, dt, t) {
    const r = p.userData.rig; if (moving) r.phase += dt * 7.2; const sw = moving ? Math.sin(r.phase) : Math.sin(t * 1.3 + r.phase) * 0.06;
    r.legs[0].rotation.x = sw * 0.55; r.legs[1].rotation.x = -sw * 0.55; r.arms[0].rotation.x = -sw * 0.45; r.arms[1].rotation.x = sw * 0.45;
    p.children.forEach(c => { if (c.userData.base === undefined) c.userData.base = c.position.y; });
    const bob = moving ? Math.abs(Math.cos(r.phase)) * 0.035 : 0; p.position.y = 0.2 + bob;
  }
  function sign(src, w, h, bandColor) {
    const g = new T.Group(); const tex = imgTex(src, '#ffffff'); const geo = new T.PlaneGeometry(w, h); const m = new T.MeshStandardMaterial({map: tex, roughness: 0.6});
    const f = new T.Mesh(geo, m); f.position.y = h / 2; g.add(f); const b = new T.Mesh(geo, m); b.rotation.y = Math.PI; b.position.set(0, h / 2, -0.04); g.add(b);
    g.add(box(w + 0.1, 0.12, 0.1, mat(bandColor), 0, -0.1, -0.02));
    return g;
  }

  // ---------- scene ----------
  function build(data) {
    const F = data.land.offices.frame; const [Cx, Cy] = F.centre, [dx, dy] = F.dir, KK = F.k;
    const toL = (X, Y) => { const a = (X - Cx) * KK, b = (Y - Cy) * KK; return [a * dx + b * dy, -a * dy + b * dx]; };
    const toM = arr => { const out = []; for (let i = 0; i < arr.length; i += 2) out.push(toL(arr[i], arr[i + 1])); return out; };
    const S = st.scene;
    const clad = (() => { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const c = cv.getContext('2d'); c.fillStyle = '#F7F7F3'; c.fillRect(0, 0, 256, 64); for (let x = 0; x < 256; x += 16) { c.fillStyle = 'rgba(0,0,0,.07)'; c.fillRect(x, 0, 2, 64); c.fillStyle = 'rgba(255,255,255,.6)'; c.fillRect(x + 2, 0, 1, 64); } const t = new T.CanvasTexture(cv); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(6, 1); t.anisotropy = 8; return t; })();
    st.M = {wall: new T.MeshStandardMaterial({color: '#ffffff', map: clad, roughness: 0.7}), frame: mat('#E2E5E8', {roughness: 0.5}), lamp: mat('#f3f4f6', {emissive: new T.Color('#000')}), inner: mat('#ECEBE6'), roof: mat('#C9CED4'), skirt: mat('#7D858D'), floor: mat('#C7B9A3'), glass: mat('#2E4A63', {roughness: 0.2, metalness: 0.4}),
      door: mat('#7a5a3c'), step: mat('#B8BBBE'), counter: mat('#d9d2c3'), steel: mat('#9aa3ab', {metalness: 0.6, roughness: 0.4}), fridge: mat('#eceff1'), dark: mat('#2a2f35'),
      white: mat('#fafafa', {roughness: 0.3}), mirror: mat('#a9c3d6', {metalness: 0.6, roughness: 0.1}), cooler: mat('#e8f1f8'), desk: mat('#B9895B'), deskPanel: mat('#9c7048'),
      chair: mat('#26303a'), screen: mat('#1b2836', {emissive: new T.Color('#0b2540')}), innerDoor: mat('#c9a77c', {roughness: 0.6}), shade: mat('#e4e7e3', {roughness: 0.8, side: T.DoubleSide}), steelDark: mat('#5b6470', {metalness: 0.5, roughness: 0.5}), tank: mat('#d9c9a0', {roughness: 0.5}), red: mat('#c0221b', {roughness: 0.4}), picFrame: mat('#3a3027', {roughness: 0.5})};
    st.arts = artTextures().map(t => new T.MeshStandardMaterial({map: t, roughness: 0.55}));
    st.roofs = [];
    // ground: sand outside, gravel inside the fence
    const sand = gravelTex('#D8CBAE', 900); sand.repeat.set(90, 90);
    const ground = new T.Mesh(new T.PlaneGeometry(900, 900), new T.MeshStandardMaterial({color: '#ffffff', map: sand, roughness: 1})); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; S.add(ground);
    const flat = (pts, m, y) => { const sh = new T.Shape(pts.map(([x, z]) => new T.Vector2(x, -z))); const g = new T.ShapeGeometry(sh); const pos = g.attributes.position; const uv = []; for (let i = 0; i < pos.count; i++) uv.push(pos.getX(i) / 4, pos.getY(i) / 4); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); const me = new T.Mesh(g, m); me.rotation.x = -Math.PI / 2; me.position.y = y; me.receiveShadow = true; S.add(me); return me; };
    if (data.land) {
      for (const p of data.land.parks || []) flat(toM(p.outer), mat(p.kind === 'Up_Local_Mosque' ? '#EFE6D2' : '#A9CF8E'), 0.02);
      for (const p of data.land.greens || []) flat(toM(p.outer), mat('#97C47C'), 0.03);
    }
    const lineSet = (arr, color, y, dashed) => { if (!arr.length) return; const pos = []; for (let i = 0; i < arr.length; i += 4) { const a = toL(arr[i], arr[i + 1]), b = toL(arr[i + 2], arr[i + 3]); pos.push(a[0], y, a[1], b[0], y, b[1]); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); const m = dashed ? new T.LineDashedMaterial({color, dashSize: 2.5, gapSize: 2}) : new T.LineBasicMaterial({color}); const l = new T.LineSegments(g, m); if (dashed) l.computeLineDistances(); S.add(l); };
    lineSet(data.kerb, '#1d242c', 0.06); lineSet(data.footpath, '#6b7685', 0.05); lineSet(data.centreLines, '#d89b12', 0.07, true);
    // villas around, coloured by their stage status
    const villaMats = {}; st.villaLabels = [];
    for (const v of data.villas) {
      const m = villaMats[v.col] || (villaMats[v.col] = mat(v.col, {roughness: 0.9}));
      for (const o of v.polys) {
        const pts = toM(o); if (pts.length < 3) continue;
        const g = new T.ExtrudeGeometry(new T.Shape(pts.map(([x, z]) => new T.Vector2(x, -z))), {depth: 7.2, bevelEnabled: false}); const mesh = new T.Mesh(g, m); mesh.rotation.x = -Math.PI / 2; mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.info = {title: 'Villa ' + v.n, text: data.stageTitle + ': ' + (v.state === 'COMPLETED' ? 'completed' : v.state === 'PENDING' ? 'pending inspection' : 'no request')}; S.add(mesh);
        const ed = new T.LineSegments(new T.EdgesGeometry(g, 30), new T.LineBasicMaterial({color: '#4b5563'})); ed.rotation.x = -Math.PI / 2; S.add(ed);
      }
      const c0 = toM(v.polys[0]); let sx = 0, sz = 0; for (const [x, z] of c0) { sx += x; sz += z; }
      st.villaLabels.push({p: new T.Vector3(sx / c0.length, 9, sz / c0.length), t: String(v.n), v: true});
    }
    // two compounds, each with its own chain-link fence and gate: SAMAA + NESAJ (left), BCC (right)
    const Z0 = -25, Z1 = 25, GW = 7;
    const UXC = 27.8; // centre of each compound (U of 3 + 2×2 caravans meeting corner to corner)
    const yards = [{x0: -54.1, x1: -1.5, ux: -UXC}, {x0: 1.5, x1: 54.1, ux: UXC}];
    const sn = stoneTex(); for (const t of [sn.map, sn.bump]) t.repeat.set(4 / 3, 4 / 3);
    const gravM = new T.MeshStandardMaterial({color: '#ffffff', map: sn.map, bumpMap: sn.bump, bumpScale: 0.045, roughness: 0.95});
    const mt = meshTex(); const postM = mat('#8d969e', {metalness: 0.6, roughness: 0.4});
    const meshPanel = (L, H) => { const tex = mt.clone(); tex.needsUpdate = true; tex.repeat.set(L / 0.6, H / 0.6); return new T.MeshStandardMaterial({map: tex, transparent: true, alphaTest: 0.3, side: T.DoubleSide, roughness: 0.6, metalness: 0.4}); };
    const fenceRun = (ax, az, bx, bz) => {
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.5) return; const ang = Math.atan2(bz - az, bx - ax);
      const p = new T.Mesh(new T.PlaneGeometry(L, 2.1), meshPanel(L, 2.1)); p.position.set((ax + bx) / 2, 1.1, (az + bz) / 2); p.rotation.y = -ang; S.add(p);
      for (const yy of [2.15, 0.1]) { const rail = new T.Mesh(new T.CylinderGeometry(0.03, 0.03, L, 6), postM); rail.rotation.z = Math.PI / 2; rail.rotation.y = -ang; rail.position.set((ax + bx) / 2, yy, (az + bz) / 2); S.add(rail); }
      const n = Math.ceil(L / 3); for (let i = 0; i <= n; i++) { const t = i / n; const q = new T.Mesh(new T.CylinderGeometry(0.045, 0.045, 2.3, 8), postM); q.position.set(ax + (bx - ax) * t, 1.15, az + (bz - az) * t); q.castShadow = true; S.add(q); }
    };
    const concrete = gravelTex('#C9C9C4', 1600, 256, true); concrete.repeat.set(1, 1);
    const walkM = new T.MeshStandardMaterial({color: '#ffffff', map: concrete, roughness: 0.9}), curbM = mat('#9a9c98');
    st.leaves = []; st.free = []; st.yards = yards;
    const colors = ['#f4f4f4', '#c0c4c8', '#1d1f22', '#8b1e22', '#2f5d8a', '#e9e9e9', '#5b6470', '#ffffff', '#9aa0a6', '#204a33', '#f5f5f5', '#b8860b', '#d9d9d9'];
    let ci = 0;
    for (const Y of yards) {
      const {x0, x1, ux} = Y;
      flat([[x0, Z0], [x1, Z0], [x1, Z1], [x0, Z1]], gravM, 0.04);
      fenceRun(x0, Z0, x1, Z0); fenceRun(x1, Z0, x1, Z1); fenceRun(x1, Z1, ux + GW / 2, Z1); fenceRun(ux - GW / 2, Z1, x0, Z1); fenceRun(x0, Z1, x0, Z0);
      // gate: two leaves that swing open
      for (const s of [-1, 1]) {
        const pv = new T.Group(); pv.position.set(ux + s * GW / 2, 0, Z1); S.add(pv);
        const fr = new T.Mesh(new T.BoxGeometry(GW / 2, 2.0, 0.05), meshPanel(GW / 2, 2)); fr.position.set(-s * GW / 4, 1.12, 0); pv.add(fr);
        for (const yy of [0.12, 2.1]) { const r = new T.Mesh(new T.BoxGeometry(GW / 2, 0.08, 0.08), postM); r.position.set(-s * GW / 4, yy, 0); pv.add(r); }
        const ed = new T.Mesh(new T.BoxGeometry(0.08, 2.05, 0.08), postM); ed.position.set(-s * (GW / 2 - 0.04), 1.1, 0); pv.add(ed);
        const gp = box(0.35, 2.8, 0.35, mat('#4d5660'), ux + s * (GW / 2 + 0.18), 0, Z1); S.add(gp);
        st.leaves.push({pv, s, ux});
      }
      // U-shaped sidewalk in front of the offices (raised, with a kerb)
      const SW = 2.2, h = 0.16, zb = -16, ze = 8, xl = ux - 18, xr = ux + 18;
      const slab = (ax, az, bx, bz) => { const b = box(bx - ax, h, bz - az, walkM, (ax + bx) / 2, 0.04, (az + bz) / 2); b.castShadow = false; S.add(b); };
      slab(xl, zb, xr, zb + SW); slab(xl, zb + SW, xl + SW, ze); slab(xr - SW, zb + SW, xr, ze);
      S.add(box(36 - 2 * SW, h + 0.04, 0.16, curbM, ux, 0.02, zb + SW + 0.08)); S.add(box(0.16, h + 0.04, ze - zb - SW, curbM, xl + SW + 0.08, 0.02, (zb + SW + ze) / 2)); S.add(box(0.16, h + 0.04, ze - zb - SW, curbM, xr - SW - 0.08, 0.02, (zb + SW + ze) / 2));
      // U-shaped parking along the sidewalk, cars nose-in towards the offices
      const bays = [];
      for (let x = ux - 12 + SW + 1.5; x <= ux + 12 - SW - 1.4; x += 2.7) bays.push({x, z: zb + SW + 2.45, ry: Math.PI, sx: x, sz: zb + SW + 0.35, w: 1.6, d: 0.22});
      for (let z = zb + SW + 5.6; z <= ze - 1.3; z += 2.7) { bays.push({x: xl + SW + 2.45, z, ry: -Math.PI / 2, sx: xl + SW + 0.35, sz: z, w: 0.22, d: 1.6}); bays.push({x: xr - SW - 2.45, z, ry: Math.PI / 2, sx: xr - SW - 0.35, sz: z, w: 0.22, d: 1.6}); }
      bays.forEach((b, i) => {
        S.add(box(b.w, 0.13, b.d, mat('#d4d4cf'), b.sx, 0.04, b.sz)); // wheel stop
        if (![0, 2, 5, 7].includes((i + (ux > 0 ? 1 : 0)) % 9)) { if ((i + (ux > 0 ? 1 : 0)) % 9 === 4) st.free.push(Object.assign({ux}, b)); return; }
        if ([1, 4, 7].includes(st.carN = (st.carN || 0) + 1)) return; const c = car(colors[ci++ % colors.length]); c.position.set(b.x, 0.04, b.z); c.rotation.y = b.ry; S.add(c);
      });
    }
    // caravans: two U-shapes (3 along the back, 2 on each side), Nesaj on the left wing
    const desks = [];
    for (const u of data.land.offices.units) {
      const inst = []; const g = caravan(u, inst); S.add(g); g.updateMatrixWorld(true);
      for (const d of inst) desks.push(Object.assign(d, {parent: g.matrixWorld.clone()}));
    }
    furnish(S, desks);
    // company signs: on the roof of the middle caravan, and on each gate
    const roofSign = (src, x, z, ry, band, title, w) => { const s = sign(src, w || 5.6, 2.1, band); s.position.set(x, 3.6, z); s.rotation.y = ry; S.add(s); st.roofs.push(s); for (const k of [-1, 1]) { const p = box(0.1, 0.55, 0.1, mat('#5B6470'), x + Math.cos(ry) * k * 2.4, 3.1, z - Math.sin(ry) * k * 2.4); S.add(p); st.roofs.push(p); } s.traverse(m => { if (m.isMesh) m.userData.info = {title, text: 'Offices of ' + title + '.'}; }); };
    roofSign(data.logos.samaa, -UXC, -18.6, 0, '#2C4428', 'SAMAA Engineering Consultation');
    roofSign(data.logos.bcc, UXC, -18.6, 0, '#1E5AA8', 'BCC — Main contractor');
    roofSign(data.logos.nesaj, -UXC - 21.3, -4, Math.PI / 2, '#1B7A93', 'NESAJ');
    const gateSign = (src, ux, band, title) => { const s = sign(src, 3.2, 1.2, band); s.position.set(ux + GW / 2 + 2.3, 1.0, Z1 + 0.6); S.add(s); for (const k of [-1, 1]) S.add(box(0.08, 1.0, 0.08, mat('#5B6470'), ux + GW / 2 + 2.3 + k * 1.4, 0, Z1 + 0.6)); s.traverse(m => { if (m.isMesh) m.userData.info = {title, text: 'Gate of the ' + title + ' compound.'}; }); };
    gateSign(data.logos.samaa, -UXC, '#2C4428', 'SAMAA / NESAJ'); gateSign(data.logos.bcc, UXC, '#1E5AA8', 'BCC');
    // lamp posts
    st.lamps = [];
    for (const [x, z] of [-UXC, UXC].flatMap(ux => [[ux - 5, 21.5], [ux + 5, 21.5], [ux - 21, 17], [ux + 21, 17], [ux - 9, -5], [ux + 9, -5]])) { S.add(box(0.15, 7, 0.15, mat('#4b5563'), x, 0, z)); const head = new T.Mesh(new T.BoxGeometry(0.9, 0.2, 0.4), mat('#e5e7eb')); head.position.set(x + 0.4, 7, z); S.add(head); const L = new T.PointLight('#ffd9a0', 0, 30, 2); L.position.set(x + 0.4, 6.7, z); S.add(L); st.lamps.push({L, head}); }
    // labels
    st.labels = [
      {p: new T.Vector3(-UXC, 7.5, -19), t: 'SAMAA · Consultant'}, {p: new T.Vector3(UXC, 7.5, -19), t: 'BCC · Main contractor'}, {p: new T.Vector3(-UXC - 20.9, 7, -4), t: 'NESAJ'},
      {p: new T.Vector3(-UXC, 4, Z1), t: 'SAMAA / NESAJ gate'}, {p: new T.Vector3(UXC, 4, Z1), t: 'BCC gate'}
    ].concat(st.villaLabels);
    // one car arriving at each compound through its gate, parking in a free bay, then leaving
    st.movers = yards.map((Y, i) => {
      const fb = st.free.filter(b => b.ux === Y.ux); const b = fb[Math.floor(fb.length / 2)] || {x: Y.ux, z: -8, ry: Math.PI};
      const ent = [b.x - Math.sin(b.ry) * 6, b.z - Math.cos(b.ry) * 6];
      const path = [[Y.ux, Z1 + 40], [Y.ux, Z1 + 3], [Y.ux, Z1 - 4], [Y.ux, Math.max(ent[1], -6)], ent, [b.x, b.z]];
      const m = car(i ? '#F1F1F1' : '#2F5D8A'); S.add(m);
      const hl = new T.SpotLight('#fff6d8', 0, 40, 0.5, 0.5); hl.position.set(0, 1, 2); hl.target.position.set(0, 0, 12); m.add(hl); m.add(hl.target);
      return {m, hl, path, off: i * 17, ux: Y.ux};
    });
    // engineers walking along the sidewalks
    st.walkers = [['eng', UXC, '#cfe0f5'], ['thobe', -UXC], ['worker', UXC], ['eng', -UXC, '#e8efe4'], ['eng', UXC, '#f2f2f2'], ['thobe', -UXC]].map(([kind, ux, tint], i) => { const p = person(kind, tint); S.add(p); return {p, k: i / 6, ux, speed: 1.15 + Math.random() * 0.35}; });
    // small groups standing and talking at the doors
    st.idle = [];
    for (const [x, z, ry, kind] of [[-UXC + 1.2, -15.2, Math.PI * 0.9, 'eng'], [-UXC - 0.2, -14.6, -0.4, 'thobe'], [UXC - 17.4, -2, Math.PI / 2, 'eng'], [UXC - 16.6, -0.9, -2.2, 'worker'], [-UXC + 17.2, 1, -1.6, 'eng']]) { const p = person(kind, '#dde7f2'); p.position.set(x, 0.2, z); p.rotation.y = ry; S.add(p); st.idle.push(p); }
    st.walkPath = [[-16.9, 7], [-16.9, -14.9], [16.9, -14.9], [16.9, 7], [16.9, -14.9], [-16.9, -14.9], [-16.9, 7]];
  }

  // ---------- camera control (orbit / pan / zoom; mouse & touch) ----------
  function controls(dom) {
    const c = st.cam; c.target = new T.Vector3(0, 2, 0); c.sph = {r: 140, th: 1.15, ph: 0.95};
    const apply = () => { const s = c.sph; s.ph = Math.max(0.15, Math.min(1.45, s.ph)); s.r = Math.max(6, Math.min(520, s.r)); st.camera.position.set(c.target.x + s.r * Math.sin(s.ph) * Math.cos(s.th), c.target.y + s.r * Math.cos(s.ph), c.target.z + s.r * Math.sin(s.ph) * Math.sin(s.th)); st.camera.lookAt(c.target); };
    c.apply = apply; apply();
    const pts = new Map(); let last = null, moved = 0;
    const pan = (dx, dy) => { const s = c.sph.r / 600; const f = new T.Vector3(Math.cos(c.sph.th), 0, Math.sin(c.sph.th)), r = new T.Vector3(-f.z, 0, f.x); c.target.addScaledVector(r, dx * s).addScaledVector(f, dy * s); };
    dom.addEventListener('pointerdown', e => { dom.setPointerCapture(e.pointerId); pts.set(e.pointerId, {x: e.clientX, y: e.clientY, b: e.button, sh: e.shiftKey}); moved = 0; st.tour = false; syncBtns(); });
    dom.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId); if (!p) return;
      if (pts.size === 1) { const dx = e.clientX - p.x, dy = e.clientY - p.y; moved += Math.abs(dx) + Math.abs(dy); if (p.b === 2 || p.sh) pan(-dx, -dy); else { c.sph.th += dx * 0.006; c.sph.ph -= dy * 0.005; } }
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), m = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}; if (last) { c.sph.r *= last.d / d; pan(-(m.x - last.m.x), -(m.y - last.m.y)); moved += 10; } last = {d, m}; }
      apply();
    });
    const up = e => { const p = pts.get(e.pointerId); pts.delete(e.pointerId); if (pts.size < 2) last = null; if (p && moved < 6 && e.type === 'pointerup') pick(e.clientX, e.clientY); };
    dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up);
    dom.addEventListener('contextmenu', e => e.preventDefault());
    dom.addEventListener('wheel', e => { e.preventDefault(); c.sph.r *= Math.exp(e.deltaY * 0.0012); apply(); st.tour = false; syncBtns(); }, {passive: false});
  }
  function pick(x, y) {
    const r = st.renderer.domElement.getBoundingClientRect(); const v = new T.Vector2((x - r.left) / r.width * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    const rc = new T.Raycaster(); rc.setFromCamera(v, st.camera);
    const hit = rc.intersectObjects(st.scene.children, true).find(h => h.object.userData.info);
    const card = st.root.querySelector('.card');
    if (!hit) { card.hidden = true; return; }
    card.hidden = false; card.innerHTML = ''; const b = document.createElement('b'); b.textContent = hit.object.userData.info.title; const t = document.createElement('div'); t.textContent = hit.object.userData.info.text || ''; card.append(b, t);
  }
  function setInside(on) { st.inside = on; for (const r of st.roofs) r.visible = !on; if (on) { st.cam.target.set(-27.8, 1, -12); Object.assign(st.cam.sph, {r: 34, ph: 0.62}); st.cam.apply(); st.tour = false; } syncBtns(); }
  function syncBtns() { if (!st) return; st.root.querySelector('[data-a=inside]').setAttribute('aria-pressed', !!st.inside); st.root.querySelector('[data-a=tour]').setAttribute('aria-pressed', st.tour); st.root.querySelector('[data-a=night]').setAttribute('aria-pressed', st.night); st.root.querySelector('[data-a=labels]').setAttribute('aria-pressed', st.showLabels); }
  function setNight(on) {
    st.night = on; const S = st.scene;
    const sky = document.createElement('canvas'); sky.width = 2; sky.height = 256; const sc = sky.getContext('2d'); const gr = sc.createLinearGradient(0, 0, 0, 256);
    if (on) { gr.addColorStop(0, '#050b18'); gr.addColorStop(1, '#1c2a40'); } else { gr.addColorStop(0, '#6fa8dc'); gr.addColorStop(0.7, '#cfe3f3'); gr.addColorStop(1, '#efe6d2'); }
    sc.fillStyle = gr; sc.fillRect(0, 0, 2, 256); const stx = new T.CanvasTexture(sky); S.background = stx; S.fog = new T.Fog(on ? '#141f33' : '#e3e4dc', 230, 650);
    st.sun.intensity = on ? 0.06 : 0.66; st.hemi.intensity = on ? 0.16 : 0.5; st.M.lamp.emissive = new T.Color(on ? '#ffe2a8' : '#000');
    st.M.glass.emissive = new T.Color(on ? '#f6c97a' : '#000000'); st.M.screen.emissive = new T.Color(on ? '#5fa8ff' : '#0b2540');
    for (const l of st.lamps) { l.L.intensity = on ? 1.7 : 0; l.head.material.emissive = new T.Color(on ? '#ffe3b0' : '#000'); }
    for (const mv of st.movers) mv.hl.intensity = on ? 3 : 0; syncBtns();
  }

  // ---------- loop ----------
  function lerpPath(path, t) {
    const L = []; let tot = 0; for (let i = 1; i < path.length; i++) { const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); L.push(d); tot += d; }
    let s = t * tot; for (let i = 0; i < L.length; i++) { if (s <= L[i]) { const k = s / L[i]; const a = path[i], b = path[i + 1]; return {x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, ang: Math.atan2(b[0] - a[0], b[1] - a[1])}; } s -= L[i]; }
    const a = path[path.length - 2], b = path[path.length - 1]; return {x: b[0], z: b[1], ang: Math.atan2(b[0] - a[0], b[1] - a[1])};
  }
  function frame(now) {
    if (!st) return; st.raf = requestAnimationFrame(frame);
    const t = now / 1000, dt = Math.min(0.05, t - (st.t || t)); st.t = t;
    if (st.tour) { st.cam.sph.th += dt * 0.12; st.cam.apply(); }
    // cars: 0–14 s drive in, 14–22 s parked, 22–36 s drive out, 36–44 s away (each compound offset)
    const open = {};
    for (const mv of st.movers) {
      const cyc = (t + mv.off) % 44; let u, rev = false;
      if (cyc < 14) u = cyc / 14; else if (cyc < 22) u = 1; else if (cyc < 36) { u = 1 - (cyc - 22) / 14; rev = true; } else u = 0;
      const e = u * u * (3 - 2 * u); const q = lerpPath(mv.path, e); mv.m.position.set(q.x, 0.04, q.z); mv.m.rotation.y = q.ang + (rev ? Math.PI : 0);
      if (Math.abs(q.x - mv.ux) < 4 && Math.abs(q.z - 25) < 12) open[mv.ux] = true;
    }
    for (const l of st.leaves) { const tgt = open[l.ux] ? -l.s * 1.45 : 0; l.pv.rotation.y += (tgt - l.pv.rotation.y) * Math.min(1, dt * 3); }
    if (!st.walkLen) { st.walkLen = 0; for (let i = 1; i < st.walkPath.length; i++) st.walkLen += Math.hypot(st.walkPath[i][0] - st.walkPath[i - 1][0], st.walkPath[i][1] - st.walkPath[i - 1][1]); }
    for (const w of st.walkers) { w.k = (w.k + dt * w.speed / st.walkLen) % 1; const p = lerpPath(st.walkPath, w.k); w.p.position.x = w.ux + p.x; w.p.position.z = p.z; const da = Math.atan2(Math.sin(p.ang - w.p.rotation.y), Math.cos(p.ang - w.p.rotation.y)); w.p.rotation.y += da * Math.min(1, dt * 8); animatePerson(w.p, true, dt, t); }
    for (const p of st.idle) animatePerson(p, false, dt, t);
    st.renderer.render(st.scene, st.camera);
    // labels
    const r = st.renderer.domElement; const W = r.clientWidth, H = r.clientHeight; const v = new T.Vector3();
    st.labels.forEach((l, i) => {
      const el = st.labelEls[i]; if (!st.showLabels || (l.v && (st.cam.sph.r > 260 || st.camera.position.distanceTo(l.p) > 150))) { el.style.display = 'none'; return; }
      v.copy(l.p).project(st.camera); if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) { el.style.display = 'none'; return; }
      el.style.display = ''; el.style.transform = 'translate(' + ((v.x + 1) / 2 * W).toFixed(1) + 'px,' + ((1 - v.y) / 2 * H).toFixed(1) + 'px) translate(-50%,-100%)';
    });
  }

  function open(data) {
    if (st) close();
    if (!document.getElementById('o3dcss')) { const s = document.createElement('style'); s.id = 'o3dcss'; s.textContent = css; document.head.appendChild(s); }
    const root = document.createElement('div'); root.className = 'o3d'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', '3D site offices');
    root.innerHTML = '<div class="bar"><div class="ttl">Site offices · 3D<small>SAMAA consultant · BCC main contractor · NESAJ · villas coloured by ' + data.stageTitle.replace(/[<&>]/g, '') + '</small></div><span class="sp"></span>' +
      '<button data-a="inside" aria-pressed="false">Inside</button><button data-a="tour" aria-pressed="true">Tour</button><button data-a="night" aria-pressed="false">Night</button><button data-a="labels" aria-pressed="true">Labels</button><button data-a="reset">Reset</button><button class="x" data-a="close" aria-label="Close">✕</button></div>' +
      '<div class="card" hidden></div><div class="note">Layout from your sketch · sizes approximate · tap a caravan or villa</div>';
    document.body.appendChild(root); document.body.style.overflow = 'hidden';
    const renderer = new T.WebGLRenderer({antialias: true, preserveDrawingBuffer: !!window.__O3D_TEST}); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
    root.prepend(renderer.domElement);
    const scene = new T.Scene(); const camera = new T.PerspectiveCamera(45, 1, 0.5, 2000);
    st = {root, renderer, scene, camera, cam: {}, windows: [], tour: true, night: false, showLabels: true, inside: false};
    const hemi = new T.HemisphereLight('#ffffff', '#b9a98a', 0.75); scene.add(hemi); st.hemi = hemi;
    const sun = new T.DirectionalLight('#fff4e0', 1.15); sun.position.set(-90, 140, 60); sun.castShadow = true; const sm = (navigator.hardwareConcurrency || 4) >= 6 && !/Mobi|Android/i.test(navigator.userAgent) ? 4096 : 2048; sun.shadow.mapSize.set(sm, sm);
    Object.assign(sun.shadow.camera, {left: -75, right: 75, top: 75, bottom: -75, near: 10, far: 400}); sun.shadow.bias = -0.0005; scene.add(sun); st.sun = sun;
    build(data);
    st.labelEls = st.labels.map(l => { const d = document.createElement('div'); d.className = 'lbl' + (l.v ? ' v' : ''); d.textContent = l.t; root.appendChild(d); return d; });
    setNight(false); controls(renderer.domElement);
    const fit = () => { const w = root.clientWidth, h = root.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
    fit(); st.onResize = fit; window.addEventListener('resize', fit);
    root.addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (!b) return; const a = b.dataset.a;
      if (a === 'close') close(); else if (a === 'tour') { st.tour = !st.tour; syncBtns(); } else if (a === 'night') setNight(!st.night); else if (a === 'labels') { st.showLabels = !st.showLabels; syncBtns(); } else if (a === 'inside') setInside(!st.inside);
      else if (a === 'reset') { st.cam.target.set(0, 2, 0); Object.assign(st.cam.sph, {r: 140, th: 1.15, ph: 0.95}); st.cam.apply(); } });
    st.onKey = e => { if (e.key === 'Escape') close(); }; window.addEventListener('keydown', st.onKey);
    st.raf = requestAnimationFrame(frame);
  }
  function close() {
    if (!st) return; cancelAnimationFrame(st.raf); window.removeEventListener('resize', st.onResize); window.removeEventListener('keydown', st.onKey);
    st.renderer.dispose(); st.root.remove(); document.body.style.overflow = ''; st = null;
  }
  window.Offices3D = {open, close, _state: () => st};
})();
