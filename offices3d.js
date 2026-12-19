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

  // ---------- portacabin office building ----------
  function cabin(o) {
    // o: {w, d, floors, x, z, ry, band, name, sign, logo}
    const g = new T.Group(); const fh = 3.0; const wall = mat('#F7F8F6'), roof = mat('#D9DDE2'), band = mat(o.band), glass = mat('#2E4A63', {roughness: 0.25, metalness: 0.35, emissive: new T.Color('#000000')});
    for (let f = 0; f < o.floors; f++) {
      const b = box(o.w, fh - 0.15, o.d, wall, 0, f * fh + 0.45, 0); g.add(b);
      g.add(box(o.w + 0.08, 0.35, o.d + 0.08, band, 0, f * fh + 0.45 + fh - 0.5, 0));
      // windows on both long sides
      const n = Math.max(2, Math.floor(o.w / 3.2));
      for (let i = 0; i < n; i++) { const x = -o.w / 2 + (i + 0.5) * o.w / n; for (const s of [-1, 1]) { const w = new T.Mesh(new T.BoxGeometry(1.4, 1.1, 0.08), glass); w.position.set(x, f * fh + 0.45 + 1.55, s * (o.d / 2 + 0.03)); g.add(w); st.windows.push(w); } }
    }
    g.add(box(o.w + 0.5, 0.25, o.d + 0.5, roof, 0, o.floors * fh + 0.3, 0));
    // base skirt
    g.add(box(o.w, 0.45, o.d, mat('#8E959C'), 0, 0, 0));
    // entrance canopy and steps
    g.add(box(3.2, 0.12, 1.6, roof, 0, 2.75, o.d / 2 + 0.8)); g.add(box(2.4, 0.45, 1.2, mat('#B9BEC4'), 0, 0, o.d / 2 + 0.6));
    if (o.floors > 1) { // external stair + walkway
      const s = mat('#5B6470'); g.add(box(1.2, 0.1, o.d + 1.4, s, o.w / 2 + 0.7, fh + 0.4, 0));
      for (let i = 0; i < 10; i++) g.add(box(1.2, 0.18, 0.32, s, o.w / 2 + 0.7, i * 0.3 + 0.3, o.d / 2 + 0.3 - i * 0.32));
      g.add(box(o.w, 0.1, 1.2, s, 0, fh + 0.4, o.d / 2 + 0.6)); g.add(box(o.w, 0.9, 0.05, s, 0, fh + 0.5, o.d / 2 + 1.2));
    }
    // roof sign
    if (o.logo || o.sign) {
      const tex = o.logo ? imgTex(o.logo) : textTex([o.sign], {band: o.band});
      const sg = new T.Mesh(new T.PlaneGeometry(Math.min(o.w * 0.6, 8), Math.min(o.w * 0.6, 8) * 0.39), new T.MeshStandardMaterial({map: tex, roughness: 0.6}));
      sg.position.set(0, o.floors * fh + 1.55, o.d / 2 - 0.4); g.add(sg);
      const back = new T.Mesh(sg.geometry, sg.material); back.rotation.y = Math.PI; back.position.copy(sg.position); back.position.z -= 0.03; g.add(back);
      for (const sx of [-1, 1]) g.add(box(0.1, 1.2, 0.1, mat('#5B6470'), sx * Math.min(o.w * 0.28, 3.6), o.floors * fh + 0.4, o.d / 2 - 0.45));
    }
    g.position.set(o.x, 0, o.z); g.rotation.y = o.ry || 0;
    g.traverse(m => { if (m.isMesh) m.userData.info = {title: o.name, text: o.text}; });
    return g;
  }
  function car(color) {
    const g = new T.Group(); const body = mat(color, {roughness: 0.35, metalness: 0.4});
    g.add(box(1.8, 0.7, 4.4, body, 0, 0.3, 0)); g.add(box(1.6, 0.6, 2.3, mat('#2c3a46', {roughness: 0.2, metalness: 0.5}), 0, 1.0, -0.2));
    for (const [x, z] of [[-0.8, 1.4], [0.8, 1.4], [-0.8, -1.4], [0.8, -1.4]]) { const w = new T.Mesh(new T.CylinderGeometry(0.34, 0.34, 0.25, 14), mat('#1b1f24')); w.rotation.z = Math.PI / 2; w.position.set(x, 0.34, z); g.add(w); }
    g.traverse(m => { if (m.isMesh) m.castShadow = true; });
    return g;
  }
  function palm() {
    const g = new T.Group(); const trunk = new T.Mesh(new T.CylinderGeometry(0.18, 0.28, 6, 8), mat('#8B6B47')); trunk.position.y = 3; trunk.castShadow = true; g.add(trunk);
    const leaf = mat('#3F7D3A');
    for (let i = 0; i < 8; i++) { const l = new T.Mesh(new T.ConeGeometry(0.35, 3.2, 4), leaf); l.position.set(Math.cos(i * 0.785) * 1.3, 5.8, Math.sin(i * 0.785) * 1.3); l.rotation.z = Math.cos(i * 0.785) * -1.1; l.rotation.x = Math.sin(i * 0.785) * 1.1; l.castShadow = true; g.add(l); }
    return g;
  }
  function person(color) { const g = new T.Group(); const b = new T.Mesh(new T.CylinderGeometry(0.22, 0.26, 1.2, 8), mat(color)); b.position.y = 0.9; g.add(b); const h = new T.Mesh(new T.SphereGeometry(0.2, 10, 8), mat('#d7b48f')); h.position.y = 1.7; g.add(h); const hat = new T.Mesh(new T.SphereGeometry(0.22, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat('#f2c230')); hat.position.y = 1.75; g.add(hat); g.traverse(m => { if (m.isMesh) m.castShadow = true; }); return g; }

  // ---------- scene ----------
  function build(data) {
    const [cx, cy] = data.centre; const P = []; for (let i = 0; i < data.compound.length; i += 2) P.push([(data.compound[i] - cx) * K, (data.compound[i + 1] - cy) * K]);
    st.poly = P;
    const S = st.scene;
    // ground
    const ground = new T.Mesh(new T.PlaneGeometry(900, 900), mat('#DCCFB4', {roughness: 1})); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; S.add(ground);
    const flat = (pts, color, y, o) => { const sh = new T.Shape(pts.map(([x, z]) => new T.Vector2(x, -z))); const m = new T.Mesh(new T.ShapeGeometry(sh), mat(color, o)); m.rotation.x = -Math.PI / 2; m.position.y = y; m.receiveShadow = true; S.add(m); return m; };
    const toM = arr => { const out = []; for (let i = 0; i < arr.length; i += 2) out.push([(arr[i] - cx) * K, (arr[i + 1] - cy) * K]); return out; };
    // landscape
    if (data.land) {
      for (const p of data.land.parks || []) flat(toM(p.outer), p.kind === 'Up_Local_Mosque' ? '#EFE6D2' : '#A9CF8E', 0.02);
      for (const p of data.land.greens || []) flat(toM(p.outer), '#97C47C', 0.03);
    }
    // roads as lines
    const lineSet = (arr, color, y, dashed) => { if (!arr.length) return; const pos = []; for (let i = 0; i < arr.length; i += 4) pos.push((arr[i] - cx) * K, y, (arr[i + 1] - cy) * K, (arr[i + 2] - cx) * K, y, (arr[i + 3] - cy) * K); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); const m = dashed ? new T.LineDashedMaterial({color, dashSize: 2.5, gapSize: 2}) : new T.LineBasicMaterial({color}); const l = new T.LineSegments(g, m); if (dashed) l.computeLineDistances(); S.add(l); };
    lineSet(data.kerb, '#1d242c', 0.06); lineSet(data.footpath, '#6b7685', 0.05); lineSet(data.centreLines, '#d89b12', 0.07, true);
    // villas around, coloured by their stage status
    const villaMats = {}; st.villaLabels = [];
    for (const v of data.villas) {
      const m = villaMats[v.col] || (villaMats[v.col] = mat(v.col, {roughness: 0.9}));
      for (const o of v.polys) {
        const pts = toM(o); if (pts.length < 3) continue;
        const sh = new T.Shape(pts.map(([x, z]) => new T.Vector2(x, -z)));
        const g = new T.ExtrudeGeometry(sh, {depth: 7.2, bevelEnabled: false}); const mesh = new T.Mesh(g, m); mesh.rotation.x = -Math.PI / 2; mesh.castShadow = mesh.receiveShadow = true; mesh.userData.info = {title: 'Villa ' + v.n, text: data.stageTitle + ': ' + (v.state === 'COMPLETED' ? 'completed' : v.state === 'PENDING' ? 'pending inspection' : 'no request')}; S.add(mesh);
        const ed = new T.LineSegments(new T.EdgesGeometry(g, 30), new T.LineBasicMaterial({color: '#4b5563'})); ed.rotation.x = -Math.PI / 2; S.add(ed);
      }
      const c0 = toM(v.polys[0]); let sx = 0, sz = 0; for (const [x, z] of c0) { sx += x; sz += z; }
      st.villaLabels.push({p: new T.Vector3(sx / c0.length, 9, sz / c0.length), t: String(v.n), v: true});
    }
    // compound ground (gravel) and internal asphalt
    flat(P, '#BFC4C9', 0.04, {roughness: 1});
    // fence (hoarding) with a gate on the west side
    const fenceM = mat('#FBFBF8'), bandS = mat('#2C4428'), bandB = mat('#1E5AA8');
    let gate = null; { let best = null; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; const mx = (a[0] + b[0]) / 2; if (!best || mx < best.mx) best = {i, mx, a, b}; } gate = best; }
    st.gate = gate;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const segs = i === gate.i ? [[0, 0.5 - 6 / L], [0.5 + 6 / L, 1]] : [[0, 1]];
      for (const [t0, t1] of segs) {
        const l = (t1 - t0) * L; const mx = a[0] + (b[0] - a[0]) * (t0 + t1) / 2, mz = a[1] + (b[1] - a[1]) * (t0 + t1) / 2;
        const f = box(l, 2.4, 0.12, fenceM, mx, 0, mz, -ang); S.add(f);
        S.add(box(l, 0.45, 0.14, i % 2 ? bandB : bandS, mx, 1.6, mz, -ang));
      }
    }
    // gate posts + barrier + security cabin
    const gm = [(gate.a[0] + gate.b[0]) / 2, (gate.a[1] + gate.b[1]) / 2]; const gAng = Math.atan2(gate.b[1] - gate.a[1], gate.b[0] - gate.a[0]);
    const gdx = Math.cos(gAng), gdz = Math.sin(gAng);
    for (const s of [-1, 1]) S.add(box(0.6, 3.2, 0.6, mat('#2C4428'), gm[0] + gdx * s * 6.2, 0, gm[1] + gdz * s * 6.2));
    const arm = new T.Group(); const armBar = new T.Mesh(new T.BoxGeometry(10, 0.15, 0.15), mat('#d33')); armBar.position.x = 5; arm.add(armBar);
    for (let i = 0; i < 5; i++) { const w = new T.Mesh(new T.BoxGeometry(0.9, 0.16, 0.16), mat('#fff')); w.position.x = 1 + i * 2; arm.add(w); }
    arm.position.set(gm[0] - gdx * 5.4 + 1.2, 1.1, gm[1] - gdz * 5.4); arm.rotation.y = -gAng; S.add(arm); st.arm = arm;
    const inward = [1, 0]; // gate is on the west edge, inside is +x
    const sec = cabin({w: 3, d: 2.4, floors: 1, x: gm[0] + 3.5, z: gm[1] - 9, ry: -gAng + Math.PI / 2, band: '#2C4428', name: 'Security / gate house', text: 'Gate control and visitor log.'}); S.add(sec);
    // project signboard outside the gate
    const sb = new T.Group(); const sbT = textTex(['NESAJ SADAYEM', 'Site offices · BCC & SAMAA'], {w: 1024, h: 300, s1: 96, s2: 46, band: '#2C4428'});
    const sbm = new T.Mesh(new T.PlaneGeometry(8, 2.35), new T.MeshStandardMaterial({map: sbT})); sbm.position.y = 3.6; sb.add(sbm);
    for (const s of [-1, 1]) { const p = box(0.18, 3.6, 0.18, mat('#5B6470'), s * 3.6, 0, -0.1); sb.add(p); }
    sb.position.set(gm[0] - 7, 0, gm[1] + 10); sb.rotation.y = -Math.PI / 2 + 0.25; S.add(sb);
    sbm.userData.info = {title: 'Project signboard', text: 'Nesaj Sadayem — site offices of BCC (main contractor) and SAMAA (consultant).'};

    // ----- buildings (illustrative arrangement inside the real boundary) -----
    const r22 = -0.38; // aligned with the north-east fence
    st.buildings = [];
    const place = (o) => { const b = cabin(o); S.add(b); st.buildings.push(b); return b; };
    place({w: 24, d: 10, floors: 2, x: -14, z: -18, ry: r22, band: '#1E5AA8', name: 'BCC — Main contractor offices', text: 'Project management, site engineering, QA/QC, HSE and planning teams (2 floors).', logo: data.logos.bcc});
    place({w: 18, d: 8, floors: 1, x: -30, z: 4, ry: 0.05, band: '#2C4428', name: 'SAMAA — Consultant offices', text: 'Resident engineer, inspectors and document control. Procore inspections and approvals.', logo: data.logos.samaa});
    place({w: 12, d: 6, floors: 1, x: 9, z: -2, ry: r22, band: '#41623C', name: 'Meeting room', text: 'Weekly progress meetings between BCC and SAMAA.', sign: 'MEETING'});
    place({w: 9, d: 6, floors: 1, x: 18, z: 10, ry: r22 - 0.5, band: '#8A7448', name: 'Prayer room', text: 'Prayer room for site staff.', sign: 'PRAYER'});
    place({w: 6, d: 3, floors: 1, x: -40, z: -20, ry: 0.2, band: '#64748B', name: 'Toilets', text: 'Staff toilets and wash area.', sign: 'WC'});
    place({w: 8, d: 5, floors: 1, x: -8, z: 8, ry: 0.05, band: '#B55F10', name: 'HSE & first aid', text: 'Safety induction room and first-aid point.', sign: 'HSE'});
    // utilities
    const tank = new T.Mesh(new T.CylinderGeometry(1.6, 1.6, 3, 20), mat('#e9edf0', {metalness: 0.3, roughness: 0.4})); tank.position.set(-24, 5.2, -34); tank.castShadow = true; S.add(tank);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) S.add(box(0.2, 3.7, 0.2, mat('#5B6470'), -24 + x * 1.1, 0, -34 + z * 1.1));
    tank.userData.info = {title: 'Water tank', text: 'Elevated potable-water tank.'};
    const gen = box(4.5, 2.2, 2, mat('#E3B23C'), 30, 0, 22, -0.66); gen.userData.info = {title: 'Generator', text: 'Site power generator with diesel tank.'}; S.add(gen);
    const dt = new T.Mesh(new T.CylinderGeometry(0.9, 0.9, 3.2, 16), mat('#c9ccd1')); dt.rotation.z = Math.PI / 2; dt.position.set(33.5, 1, 26); dt.rotation.y = -0.66; S.add(dt);
    // parking with shade structures along the south-east arm
    const pa = -0.66; const pdx = Math.cos(-pa), pdz = Math.sin(-pa); // direction along the arm
    const p0 = [10, 22];
    flat([[p0[0] - 3, p0[1] - 7], [p0[0] + 40 * pdx - 3, p0[1] + 40 * pdz - 7], [p0[0] + 40 * pdx + 3, p0[1] + 40 * pdz + 7], [p0[0] + 3, p0[1] + 7]], '#3d434a', 0.06, {roughness: 0.95});
    const colors = ['#ffffff', '#c0c4c8', '#1d1f22', '#8b1e22', '#2f5d8a', '#e9e9e9', '#5b6470', '#ffffff', '#9aa0a6', '#204a33'];
    st.parked = [];
    for (let i = 0; i < 12; i++) {
      for (const side of [-1, 1]) {
        const t = 2 + i * 3; const x = p0[0] + pdx * t + side * -pdz * 3.6, z = p0[1] + pdz * t + side * pdx * 3.6;
        if (!inPoly(x, z, P)) continue;
        if ((i * 7 + (side > 0 ? 3 : 0)) % 5 !== 0) { const c = car(colors[(i * 3 + (side > 0 ? 1 : 0)) % colors.length]); c.position.set(x, 0, z); c.rotation.y = Math.atan2(-pdz * side, pdx * side); S.add(c); }
        else st.parked.push([x, z, side]);
      }
      if (i % 3 === 0) { // shade canopy
        const x = p0[0] + pdx * (2 + i * 3 + 4), z = p0[1] + pdz * (2 + i * 3 + 4);
        const roof = new T.Mesh(new T.BoxGeometry(10.5, 0.12, 15), mat('#E9EEF2', {roughness: 0.6})); roof.position.set(x, 3.2, z); roof.rotation.y = Math.atan2(pdx, pdz); roof.rotation.z = 0.05; roof.castShadow = true; S.add(roof);
        for (const [a, b] of [[-4.8, -7], [4.8, -7], [-4.8, 7], [4.8, 7]]) S.add(box(0.15, 3.2, 0.15, mat('#5B6470'), x + pdx * b + pdz * a, 0, z + pdz * b - pdx * a));
      }
    }
    // flags & palms
    const flagCols = ['#2C4428', '#1E5AA8', '#41623C'];
    for (let i = 0; i < 3; i++) { const fx = gm[0] + 4, fz = gm[1] + 8 + i * 2.2; S.add(box(0.12, 9, 0.12, mat('#cfd4d9', {metalness: 0.5}), fx, 0, fz)); const fl = new T.Mesh(new T.PlaneGeometry(2.2, 1.3), mat(flagCols[i], {side: T.DoubleSide})); fl.position.set(fx, 8.2, fz + 1.15); fl.rotation.y = Math.PI / 2; S.add(fl); st.flags = (st.flags || []).concat(fl); }
    for (const [x, z] of [[-44, 12], [-36, -38], [-4, -36], [22, -12], [36, 8], [50, 34], [-18, 12], [6, 14]]) if (inPoly(x, z, P)) { const p = palm(); p.position.set(x, 0, z); p.rotation.y = x; S.add(p); }
    // lamp posts (lit at night)
    st.lamps = [];
    for (const [x, z] of [[-38, -6], [-6, -2], [18, 18], [34, 36]]) { if (!inPoly(x, z, P)) continue; S.add(box(0.15, 7, 0.15, mat('#4b5563'), x, 0, z)); const head = new T.Mesh(new T.BoxGeometry(0.9, 0.2, 0.4), mat('#e5e7eb', {emissive: new T.Color('#000')})); head.position.set(x + 0.4, 7, z); S.add(head); const L = new T.PointLight('#ffd9a0', 0, 30, 2); L.position.set(x + 0.4, 6.7, z); S.add(L); st.lamps.push({L, head}); }
    // labels
    st.labels = [
      {p: new T.Vector3(-14, 9.5, -18), t: 'BCC · Main contractor'}, {p: new T.Vector3(-30, 6.5, 4), t: 'SAMAA · Consultant'},
      {p: new T.Vector3(9, 5.5, -2), t: 'Meeting room'}, {p: new T.Vector3(18, 5.5, 10), t: 'Prayer room'}, {p: new T.Vector3(-8, 5.5, 8), t: 'HSE & first aid'},
      {p: new T.Vector3(p0[0] + pdx * 20, 5, p0[1] + pdz * 20), t: 'Staff parking'}, {p: new T.Vector3(gm[0], 5, gm[1]), t: 'Main gate'}
    ].concat(st.villaLabels);
    // moving car: from the road outside the gate to a free bay, then back out
    const free = st.parked[0] || [p0[0] + pdx * 8, p0[1] + pdz * 8, 1];
    const out = [gm[0] - 30, gm[1] - 6], at = [gm[0] - 8, gm[1]], ins = [gm[0] + 8, gm[1]], mid = [p0[0] - 2, p0[1] + 2], bay = [free[0], free[1]];
    st.path = [out, at, ins, [-22, -7], [-3, 1], mid, [p0[0] + pdx * 6, p0[1] + pdz * 6], bay];
    st.mover = car('#E8E9EA'); S.add(st.mover);
    const hl = new T.SpotLight('#fff6d8', 0, 40, 0.5, 0.5); hl.position.set(0, 1, 2); hl.target.position.set(0, 0, 12); st.mover.add(hl); st.mover.add(hl.target); st.headlight = hl;
    // people walking between the two offices
    st.walkers = [person('#1E5AA8'), person('#2C4428'), person('#f08a24')].map((p, i) => { S.add(p); return {p, k: i / 3}; });
    st.walkPath = [[-24, -1], [-16, -8], [-6, -6], [-1, 1], [-14, 2], [-24, -1]];
  }

  // ---------- camera control (orbit / pan / zoom; mouse & touch) ----------
  function controls(dom) {
    const c = st.cam; c.target = new T.Vector3(0, 2, 5); c.sph = {r: 150, th: -0.9, ph: 0.95};
    const apply = () => { const s = c.sph; s.ph = Math.max(0.15, Math.min(1.45, s.ph)); s.r = Math.max(18, Math.min(520, s.r)); st.camera.position.set(c.target.x + s.r * Math.sin(s.ph) * Math.cos(s.th), c.target.y + s.r * Math.cos(s.ph), c.target.z + s.r * Math.sin(s.ph) * Math.sin(s.th)); st.camera.lookAt(c.target); };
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
  function syncBtns() { if (!st) return; st.root.querySelector('[data-a=tour]').setAttribute('aria-pressed', st.tour); st.root.querySelector('[data-a=night]').setAttribute('aria-pressed', st.night); st.root.querySelector('[data-a=labels]').setAttribute('aria-pressed', st.showLabels); }
  function setNight(on) {
    st.night = on; const S = st.scene;
    S.background = new T.Color(on ? '#0d1626' : '#cfe3f3'); S.fog = new T.Fog(on ? '#0d1626' : '#cfe3f3', 260, 700);
    st.sun.intensity = on ? 0.06 : 0.62; st.hemi.intensity = on ? 0.16 : 0.5;
    for (const w of st.windows) w.material.emissive = new T.Color(on ? '#f6c97a' : '#000000');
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
    const dGate = Math.hypot(q.x - (st.path[1][0] + st.path[2][0]) / 2, q.z - st.path[1][1]); st.arm.rotation.z += ((dGate < 14 ? 1.35 : 0) - st.arm.rotation.z) * Math.min(1, dt * 4);
    for (const w of st.walkers) { w.k = (w.k + dt * 0.02) % 1; const p = lerpPath(st.walkPath, w.k); w.p.position.set(p.x, 0, p.z); w.p.rotation.y = p.ang; }
    if (st.flags) st.flags.forEach((f, i) => { f.rotation.y = Math.PI / 2 + Math.sin(t * 2 + i) * 0.15; });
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
    root.innerHTML = '<div class="bar"><div class="ttl">Site offices · 3D<small>BCC main contractor &amp; SAMAA consultant · villas coloured by ' + data.stageTitle.replace(/[<&>]/g, '') + '</small></div><span class="sp"></span>' +
      '<button data-a="tour" aria-pressed="true">Tour</button><button data-a="night" aria-pressed="false">Night</button><button data-a="labels" aria-pressed="true">Labels</button><button data-a="reset">Reset</button><button class="x" data-a="close" aria-label="Close">✕</button></div>' +
      '<div class="card" hidden></div><div class="note">Boundary from the site plan · buildings inside are an illustrative layout</div>';
    document.body.appendChild(root); document.body.style.overflow = 'hidden';
    const renderer = new T.WebGLRenderer({antialias: true, preserveDrawingBuffer: !!window.__O3D_TEST}); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
    root.prepend(renderer.domElement);
    const scene = new T.Scene(); const camera = new T.PerspectiveCamera(45, 1, 0.5, 2000);
    st = {root, renderer, scene, camera, cam: {}, windows: [], tour: true, night: false, showLabels: true};
    const hemi = new T.HemisphereLight('#ffffff', '#b9a98a', 0.75); scene.add(hemi); st.hemi = hemi;
    const sun = new T.DirectionalLight('#fff4e0', 1.15); sun.position.set(-90, 140, 60); sun.castShadow = true; const sm = Math.min(2048, (navigator.hardwareConcurrency || 4) >= 6 ? 2048 : 1024); sun.shadow.mapSize.set(sm, sm);
    Object.assign(sun.shadow.camera, {left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 400}); sun.shadow.bias = -0.0005; scene.add(sun); st.sun = sun;
    build(data);
    st.labelEls = st.labels.map(l => { const d = document.createElement('div'); d.className = 'lbl' + (l.v ? ' v' : ''); d.textContent = l.t; root.appendChild(d); return d; });
    setNight(false); controls(renderer.domElement);
    const fit = () => { const w = root.clientWidth, h = root.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
    fit(); st.onResize = fit; window.addEventListener('resize', fit);
    root.addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (!b) return; const a = b.dataset.a;
      if (a === 'close') close(); else if (a === 'tour') { st.tour = !st.tour; syncBtns(); } else if (a === 'night') setNight(!st.night); else if (a === 'labels') { st.showLabels = !st.showLabels; syncBtns(); }
      else if (a === 'reset') { st.cam.target.set(0, 2, 5); Object.assign(st.cam.sph, {r: 150, th: -0.9, ph: 0.95}); st.cam.apply(); } });
    st.onKey = e => { if (e.key === 'Escape') close(); }; window.addEventListener('keydown', st.onKey);
    st.raf = requestAnimationFrame(frame);
  }
  function close() {
    if (!st) return; cancelAnimationFrame(st.raf); window.removeEventListener('resize', st.onResize); window.removeEventListener('keydown', st.onKey);
    st.renderer.dispose(); st.root.remove(); document.body.style.overflow = ''; st = null;
  }
  window.Offices3D = {open, close, _state: () => st};
})();
