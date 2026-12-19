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
  function gravelTex(base, n) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d'); c.fillStyle = base; c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < (n || 2600); i++) { const v = 150 + Math.random() * 90 | 0; c.fillStyle = 'rgba(' + v + ',' + (v - 6) + ',' + (v - 16) + ',' + (0.35 + Math.random() * 0.5).toFixed(2) + ')'; const r = Math.random() * 1.6 + 0.4; c.beginPath(); c.arc(Math.random() * 256, Math.random() * 256, r, 0, 7); c.fill(); }
    const t = new T.CanvasTexture(cv); t.wrapS = t.wrapT = T.RepeatWrapping; return t;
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
    // partitions: office walls with doors near the front, kitchen | WC wall, lobby wall with two doors
    W(-1.98, -1.88, -2.9, 1.55, inner); W(-1.98, -1.88, 2.77, 2.9, inner); W(1.77, 1.87, -2.9, 1.55, inner); W(1.77, 1.87, 2.77, 2.9, inner);
    W(-0.11, -0.01, -2.9, 0.01, inner); W(-1.93, -1.77, -0.04, 0.06, inner); W(-0.85, 0.8, -0.04, 0.06, inner); W(1.68, 1.82, -0.04, 0.06, inner);
    // windows
    const win = (x, z, w, h, y, side) => { const m = new T.Mesh(new T.BoxGeometry(side ? 0.06 : w, h, side ? w : 0.06), glass); m.position.set(x, H0 + y, z); g.add(m); st.windows.push(m); };
    for (const s of [-1, 1]) { win(s * 4, 2.93, 1.6, 1.1, 1.5); win(s * 4, -2.93, 1.6, 1.1, 1.5); win(s * 6.03, 0, 1.4, 1.1, 1.5, true); }
    win(-0.95, -2.93, 0.8, 0.5, 2.0); win(0.95, -2.93, 0.5, 0.4, 2.2);
    // entrance door (open), steps and a small canopy
    const door = box(0.9, 2.1, 0.05, st.M.door, 0, H0, 0); door.position.set(-0.05 + 0.45 * Math.cos(1.1), H0 + 1.05, 2.9 + 0.45 * Math.sin(1.1)); door.rotation.y = -1.1; g.add(door);
    g.add(box(1.6, 0.22, 1.2, st.M.step, 0, 0, 3.5)); g.add(box(1.6, 0.22, 0.6, st.M.step, 0, 0.22, 3.2));
    g.add(box(2.2, 0.08, 1.3, st.M.roof, 0, H0 + 2.35, 3.5));
    // kitchen (next to the left office) and WC (next to the right office)
    g.add(box(1.75, 0.9, 0.6, st.M.counter, -1.0, H0, -2.55)); g.add(box(0.5, 0.05, 0.4, st.M.steel, -0.7, H0 + 0.9, -2.55));
    g.add(box(0.6, 1.5, 0.6, st.M.fridge, -1.55, H0, -1.6)); g.add(box(0.5, 0.3, 0.35, st.M.dark, -1.3, H0 + 0.9, -2.6));
    const wc = new T.Mesh(new T.CylinderGeometry(0.2, 0.17, 0.42, 14), st.M.white); wc.position.set(1.3, H0 + 0.21, -2.4); g.add(wc); g.add(box(0.45, 0.35, 0.18, st.M.white, 1.3, H0 + 0.4, -2.75));
    g.add(box(0.45, 0.15, 0.35, st.M.white, 0.35, H0 + 0.8, -2.65)); g.add(box(0.45, 0.6, 0.03, st.M.mirror, 0.35, H0 + 1.25, -2.83));
    g.add(box(0.3, 1.1, 0.3, st.M.cooler, 1.5, H0, 2.5)); // water cooler in the lobby
    // two engineers' desks in each office: laptop + 3 chairs each
    for (const ox of [-4.0, 4.0]) for (const dx of [-1.0, 1.0]) inst.push({x: ox + dx, z: -1.55, ry: 0});
    g.position.set(u.x, 0, u.z); g.rotation.y = (u.rot || 0) * Math.PI / 180;
    const info = {title: co.name, text: 'Office caravan: 2 offices (2 engineers’ desks each, laptop and 3 chairs per desk), kitchen next to the left office, WC next to the right office.'};
    g.traverse(m => { if (m.isMesh) m.userData.info = info; });
    return g;
  }
  function furnish(S, desks) {
    // desks are in caravan-local coordinates; instanced for speed
    const n = desks.length; const mk = (geo, m, count) => { const im = new T.InstancedMesh(geo, m, count); im.castShadow = true; im.receiveShadow = true; S.add(im); return im; };
    const top = mk(new T.BoxGeometry(1.4, 0.05, 0.7), st.M.desk, n), pan = mk(new T.BoxGeometry(1.36, 0.68, 0.04), st.M.deskPanel, n);
    const lb = mk(new T.BoxGeometry(0.34, 0.02, 0.24), st.M.dark, n), ls = mk(new T.BoxGeometry(0.34, 0.22, 0.015), st.M.screen, n);
    const seat = mk(new T.BoxGeometry(0.46, 0.08, 0.46), st.M.chair, n * 3), back = mk(new T.BoxGeometry(0.46, 0.5, 0.06), st.M.chair, n * 3), post = mk(new T.CylinderGeometry(0.03, 0.03, 0.42, 6), st.M.steel, n * 3);
    const o = new T.Object3D(), w = new T.Matrix4(); let k = 0, c = 0;
    const put = (im, i, x, y, z, ry, rx) => { o.position.set(x, y, z); o.rotation.set(rx || 0, ry || 0, 0); o.updateMatrix(); w.multiplyMatrices(desks[k].parent, o.matrix); im.setMatrixAt(i, w); };
    for (k = 0; k < n; k++) {
      const d = desks[k]; const y0 = 0.45;
      put(top, k, d.x, y0 + 0.74, d.z); put(pan, k, d.x, y0 + 0.38, d.z - 0.3);
      put(lb, k, d.x, y0 + 0.78, d.z + 0.05); put(ls, k, d.x, y0 + 0.9, d.z - 0.07, 0, -0.25);
      for (const [cx, cz, ry] of [[0, -0.75, 0], [-0.38, 0.75, Math.PI], [0.38, 0.75, Math.PI]]) {
        put(seat, c, d.x + cx, y0 + 0.46, d.z + cz, ry); put(back, c, d.x + cx, y0 + 0.75, d.z + cz + (ry ? 0.22 : -0.22), ry); put(post, c, d.x + cx, y0 + 0.21, d.z + cz); c++;
      }
    }
    for (const im of [top, pan, lb, ls, seat, back, post]) im.instanceMatrix.needsUpdate = true;
  }
  function car(color) {
    const g = new T.Group(); const body = mat(color, {roughness: 0.35, metalness: 0.4});
    g.add(box(1.8, 0.7, 4.4, body, 0, 0.3, 0)); g.add(box(1.6, 0.6, 2.3, mat('#2c3a46', {roughness: 0.2, metalness: 0.5}), 0, 1.0, -0.2));
    for (const [x, z] of [[-0.8, 1.4], [0.8, 1.4], [-0.8, -1.4], [0.8, -1.4]]) { const w = new T.Mesh(new T.CylinderGeometry(0.34, 0.34, 0.25, 14), mat('#1b1f24')); w.rotation.z = Math.PI / 2; w.position.set(x, 0.34, z); g.add(w); }
    g.traverse(m => { if (m.isMesh) m.castShadow = true; });
    return g;
  }
  function person(color) { const g = new T.Group(); const b = new T.Mesh(new T.CylinderGeometry(0.22, 0.26, 1.2, 8), mat(color)); b.position.y = 0.9; g.add(b); const h = new T.Mesh(new T.SphereGeometry(0.2, 10, 8), mat('#d7b48f')); h.position.y = 1.7; g.add(h); const hat = new T.Mesh(new T.SphereGeometry(0.22, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat('#f2f2f2')); hat.position.y = 1.75; g.add(hat); g.traverse(m => { if (m.isMesh) m.castShadow = true; }); return g; }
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
    st.M = {wall: mat('#F6F7F4'), inner: mat('#ECEBE6'), roof: mat('#C9CED4'), skirt: mat('#7D858D'), floor: mat('#C7B9A3'), glass: mat('#2E4A63', {roughness: 0.2, metalness: 0.4}),
      door: mat('#7a5a3c'), step: mat('#B8BBBE'), counter: mat('#d9d2c3'), steel: mat('#9aa3ab', {metalness: 0.6, roughness: 0.4}), fridge: mat('#eceff1'), dark: mat('#2a2f35'),
      white: mat('#fafafa', {roughness: 0.3}), mirror: mat('#a9c3d6', {metalness: 0.6, roughness: 0.1}), cooler: mat('#e8f1f8'), desk: mat('#B9895B'), deskPanel: mat('#9c7048'),
      chair: mat('#26303a'), screen: mat('#1b2836', {emissive: new T.Color('#0b2540')})};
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
    // compound: gravel (Saudi "bahs") inside a chain-link fence, gate in the middle of the front
    const X0 = -42, X1 = 42, Z0 = -25, Z1 = 25, GW = 8;
    const grav = gravelTex('#CEC6B4', 3200); grav.repeat.set(1, 1);
    flat([[X0, Z0], [X1, Z0], [X1, Z1], [X0, Z1]], new T.MeshStandardMaterial({color: '#ffffff', map: grav, roughness: 1}), 0.04);
    // access track from the gate to the road
    flat([[-GW / 2, Z1], [GW / 2, Z1], [GW / 2 + 1, Z1 + 30], [-GW / 2 - 1, Z1 + 30]], new T.MeshStandardMaterial({color: '#ffffff', map: grav, roughness: 1}), 0.035);
    const mt = meshTex(); const meshMat = new T.MeshStandardMaterial({map: mt, transparent: true, alphaTest: 0.3, side: T.DoubleSide, roughness: 0.6, metalness: 0.4});
    const postM = mat('#8d969e', {metalness: 0.6, roughness: 0.4});
    const fenceRun = (ax, az, bx, bz) => {
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.5) return; const ang = Math.atan2(bz - az, bx - ax);
      const tex = mt.clone(); tex.needsUpdate = true; tex.repeat.set(L / 0.6, 2.1 / 0.6);
      const pm = meshMat.clone(); pm.map = tex; const p = new T.Mesh(new T.PlaneGeometry(L, 2.1), pm); p.position.set((ax + bx) / 2, 1.1, (az + bz) / 2); p.rotation.y = -ang; S.add(p);
      const rail = new T.Mesh(new T.CylinderGeometry(0.03, 0.03, L, 6), postM); rail.rotation.z = Math.PI / 2; rail.rotation.y = -ang; rail.position.set((ax + bx) / 2, 2.15, (az + bz) / 2); S.add(rail);
      const n = Math.ceil(L / 3); for (let i = 0; i <= n; i++) { const t = i / n; const q = new T.Mesh(new T.CylinderGeometry(0.045, 0.045, 2.3, 6), postM); q.position.set(ax + (bx - ax) * t, 1.15, az + (bz - az) * t); q.castShadow = true; S.add(q); }
    };
    fenceRun(X0, Z0, X1, Z0); fenceRun(X1, Z0, X1, Z1); fenceRun(X1, Z1, GW / 2, Z1); fenceRun(-GW / 2, Z1, X0, Z1); fenceRun(X0, Z1, X0, Z0);
    // gate: two mesh leaves that swing open
    st.leaves = [];
    for (const s of [-1, 1]) {
      const pv = new T.Group(); pv.position.set(s * GW / 2, 0, Z1); S.add(pv);
      const fr = new T.Mesh(new T.BoxGeometry(GW / 2, 2.0, 0.06), new T.MeshStandardMaterial({map: (() => { const t = mt.clone(); t.needsUpdate = true; t.repeat.set(GW / 2 / 0.6, 2 / 0.6); return t; })(), transparent: true, alphaTest: 0.3, side: T.DoubleSide, metalness: 0.4, roughness: 0.5}));
      fr.position.set(-s * GW / 4, 1.1, 0); pv.add(fr);
      for (const yy of [0.12, 2.08]) { const r = new T.Mesh(new T.BoxGeometry(GW / 2, 0.07, 0.07), postM); r.position.set(-s * GW / 4, yy, 0); pv.add(r); }
      const gp = new T.Mesh(new T.BoxGeometry(0.25, 2.6, 0.25), mat('#5B6470')); gp.position.set(s * GW / 2, 1.3, Z1); S.add(gp);
      st.leaves.push({pv, s});
    }
    // caravans: two U-shapes (3 along the back, 2 on each side), Nesaj on the left wing
    const desks = [];
    for (const u of data.land.offices.units) {
      const inst = []; const g = caravan(u, inst); S.add(g); g.updateMatrixWorld(true);
      for (const d of inst) desks.push(Object.assign(d, {parent: g.matrixWorld.clone()}));
    }
    furnish(S, desks);
    // company signs on posts in front of each group
    const signAt = (src, x, z, ry, band, title) => { const s = sign(src, 5.2, 2.0, band); s.position.set(x, 3.3, z); s.rotation.y = ry; S.add(s); for (const k of [-1, 1]) S.add(box(0.12, 3.3, 0.12, mat('#5B6470'), x + Math.cos(ry) * k * 2.3, 0, z - Math.sin(ry) * k * 2.3)); s.traverse(m => { if (m.isMesh) m.userData.info = {title, text: 'Offices of ' + title + '.'}; }); };
    signAt(data.logos.samaa, -21, -12.6, 0, '#2C4428', 'SAMAA Engineering Consultation');
    signAt(data.logos.bcc, 21, -12.6, 0, '#1E5AA8', 'BCC — Main contractor');
    signAt(data.logos.nesaj, -30.6, -4, Math.PI / 2, '#1B7A93', 'NESAJ');
    // parking in front of the offices (on gravel, concrete wheel stops), cars nose-in
    const colors = ['#ffffff', '#c0c4c8', '#1d1f22', '#8b1e22', '#2f5d8a', '#e9e9e9', '#5b6470', '#ffffff', '#9aa0a6', '#204a33', '#f5f5f5', '#b8860b'];
    st.free = []; let ci = 0;
    for (let x = X0 + 2.5; x <= X1 - 2.5; x += 2.8) {
      if (Math.abs(x) < GW / 2 + 1.5) continue;
      S.add(box(1.6, 0.14, 0.22, mat('#c9c9c4'), x, 0, 10.4));
      const busy = ((x * 7.3 | 0) % 4) !== 0;
      if (busy) { const c = car(colors[ci++ % colors.length]); c.position.set(x, 0, 13.2); c.rotation.y = Math.PI; S.add(c); }
      else st.free.push(x);
    }
    // lamp posts
    st.lamps = [];
    for (const [x, z] of [[-30, 19], [-10, 19], [10, 19], [30, 19], [-21, -4], [21, -4]]) { S.add(box(0.15, 7, 0.15, mat('#4b5563'), x, 0, z)); const head = new T.Mesh(new T.BoxGeometry(0.9, 0.2, 0.4), mat('#e5e7eb')); head.position.set(x + 0.4, 7, z); S.add(head); const L = new T.PointLight('#ffd9a0', 0, 34, 2); L.position.set(x + 0.4, 6.7, z); S.add(L); st.lamps.push({L, head}); }
    // labels
    st.labels = [
      {p: new T.Vector3(-21, 7, -19), t: 'SAMAA · Consultant'}, {p: new T.Vector3(21, 7, -19), t: 'BCC · Main contractor'}, {p: new T.Vector3(-36, 6.5, -4), t: 'NESAJ'},
      {p: new T.Vector3(0, 4, Z1), t: 'Gate'}, {p: new T.Vector3(-24, 3.5, 13), t: 'Parking'}, {p: new T.Vector3(24, 3.5, 13), t: 'Parking'}
    ].concat(st.villaLabels);
    // a car arriving through the gate to a free bay, then leaving
    const bx = st.free.length ? st.free[Math.floor(st.free.length / 2)] : 14;
    st.path = [[0, Z1 + 30], [0, Z1 + 4], [0, Z1 - 4], [bx * 0.4, 19], [bx, 19], [bx, 13.2]];
    st.mover = car('#E8E9EA'); S.add(st.mover);
    const hl = new T.SpotLight('#fff6d8', 0, 40, 0.5, 0.5); hl.position.set(0, 1, 2); hl.target.position.set(0, 0, 12); st.mover.add(hl); st.mover.add(hl.target); st.headlight = hl;
    // engineers walking between the caravans in each courtyard
    st.walkers = [['#1E5AA8', 21], ['#2C4428', -21], ['#f08a24', 21], ['#1B7A93', -21]].map(([c, ux], i) => { const p = person(c); S.add(p); return {p, k: i / 4, ux}; });
    st.walkPath = [[-8, -13], [8, -13], [8, 6], [0, 9], [-8, 6], [-8, -13]];
  }

  // ---------- camera control (orbit / pan / zoom; mouse & touch) ----------
  function controls(dom) {
    const c = st.cam; c.target = new T.Vector3(0, 2, 0); c.sph = {r: 120, th: 1.15, ph: 0.95};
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
  function setInside(on) { st.inside = on; for (const r of st.roofs) r.visible = !on; if (on) { st.cam.target.set(-21, 1, -12); Object.assign(st.cam.sph, {r: 34, ph: 0.62}); st.cam.apply(); st.tour = false; } syncBtns(); }
  function syncBtns() { if (!st) return; st.root.querySelector('[data-a=inside]').setAttribute('aria-pressed', !!st.inside); st.root.querySelector('[data-a=tour]').setAttribute('aria-pressed', st.tour); st.root.querySelector('[data-a=night]').setAttribute('aria-pressed', st.night); st.root.querySelector('[data-a=labels]').setAttribute('aria-pressed', st.showLabels); }
  function setNight(on) {
    st.night = on; const S = st.scene;
    S.background = new T.Color(on ? '#0d1626' : '#cfe3f3'); S.fog = new T.Fog(on ? '#0d1626' : '#cfe3f3', 260, 700);
    st.sun.intensity = on ? 0.06 : 0.62; st.hemi.intensity = on ? 0.16 : 0.5;
    st.M.glass.emissive = new T.Color(on ? '#f6c97a' : '#000000'); st.M.screen.emissive = new T.Color(on ? '#5fa8ff' : '#0b2540');
    for (const l of st.lamps) { l.L.intensity = on ? 2.2 : 0; l.head.material.emissive = new T.Color(on ? '#ffe3b0' : '#000'); }
    st.headlight.intensity = on ? 3 : 0; syncBtns();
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
    // car cycle: 0–14 s drive in, 14–20 s parked, 20–34 s drive out, 34–40 s away
    const cyc = (t % 40); let u, rev = false;
    if (cyc < 14) u = cyc / 14; else if (cyc < 20) u = 1; else if (cyc < 34) { u = 1 - (cyc - 20) / 14; rev = true; } else u = 0;
    const e = u * u * (3 - 2 * u); const q = lerpPath(st.path, e); st.mover.position.set(q.x, 0, q.z); st.mover.rotation.y = q.ang + (rev ? Math.PI : 0);
    const dGate = Math.hypot(q.x, q.z - 25); for (const l of st.leaves) { const tgt = dGate < 16 ? l.s * 1.45 : 0; l.pv.rotation.y += (tgt - l.pv.rotation.y) * Math.min(1, dt * 3); }
    for (const w of st.walkers) { w.k = (w.k + dt * 0.018) % 1; const p = lerpPath(st.walkPath, w.k); w.p.position.set(w.ux + p.x, 0, p.z); w.p.rotation.y = p.ang; }
    st.renderer.render(st.scene, st.camera);
    // labels
    const r = st.renderer.domElement; const W = r.clientWidth, H = r.clientHeight; const v = new T.Vector3();
    st.labels.forEach((l, i) => {
      const el = st.labelEls[i]; if (!st.showLabels || (l.v && st.cam.sph.r > 260)) { el.style.display = 'none'; return; }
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
    const sun = new T.DirectionalLight('#fff4e0', 1.15); sun.position.set(-90, 140, 60); sun.castShadow = true; const sm = Math.min(2048, (navigator.hardwareConcurrency || 4) >= 6 ? 2048 : 1024); sun.shadow.mapSize.set(sm, sm);
    Object.assign(sun.shadow.camera, {left: -75, right: 75, top: 75, bottom: -75, near: 10, far: 400}); sun.shadow.bias = -0.0005; scene.add(sun); st.sun = sun;
    build(data);
    st.labelEls = st.labels.map(l => { const d = document.createElement('div'); d.className = 'lbl' + (l.v ? ' v' : ''); d.textContent = l.t; root.appendChild(d); return d; });
    setNight(false); controls(renderer.domElement);
    const fit = () => { const w = root.clientWidth, h = root.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
    fit(); st.onResize = fit; window.addEventListener('resize', fit);
    root.addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (!b) return; const a = b.dataset.a;
      if (a === 'close') close(); else if (a === 'tour') { st.tour = !st.tour; syncBtns(); } else if (a === 'night') setNight(!st.night); else if (a === 'labels') { st.showLabels = !st.showLabels; syncBtns(); } else if (a === 'inside') setInside(!st.inside);
      else if (a === 'reset') { st.cam.target.set(0, 2, 0); Object.assign(st.cam.sph, {r: 120, th: 1.15, ph: 0.95}); st.cam.apply(); } });
    st.onKey = e => { if (e.key === 'Escape') close(); }; window.addEventListener('keydown', st.onKey);
    st.raf = requestAnimationFrame(frame);
  }
  function close() {
    if (!st) return; cancelAnimationFrame(st.raf); window.removeEventListener('resize', st.onResize); window.removeEventListener('keydown', st.onKey);
    st.renderer.dispose(); st.root.remove(); document.body.style.overflow = ''; st = null;
  }
  window.Offices3D = {open, close, _state: () => st};
})();
