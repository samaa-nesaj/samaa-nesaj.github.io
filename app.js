{
'use strict';
const M = window.MKA;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const todayLocal = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const nowIso = () => new Date().toISOString();
const fmtDT = iso => { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString('en-GB', {day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'}); };
const fmtD = iso => { if (!iso) return '—'; const p = String(iso).slice(0, 10).split('-'); if (p.length !== 3) return String(iso); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString('en-GB', {day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC'}); };
const store = {get(k) { try { return localStorage.getItem('mka.' + k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem('mka.' + k, v); } catch (e) {} }};
const ALL = Array.from({length: 352}, (_, i) => i + 1);
// "completed" colour per stage; pending (orange) and no request (white) mean the same in every stage
const STAGE_DONE = {SUBMITTALS: '#9EC5E8', SNAGGING: '#A4D6AC', DESNAGGING: '#C7B3E5', HANDOVER: '#6FBFAE'};
const STAGE_INK = {SUBMITTALS: '#2F6EA8', SNAGGING: '#2F7D3F', DESNAGGING: '#6B4FA0', HANDOVER: '#1F7A6A'};
const COL = {COMPLETED: '#A4D6AC', PENDING: '#F4A259', NOT_SUBMITTED: '#FFFFFF'};
const colOf = (state, st) => state === 'COMPLETED' ? STAGE_DONE[st || stage] : COL[state];
function applyStageColours() { const r = document.documentElement.style; r.setProperty('--done', STAGE_DONE[stage]); r.setProperty('--doneInk', STAGE_INK[stage]); }
const TYPE_NAME = {A: 'Type A (Original)', AM: 'Type AM (Mirror)', B: 'Type B (Original)', BM: 'Type BM (Mirror)', C: 'Type C (Original)', CM: 'Type CM (Mirror)'};

// ---------------- state ----------------
let RAW = null;
let layout = null, villaGeo = new Map(), bg = null;
const docs = new Map(); let meta = {}; let history = [];
let stage = M.STAGES.includes(store.get('stage')) ? store.get('stage') : 'SUBMITTALS';
let db = null, userCap = null, downloads = null, myId = null, canWrite = false;
let filter = null, selected = null, selectMode = false, blockFocus = null, showNums = true;
const selection = new Set();
const cache = new Map();
let curSec = ['import','requests','queue','blocks','reports','history'].includes(store.get('sec')) ? store.get('sec') : 'import';

function stateOf(n, st) {
  st = st || stage;
  const k = st + ':' + n; let r = cache.get(k); if (r) return r;
  const d = docs.get(n);
  if (st === 'SUBMITTALS') {
    const p = preOf(n); const state = p.closed === p.total ? 'COMPLETED' : (p.closed || p.open || p.rejected) ? 'PENDING' : 'NOT_SUBMITTED';
    r = {state, reasons: [p.status === 'CLOSED_BY_SNAG' ? 'All 28 requests closed by the Snag approval' : p.closed + ' of 28 requests approved' + (p.open ? ' · ' + p.open + ' open on Procore' : '')], rejected: p.rejected > 0, open: p.total - p.closed, closed: p.closed, manual: false, insufficient: false, needsReview: false};
    cache.set(k, r); return r;
  }
  const man = d && d.st && d.st[st];
  r = M.derive((d && d.rq && d.rq[st]) || [], meta.rules || {}, man && man.state ? man : null);
  cache.set(k, r); return r;
}
const scopeVillas = () => blockFocus ? M.villasOfBlock(blockFocus) : ALL;

function toast(msg, ms) { const t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms || 3200); }
function setSync(kind, text) { $('syncDot').className = 'dot' + (kind === 'on' ? ' on' : kind === 'err' ? ' err' : ''); $('syncText').textContent = text; }

// ---------------- geometry ----------------
let blocksGeo = new Map();
let landGeo = null;
/** Landscape (parks, planted strips, mosque plot) and the site-offices compound, as map paths. */
function buildLand(lj) {
  if (!lj) return;
  const path = arr => { const p = new Path2D(); p.moveTo(arr[0], arr[1]); for (let i = 2; i < arr.length; i += 2) p.lineTo(arr[i], arr[i + 1]); p.closePath(); return p; };
  const cen = arr => { let x = 0, y = 0, n = arr.length / 2; for (let i = 0; i < arr.length; i += 2) { x += arr[i]; y += arr[i + 1]; } return [x / n, y / n]; };
  landGeo = {
    parks: (lj.parks || []).map(p => ({kind: p.kind, path: path(p.outer), c: cen(p.outer)})),
    greens: (lj.greens || []).map(p => path(p.outer)),
    offices: lj.offices ? {path: path(lj.offices.outer), c: cen(lj.offices.outer), outer: lj.offices.outer, label: lj.offices.label, units: (lj.offices.units || []).map(u => ({co: u.co, path: path(u.poly)})), fences: (lj.offices.fences || []).map(path), roads: (lj.offices.roads || []).map(path), labels: lj.offices.labels || [], tap: lj.offices.tap} : null
  };
}
function buildGeometry(vj) {
  layout = vj;
  for (const v of vj.villas) {
    const p = new Path2D(); let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    const rings = [];
    for (const poly of v.polygons) {
      for (const ring of [poly.outer].concat(poly.holes)) {
        rings.push({r: ring});
        for (let i = 0; i < ring.length; i += 2) {
          const x = ring[i], y = ring[i + 1];
          if (i === 0) p.moveTo(x, y); else p.lineTo(x, y);
          if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
        }
        p.closePath();
      }
    }
    villaGeo.set(v.n, {v, path: p, rings, bb: [Math.min(minX, v.labelX - 12), Math.min(minY, v.labelY - 12), Math.max(maxX, v.labelX + 12), Math.max(maxY, v.labelY + 12)]});
  }
}
function buildBlocks(bj) {
  for (const b of bj.blocks) {
    const p = new Path2D(); const o = b.outer; let a = 1e9, c = 1e9, d = -1e9, e = -1e9;
    for (let i = 0; i < o.length; i += 2) { if (i === 0) p.moveTo(o[i], o[i + 1]); else p.lineTo(o[i], o[i + 1]); a = Math.min(a, o[i]); c = Math.min(c, o[i + 1]); d = Math.max(d, o[i]); e = Math.max(e, o[i + 1]); }
    p.closePath();
    blocksGeo.set(b.block, {path: p, bb: [a, c, d, e], drawn: /drawn/.test(b.source), source: b.source});
  }
}
function buildBackground(bj) {
  const cols = 24, rows = 12, cw = bj.w / cols, ch = bj.h / rows, S = bj.scale;
  bg = {w: bj.w, h: bj.h, cols, rows, cw, ch, groups: {}};
  for (const [name, g] of Object.entries(bj.groups)) {
    const bin = atob(g.data); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const u16 = new Uint16Array(u8.buffer); const n = g.count;
    const counts = new Int32Array(cols * rows), cell = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const cx = Math.min(cols - 1, Math.max(0, Math.floor((u16[o] + u16[o + 2]) / 2 / S / cw)));
      const cy = Math.min(rows - 1, Math.max(0, Math.floor((u16[o + 1] + u16[o + 3]) / 2 / S / ch)));
      cell[i] = cy * cols + cx; counts[cell[i]]++;
    }
    const out = Array.from(counts, c => new Float32Array(c * 4)); const fill = new Int32Array(cols * rows);
    for (let i = 0; i < n; i++) { const o = i * 4, k = cell[i], f = fill[k]; for (let j = 0; j < 4; j++) out[k][f + j] = u16[o + j] / S; fill[k] = f + 4; }
    bg.groups[name] = out;
  }
}
function inRing(r, x, y) { let inside = false; const n = r.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { const xi = r[2 * i], yi = r[2 * i + 1], xj = r[2 * j], yj = r[2 * j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; }
function hit(wx, wy, tol) {
  for (const g of villaGeo.values()) {
    const b = g.bb; if (wx < b[0] || wx > b[2] || wy < b[1] || wy > b[3]) continue;
    let ins = false; for (const r of g.rings) if (inRing(r.r, wx, wy)) ins = !ins;
    if (ins) return g.v.n;
    const dx = wx - g.v.labelX, dy = wy - g.v.labelY; if (dx * dx + dy * dy <= g.v.labelRadius ** 2) return g.v.n;
  }
  let best = null, bd = tol * tol;
  for (const g of villaGeo.values()) { const cx = (g.bb[0] + g.bb[2]) / 2, cy = (g.bb[1] + g.bb[3]) / 2; const d = Math.min((cx - wx) ** 2 + (cy - wy) ** 2, (g.v.labelX - wx) ** 2 + (g.v.labelY - wy) ** 2); if (d < bd) { bd = d; best = g.v.n; } }
  return best;
}
function boundsOf(list) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const n of list) { const g = villaGeo.get(n); if (!g) continue; a = Math.min(a, g.bb[0]); b = Math.min(b, g.bb[1]); c = Math.max(c, g.bb[2]); d = Math.max(d, g.bb[3]); } return a < c ? [a, b, c, d] : null; }
const blockBounds = b => (blocksGeo.get(b) || {}).bb || boundsOf(M.villasOfBlock(b));

// ---------------- drawing ----------------
const cv = $('cv'), ctx = cv.getContext('2d');
const view = {s: 1, x: 0, y: 0}; let W = 0, H = 0, dpr = 1, fitted = false, rafPending = false;
let minS = 0.05;
function frameRect() { return [0, 0, layout.meta.width, layout.meta.height]; }
function fitScaleFor(b) { const pad = 8; return Math.min((W - 2 * pad) / (b[2] - b[0]), (H - 2 * pad) / (b[3] - b[1])); }
function fit(b) {
  if (!layout || !W) return;
  const fr = frameRect(); minS = fitScaleFor(fr);
  b = b || fr;
  const s = Math.max(minS, fitScaleFor(b));
  view.s = clampS(s); view.x = (W - (b[2] - b[0]) * view.s) / 2 - b[0] * view.s; view.y = (H - (b[3] - b[1]) * view.s) / 2 - b[1] * view.s;
  fitted = true; draw();
}
/** Keeps the framed drawing on screen: no zooming out past "fit", no dragging the frame away. */
function clampView() {
  if (!layout) return;
  const fr = frameRect(); minS = fitScaleFor(fr);
  if (view.s < minS) view.s = minS;
  const fw = (fr[2] - fr[0]) * view.s, fh = (fr[3] - fr[1]) * view.s;
  const lo = (avail, size, start) => size <= avail ? [(avail - size) / 2 - start * view.s, (avail - size) / 2 - start * view.s] : [avail - size - start * view.s - 8, -start * view.s + 8];
  const [ax, bx] = lo(W, fw, fr[0]); const [ay, by] = lo(H, fh, fr[1]);
  view.x = Math.min(Math.max(view.x, Math.min(ax, bx)), Math.max(ax, bx));
  view.y = Math.min(Math.max(view.y, Math.min(ay, by)), Math.max(ay, by));
}
function resize() { const r = cv.getBoundingClientRect(); if (!r.width) return; dpr = Math.min(window.devicePixelRatio || 1, 2.5); W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); if (!fitted) fit(); else draw(); }
function draw() { if (rafPending) return; rafPending = true; requestAnimationFrame(() => { rafPending = false; if (layout) { clampView(); drawScene(ctx, view, W, H, dpr, {interactive: true}); } }); }
const isReturned = r => r.state === 'NOT_SUBMITTED' && !!r.rejected;
function matchesFilter(n) { if (!filter) return true; if (filter.set) return filter.set.has(n); const r = stateOf(n);
  if (filter.kind === 'RETURNED') return isReturned(r); if (filter.kind === 'NOT_SUBMITTED') return r.state === 'NOT_SUBMITTED' && !r.rejected; return r.state === filter.kind; }
/** Who sent the villa's latest request back (Rejected / Revise & Resubmit). */
function returnedBy(n) {
  const d = docs.get(n); const rq = M.latest((d && d.rq && d.rq[stage]) || []);
  for (const r of rq) { if (r.r !== 'REJECTED' && r.r !== 'REVISE_AND_RESUBMIT') continue; const ki = r.wf ? M.keyApprover(r.wf) : -1; const x = r.wf ? r.wf.slice(Math.max(ki, 0)).find(w => w[1] === 'REJECTED' || w[1] === 'REVISE_AND_RESUBMIT') || r.wf.find(w => w[1] === 'REJECTED' || w[1] === 'REVISE_AND_RESUBMIT') : null; return x ? x[0] : 'Procore'; }
  return '';
}
function drawScene(c, vw, w, h, ratio, o) {
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, w * ratio, h * ratio);
  c.setTransform(vw.s * ratio, 0, 0, vw.s * ratio, vw.x * ratio, vw.y * ratio);
  const x0 = -vw.x / vw.s - 40, y0 = -vw.y / vw.s - 40, x1 = (w - vw.x) / vw.s + 40, y1 = (h - vw.y) / vw.s + 40;
  const px = 1 / vw.s;
  const lines = (name, color, lw) => {
    const cells = bg && bg.groups[name]; if (!cells) return;
    const c0 = Math.max(0, Math.floor(x0 / bg.cw)), c1 = Math.min(bg.cols - 1, Math.floor(x1 / bg.cw));
    const r0 = Math.max(0, Math.floor(y0 / bg.ch)), r1 = Math.min(bg.rows - 1, Math.floor(y1 / bg.ch));
    c.beginPath();
    for (let r = r0; r <= r1; r++) for (let cc = c0; cc <= c1; cc++) { const a = cells[r * bg.cols + cc]; for (let i = 0; i < a.length; i += 4) { c.moveTo(a[i], a[i + 1]); c.lineTo(a[i + 2], a[i + 3]); } }
    c.strokeStyle = color; c.lineWidth = lw; c.stroke();
  };
  if (landGeo) {
    for (const p of landGeo.parks) { c.fillStyle = p.kind === 'Up_Local_Mosque' ? '#F3ECDD' : p.kind === 'Up_Neighborhood_Park' ? '#CFE5C0' : '#DDEDD2'; c.fill(p.path); c.strokeStyle = p.kind === 'Up_Local_Mosque' ? '#CDBB94' : '#9CC488'; c.lineWidth = 0.9 * px; c.stroke(p.path); }
    c.fillStyle = '#C6E0B4'; for (const g of landGeo.greens) c.fill(g);
    if (landGeo.offices) { const o = landGeo.offices; c.fillStyle = '#E4DED2'; for (const r of o.roads) c.fill(r);
      for (const f of (o.fences.length ? o.fences : [o.path])) { c.fillStyle = '#ECE8DF'; c.fill(f); c.setLineDash([3 * px, 2 * px]); c.strokeStyle = '#5B6470'; c.lineWidth = 1.2 * px; c.stroke(f); c.setLineDash([]); }
      const UC = {SAMAA: '#CFE0C9', BCC: '#CBDCF0', NESAJ: '#C7E6EE'};
      for (const u of o.units) { c.fillStyle = UC[u.co] || '#E5E7EB'; c.fill(u.path); c.strokeStyle = '#374151'; c.lineWidth = 0.9 * px; c.stroke(u.path); } }
  }
  if (vw.s > 0.35) lines('landscape', '#9DC48A', 0.6 * px);
  if (vw.s > 0.45) lines('minor', '#C3CAD2', 0.5 * px);
  if (vw.s > 1.8) lines('cars', '#B9C1CA', 0.45 * px);
  if (vw.s > 0.4) lines('marking', '#7F8997', 0.75 * px);
  lines('plots', '#98A2AE', Math.max(0.7 * px, 0.18));
  lines('footpath', '#566273', Math.max(1.0 * px, 0.25));
  lines('kerb', '#141B24', Math.max(1.9 * px, 0.55));
  c.setLineDash(vw.s > 0.5 ? [7 * px, 5 * px] : []); lines('centre', '#D89B12', Math.max(1.1 * px, 0.25)); c.setLineDash([]);
  const dim = !!filter && o.interactive;
  c.lineJoin = 'round';
  for (const g of villaGeo.values()) {
    const b = g.bb; if (b[2] < x0 || b[0] > x1 || b[3] < y0 || b[1] > y1) continue;
    const st = stateOf(g.v.n).state; const on = matchesFilter(g.v.n);
    c.globalAlpha = dim && !on ? 0.25 : 1;
    c.fillStyle = colOf(st); c.fill(g.path, 'evenodd');
    if (o.interactive && selection.has(g.v.n)) { c.fillStyle = 'rgba(11,25,46,.35)'; c.fill(g.path, 'evenodd'); }
    if (g.v.geometryStatus !== 'VERIFIED') c.setLineDash([4 * px, 3 * px]);
    c.strokeStyle = '#111827'; c.lineWidth = Math.max((dim && on ? 1.8 : (vw.s < 0.3 ? 0.55 : vw.s < 0.8 ? 0.8 : 1.1)) * px, 0.3); c.stroke(g.path);
    c.setLineDash([]); c.globalAlpha = 1;
  }
  if (vw.s > 1.1) { c.globalAlpha = Math.min(1, (vw.s - 1.1) / 1.2); lines('interior', '#5B6472', Math.max(0.45 * px, 0.1)); c.globalAlpha = 1; }

  for (const [b, bg2] of blocksGeo) {
    const focus = o.interactive && blockFocus === b;
    if (!bg2.drawn) c.setLineDash([6 * px, 4 * px]);
    c.strokeStyle = focus ? '#0B6E9F' : '#1F2A33'; c.lineWidth = (focus ? 3.2 : vw.s < 0.3 ? 0.9 : 1.4) * px; c.stroke(bg2.path); c.setLineDash([]);
  }
  if (o.interactive && selected && villaGeo.get(selected)) { const g = villaGeo.get(selected); c.strokeStyle = '#0B6E9F'; c.lineWidth = 5 * px; c.stroke(g.path); c.strokeStyle = '#0B1F2E'; c.lineWidth = 2 * px; c.stroke(g.path); }
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  const fs = Math.min(18, 7.4 * vw.s * (o.labelScale || 1));
  c.textAlign = 'center'; c.textBaseline = 'middle';
  if (fs >= 6.5) {
    c.font = '700 ' + fs.toFixed(1) + 'px Inter, system-ui, sans-serif';
    for (const g of villaGeo.values()) {
      const sx = g.v.labelX * vw.s + vw.x, sy = g.v.labelY * vw.s + vw.y; if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;
      c.globalAlpha = dim && !matchesFilter(g.v.n) ? 0.35 : 1;
      c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,.9)'; c.strokeText(String(g.v.n), sx, sy);
      c.fillStyle = '#000'; c.fillText(String(g.v.n), sx, sy);
    }
    c.globalAlpha = 1;
  }
  if (landGeo && o.interactive) {
    const tag = (x, y, t, col) => { const sx = x * vw.s + vw.x, sy = y * vw.s + vw.y; if (sx < -80 || sx > w + 80 || sy < -20 || sy > h + 20) return; c.font = '700 ' + Math.max(10, Math.min(14, 9 * vw.s)).toFixed(1) + 'px Inter, system-ui, sans-serif'; c.lineWidth = 3.5; c.strokeStyle = 'rgba(255,255,255,.95)'; c.strokeText(t, sx, sy); c.fillStyle = col; c.fillText(t, sx, sy); };
    if (landGeo.offices && vw.s > 0.32) { const o = landGeo.offices;
      if (vw.s > 0.9) { for (const l of o.labels) tag(l.p[0], l.p[1], l.t, l.t === 'BCC' ? '#1E5AA8' : l.t === 'NESAJ' ? '#1B7A93' : '#2C4428'); const tp = o.tap || [o.c[0], o.c[1] + 34 / vw.s]; tag(tp[0], tp[1], 'Site offices · tap for 3D', '#0B6E9F'); }
      else tag(o.c[0], o.c[1], 'Site offices · tap for 3D', '#0B5F88'); }
    for (const p of landGeo.parks) if (p.kind === 'Up_Local_Mosque' && vw.s > 0.45) tag(p.c[0], p.c[1], 'Mosque', '#8A7448');
  }
  if (o.interactive && fs < 11 && w >= 500) {
    c.font = '700 11px Inter, system-ui, sans-serif';
    for (const [b, g] of blocksGeo) {
      const bb = g.bb; const sx = (bb[0] + bb[2]) / 2 * vw.s + vw.x, sy = bb[1] * vw.s + vw.y - 9; const t = 'B' + M.pad2(b);
      if (sx < 0 || sx > w || sy < 0 || sy > h) continue;
      const tw = c.measureText(t).width + 8; c.fillStyle = blockFocus === b ? '#0B6E9F' : 'rgba(36,48,41,.85)'; c.fillRect(sx - tw / 2, sy - 8, tw, 16);
      c.fillStyle = '#fff'; c.fillText(t, sx, sy + 0.5);
    }
  }
}

// ---------------- gestures ----------------
const ptrs = new Map(); let gest = null, tapTimer = null, lastTap = null;
const clampS = s => Math.max(minS, Math.min(60, s));
function zoomAt(sx, sy, f) { const ns = clampS(view.s * f); const wx = (sx - view.x) / view.s, wy = (sy - view.y) / view.s; view.s = ns; view.x = sx - wx * ns; view.y = sy - wy * ns; draw(); }
const pos = e => { const r = cv.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; };
cv.addEventListener('pointerdown', e => {
  cv.setPointerCapture(e.pointerId); const p = pos(e); ptrs.set(e.pointerId, p);
  if (ptrs.size === 1) gest = {type: 'pan', sx: p.x, sy: p.y, vx: view.x, vy: view.y, t: Date.now(), moved: false};
  else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gest = {type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: view.s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, vx: view.x, vy: view.y, moved: true}; }
});
cv.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId) || !gest) return; const p = pos(e); ptrs.set(e.pointerId, p);
  if (gest.type === 'pan' && ptrs.size === 1) { const dx = p.x - gest.sx, dy = p.y - gest.sy; if (Math.abs(dx) + Math.abs(dy) > 6) gest.moved = true; if (gest.moved) { view.x = gest.vx + dx; view.y = gest.vy + dy; draw(); } }
  else if (gest.type === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()]; const ns = clampS(gest.s * Math.hypot(a.x - b.x, a.y - b.y) / gest.d);
    const wx = (gest.mx - gest.vx) / gest.s, wy = (gest.my - gest.vy) / gest.s; const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    view.s = ns; view.x = mx - wx * ns; view.y = my - wy * ns; draw();
  }
});
const endPtr = e => {
  if (!ptrs.has(e.pointerId)) return; const p = pos(e); ptrs.delete(e.pointerId);
  if (gest && gest.type === 'pan' && !gest.moved && Date.now() - gest.t < 600 && e.type === 'pointerup') onTap(p.x, p.y);
  if (ptrs.size === 1) { const q = [...ptrs.values()][0]; gest = {type: 'pan', sx: q.x, sy: q.y, vx: view.x, vy: view.y, t: 0, moved: true}; }
  else if (!ptrs.size) gest = null;
};
let tipRaf = 0;
cv.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || e.buttons) { $('tip').classList.add('hidden'); return; }
  if (tipRaf) return; tipRaf = requestAnimationFrame(() => { tipRaf = 0;
    const p = pos(e); const n = hit((p.x - view.x) / view.s, (p.y - view.y) / view.s, 0);
    const t = $('tip'); if (!n) { t.classList.add('hidden'); cv.style.cursor = 'grab'; return; }
    const r = stateOf(n); cv.style.cursor = 'pointer';
    t.innerHTML = '<b>Villa ' + n + '</b> · B' + M.pad2(M.blockOf(n)) + '<br><span style="color:' + (r.state === 'COMPLETED' ? STAGE_INK[stage] : r.state === 'PENDING' ? '#B55F10' : '#64748B') + '">' + esc(M.STATE_TITLE[r.state]) + '</span>';
    t.style.left = Math.min(p.x + 14, W - 170) + 'px'; t.style.top = Math.max(p.y - 46, 4) + 'px'; t.classList.remove('hidden');
  });
});
cv.addEventListener('pointerleave', () => $('tip').classList.add('hidden'));
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('wheel', e => { e.preventDefault(); const p = pos(e); zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0016)); }, {passive: false});
function onTap(x, y) {
  const now = Date.now();
  if (lastTap && now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) { clearTimeout(tapTimer); lastTap = null; zoomAt(x, y, 2); return; }
  lastTap = {t: now, x, y};
  clearTimeout(tapTimer);
  tapTimer = setTimeout(() => {
    const wx = (x - view.x) / view.s, wy = (y - view.y) / view.s;
    const n = hit(wx, wy, 14 / view.s);
    if (!n) { if (!selectMode && landGeo && landGeo.offices && $('cv').getContext('2d').isPointInPath(landGeo.offices.path, wx, wy)) open3D(); return; }
    if (selectMode) { if (selection.has(n)) selection.delete(n); else selection.add(n); draw(); renderSelBar(); return; }
    openSheet(n);
  }, 260);
}

// ---------------- 3D site offices ----------------
const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load ' + src)); document.head.appendChild(s); });
async function open3D() {
  if (!landGeo || !landGeo.offices) return toast('The drawing is still loading');
  toast('Opening the 3D view…');
  try {
    if (!window.THREE) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js');
    if (!window.Offices3D) await loadScript('offices3d.js?v=' + (window.__V3D || '1'));
    const near = []; const [cx, cy] = landGeo.offices.c;
    for (const g of villaGeo.values()) { const v = g.v; if (Math.hypot(v.labelX - cx, v.labelY - cy) < 1000) near.push({n: v.n, polys: v.polygons.map(p => p.outer), state: stateOf(v.n).state, col: colOf(stateOf(v.n).state)}); }
    const segs = name => { const out = []; const cells = bg && bg.groups[name]; if (!cells) return out; for (const a of cells) for (let i = 0; i < a.length; i += 4) { const mx = (a[i] + a[i + 2]) / 2, my = (a[i + 1] + a[i + 3]) / 2; if (Math.hypot(mx - cx, my - cy) < 1100) out.push(a[i], a[i + 1], a[i + 2], a[i + 3]); } return out; };
    Offices3D.open({compound: landGeo.offices.outer, centre: [cx, cy], villas: near, kerb: segs('kerb'), centreLines: segs('centre'), footpath: segs('footpath'), land: RAW.land,
      stageTitle: M.STAGE_TITLE[stage], logos: {samaa: document.querySelector('.bar1 .logo') && document.querySelector('.bar1 .logo').src, bcc: document.querySelector('.mc img') && document.querySelector('.mc img').src, nesaj: 'nesaj.png'}});
  } catch (e) { toast('3D view could not open: ' + (e.message || e), 6000); }
}

// ---------------- header, tabs, counts ----------------
function renderTabs() {
  const short = {SUBMITTALS: 'Submittals', SNAGGING: 'Snagging', DESNAGGING: 'De-snag', HANDOVER: 'Handover'};
  $('stageTabs').innerHTML = M.STAGES.map(s => {
    const k = M.stats(n => stateOf(n, s), scopeVillas());
    return '<button role="tab" data-st="' + s + '" aria-selected="' + (s === stage) + '">' +
      '<span class="sh"><i class="sd" style="background:' + STAGE_DONE[s] + '"></i><span class="l">' + esc(M.STAGE_TITLE[s]) + '</span><span class="s">' + short[s] + '</span></span>' +
      '<span class="sp">' + k.pct.toFixed(k.pct > 0 && k.pct < 10 ? 1 : 0) + '<small>%</small></span>' +
      '<span class="sb"><i style="width:' + (k.completed / k.total * 100) + '%;background:' + STAGE_DONE[s] + '"></i><i style="width:' + (k.pending / k.total * 100) + '%;background:#F4A259"></i></span>' +
      '<span class="sn">' + k.completed + ' done · ' + k.pending + ' pending</span></button>';
  }).join('');
}
$('stageTabs').addEventListener('click', e => { const b = e.target.closest('[data-st]'); if (!b) return; stage = b.dataset.st; store.set('stage', stage); if (filter && !filter.set) filter = null; renderAll(); });
function renderStats() {
  const s = M.stats(n => stateOf(n), scopeVillas());
  const scope = blockFocus ? 'Block ' + M.pad2(blockFocus) : 'all blocks';
  const tile = (cls, kind, val, label) => '<button class="ct ' + cls + '" data-k="' + kind + '" aria-pressed="' + (!!filter && filter.kind === kind) + '"><b>' + val + '</b><span>' + label + '</span></button>';
  const prev = [...document.querySelectorAll('#counts .ct b')].map(b => +b.textContent || 0);
  const ret = scopeVillas().filter(n => isReturned(stateOf(n))); const mine = ret.filter(n => /^ahmed\s+ali$/i.test(returnedBy(n))).length;
  const noReq = s.notSubmitted - ret.length;
  $('counts').innerHTML = tile('c', 'COMPLETED', s.completed, 'Completed') + tile('p', 'PENDING', s.pending, 'Pending inspection') +
    tile('r', 'RETURNED', ret.length, 'Rejected / Revise & resubmit' + (mine ? ' · ' + mine + ' by you' : '')) + tile('n', 'NOT_SUBMITTED', noReq, 'No request');
  if (prev.length === 4 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const bs = [...document.querySelectorAll('#counts .ct b')], to = [s.completed, s.pending, ret.length, noReq], t0 = performance.now();
    const step = t => { const k = Math.min(1, (t - t0) / 450), e = 1 - (1 - k) ** 3; bs.forEach((b, i) => { b.textContent = Math.round(prev[i] + (to[i] - prev[i]) * e); }); if (k < 1) requestAnimationFrame(step); };
    if (to.some((v, i) => v !== prev[i])) requestAnimationFrame(step);
  }
  $('prog').innerHTML = '<strong>' + s.pct.toFixed(1) + '%</strong><div class="track" aria-hidden="true"><i style="width:' + (s.completed / s.total * 100) + '%;background:var(--done)"></i><i style="width:' + (s.pending / s.total * 100) + '%;background:var(--pend)"></i></div><span>' + s.completed + ' of ' + s.total + ' villas · ' + esc(M.STAGE_TITLE[stage]) + ' · ' + esc(scope) + ' · remaining ' + s.remaining + '</span>';
  $('prog').title = 'Open the block breakdown';
  renderFilterBar(); renderInsights();
}
$('counts').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; const k = b.dataset.k; filter = filter && filter.kind === k ? null : {kind: k}; renderStats(); draw(); });
$('prog').addEventListener('click', () => { switchSec('blocks'); $('secnav').scrollIntoView({behavior: 'smooth'}); });
/** Short, clickable findings for the open stage: where the work is, what is stuck, what waits longest. */
function renderInsights() {
  const el = $('insights'); if (!el) return;
  const vs = scopeVillas(); const today = todayLocal(); const items = [];
  const pend = vs.filter(n => stateOf(n).state === 'PENDING');
  if (pend.length) {
    const byB = {}; pend.forEach(n => { const b = M.blockOf(n); byB[b] = (byB[b] || 0) + 1; });
    const [b, c] = Object.entries(byB).sort((x, y) => y[1] - x[1])[0];
    if (!blockFocus) items.push({t: 'Most waiting: Block ' + M.pad2(+b) + ' · ' + c + ' villas', set: pend.filter(n => M.blockOf(n) === +b), label: 'pending in Block ' + M.pad2(+b), block: +b});
    let oldest = null;
    for (const n of pend) { const d = docs.get(n); for (const r of M.latest((d && d.rq && d.rq[stage]) || [])) { const ag = M.aging(r, today); const days = ag && (ag.overdue || ag.since); if (days != null && (!oldest || days > oldest.days)) oldest = {n, days, no: r.no}; } }
    if (oldest) items.push({t: 'Longest wait: Villa ' + oldest.n + ' · ' + oldest.days + ' days', villa: oldest.n});
  }
  const rej = vs.filter(n => stateOf(n).rejected);
  if (rej.length) items.push({t: rej.length + ' rejected, awaiting resubmission', set: rej, label: 'rejected, awaiting resubmission'});
  const none = vs.filter(n => stateOf(n).state === 'NOT_SUBMITTED' && !stateOf(n).rejected);
  if (none.length && none.length < vs.length) items.push({t: none.length + ' with no request yet', set: none, label: 'with no request yet'});
  el.innerHTML = items.map((it, i) => '<button class="chip" data-i="' + i + '">' + esc(it.t) + '</button>').join('');
  el.classList.toggle('hidden', !items.length);
  el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
    const it = items[+b.dataset.i];
    if (it.villa) { locate(it.villa); openSheet(it.villa); return; }
    filter = {set: new Set(it.set), label: it.label}; if (it.block) fit(blockBounds(it.block)); renderStats(); draw();
  });
}
function renderFilterBar() {
  const fb = $('fbar');
  if (!filter) { fb.classList.add('hidden'); return; }
  const vs = scopeVillas().filter(matchesFilter);
  let extra = '';
  if (filter.kind === 'NOT_SUBMITTED') {
    const ins = vs.filter(n => stateOf(n).insufficient).length, man = vs.filter(n => stateOf(n).manual).length;
    extra = '<div class="muted" style="margin-top:4px">' + ins + ' no data imported · ' + man + ' set by hand</div>';
  }
  if (filter.kind === 'RETURNED') {
    const by = {}; for (const n of vs) { const w = returnedBy(n) || 'Procore'; (by[w] = by[w] || []).push(n); }
    extra = '<div class="muted" style="margin-top:4px">' + Object.entries(by).map(([w, l]) => 'Returned by ' + esc(w) + ': ' + esc(M.ranges(l))).join(' · ') + '</div>';
  }
  const title = filter.set ? filter.label : filter.kind === 'RETURNED' ? 'Rejected / Revise & resubmit' : M.STATE_TITLE[filter.kind];
  fb.innerHTML = '<b>' + vs.length + '</b> ' + esc(title) + ': <span>' + esc(M.ranges(vs)) + '</span> <button class="btn" id="fCopy">Copy</button> <button class="btn" id="fClear">Clear</button>' + extra;
  fb.classList.remove('hidden');
  $('fClear').onclick = () => { filter = null; renderStats(); draw(); };
  $('fCopy').onclick = () => copy(M.ranges(vs));
}
async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch (e) { showModal('<h2>Copy</h2><textarea readonly style="min-height:200px">' + esc(text) + '</textarea><div class="row"><button class="btn pri" data-close>Close</button></div>'); } }

// ---------------- command box: villa search or typed update ----------------
$('cmd').addEventListener('keydown', e => { if (e.key === 'Enter') runCmd(); });
$('cmdGo').onclick = runCmd;
function runCmd() {
  const t = $('cmd').value.trim(); const out = $('cmdOut'); if (!t) { out.innerHTML = ''; return; }
  const n = M.normalizeSearch(t);
  if (n) { out.innerHTML = ''; locate(n); openSheet(n); return; }
  if (!canWrite) { out.innerHTML = '<div class="warn">This page is view only for you. Type a villa number to find it.</div>'; return; }
  const r = M.parseCommands(t, stage);
  let html = r.errors.map(e => '<div class="err">' + esc(e) + '</div>').join('');
  if (r.commands.length) {
    const total = r.commands.reduce((a, c) => a + c.villas.length, 0);
    html += '<div class="scroll"><table><tbody>' + r.commands.map(c => {
      const ch = c.villas.filter(v => stateOf(v, c.stage).state !== c.state).length;
      return '<tr><td>' + esc(M.STAGE_TITLE[c.stage]) + '</td><td><span class="tag t-' + c.state + '">' + esc(M.STATE_TITLE[c.state]) + '</span></td><td>' + esc(M.ranges(c.villas)) + ' <span class="muted">(' + c.villas.length + ' villas, ' + ch + ' change)</span>' + (c.notes.length ? '<div class="muted">' + esc(c.notes.join('; ')) + '</div>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
    html += '<div class="row"><input class="in" id="cmdNote" style="flex:1" placeholder="Note (optional)"><button class="btn pri" id="cmdApply"' + (r.errors.length ? ' disabled' : '') + '>Confirm ' + total + '</button><button class="btn" id="cmdCancel">Cancel</button></div>';
  }
  out.innerHTML = html;
  const a = $('cmdApply'); if (a) a.onclick = async () => { await applyManual(r.commands, $('cmdNote').value.trim(), 'Typed: ' + t.slice(0, 60)); $('cmd').value = ''; out.innerHTML = ''; };
  const c = $('cmdCancel'); if (c) c.onclick = () => { out.innerHTML = ''; };
}

// ---------------- Pre-Snag checklist ----------------
const PS_LABEL = {READY: 'All 28 requests approved', PARTIAL: 'Some requests still open', NONE: 'No request approved yet', CLOSED_BY_SNAG: 'Closed — Snag approved'};
const PS_ITEM = {CLOSED: ['✓', 'Closed', '#1f6b31', '#dff1e2'], BY_SNAG: ['✓', 'Closed by Snag approval', '#1f6b31', '#dff1e2'], OPEN: ['…', 'Open', '#9a4f0b', '#fde6cf'], REJECTED: ['✕', 'Rejected / resubmit', '#8a2a20', '#f8dcd8'], TODO: ['○', 'Not approved yet', '#64748B', '#eef1f5']};
function preOf(n) { const d = docs.get(n); return M.preSnag((d && d.rq && d.rq.SUBMITTALS) || [], stateOf(n, 'SNAGGING').state, meta.rules || {}, (d && d.ck) || {}); }
let ckDraft = null; // {n, set:Set} while ticking in the villa card
function preSnagHtml(n) {
  const p = preOf(n); const bySnag = p.status === 'CLOSED_BY_SNAG'; const edit = canWrite && !bySnag;
  const d = docs.get(n) || {}; const sig = JSON.stringify(d.ck || {}) + p.status;
  if (!ckDraft || ckDraft.n !== n || ckDraft.sig !== sig) ckDraft = {n, sig, set: new Set(p.items.filter(i => i.state === 'CLOSED').map(i => i.code))};
  const done = bySnag ? p.total : ckDraft.set.size;
  let html = '<div class="pshead"><div><b>Requests to approve before Snag</b><span dir="rtl">ريكوستات لازم تتقفل قبل الـSnag</span></div><div class="pscount"><b>' + done + '</b>/' + p.total + '</div></div>' +
    '<div class="track" style="margin:6px 0 8px"><i style="width:' + (done / p.total * 100) + '%;background:' + STAGE_DONE.SUBMITTALS + '"></i></div>';
  if (bySnag) html += '<div class="okbox">This villa\'s Snag is approved, so all 28 requests count as closed.</div>';
  if (edit) html += '<div class="row"><button class="btn pri" id="ckAll">✓ Approve all 28 requests</button><button class="btn" id="ckSave" disabled>Save</button><button class="btn" id="ckNone">Clear ticks</button></div>';
  for (const [g, ga, items] of M.PRE_SNAG) {
    html += '<div class="psg"><div class="psh"><span>' + esc(g) + '</span><span dir="rtl">' + esc(ga) + '</span></div>' + items.map(([code]) => {
      const it = p.items.find(i => i.code === code); const on = bySnag || ckDraft.set.has(code);
      const note = it.state === 'OPEN' ? 'Open on Procore' : it.state === 'REJECTED' ? 'Rejected on Procore' : '';
      return '<label class="psi' + (on ? ' on' : '') + '"><input type="checkbox" data-ck="' + code + '"' + (on ? ' checked' : '') + (edit ? '' : ' disabled') + '><span class="psn">' + esc(it.en) + '<small dir="rtl">' + esc(it.ar) + '</small>' +
        (note ? '<small style="color:#9a4f0b">' + note + '</small>' : '') + (it.reqs.length ? '<small>' + esc(it.reqs.map(r => (r.no || '') + ' ' + (r.rs || '')).join(' · ')) + '</small>' : '') + '</span></label>'; }).join('') + '</div>';
  }
  return html;
}
function snagGate(n) {
  const p = preOf(n);
  if (p.status === 'CLOSED_BY_SNAG') return '<div class="okbox" style="margin-top:10px">Snag approved · all 28 Submittals requests closed</div>';
  if (p.closed === p.total) return '<div class="okbox" style="margin-top:10px">✓ All 28 Submittals requests approved · ready for Snag</div>';
  return '<div class="warn" style="margin-top:10px"><b>Not ready for Snag:</b> ' + (p.total - p.closed) + ' of 28 Submittals requests not approved yet.<div class="row" style="margin-top:6px"><button class="btn" id="gateGo">Open the 28 requests</button></div></div>';
}
function bindChecklist(n) {
  const box = $('sheet'); const save = $('ckSave');
  const p = preOf(n); if (!canWrite || p.status === 'CLOSED_BY_SNAG') return; const orig = new Set(p.items.filter(i => i.state === 'CLOSED').map(i => i.code));
  const dirty = () => { const s = ckDraft.set; return s.size !== orig.size || [...s].some(c => !orig.has(c)); };
  const refresh = () => { const done = ckDraft.set.size; const c = box.querySelector('.pscount b'); if (c) c.textContent = done; const bar = box.querySelector('.pshead + .track i'); if (bar) bar.style.width = (done / 28 * 100) + '%'; if (save) { save.disabled = !dirty(); save.textContent = dirty() ? 'Save (' + done + '/28)' : 'Save'; save.classList.toggle('pri', dirty()); } };
  box.querySelectorAll('[data-ck]').forEach(el => el.onchange = () => { if (el.checked) ckDraft.set.add(el.dataset.ck); else ckDraft.set.delete(el.dataset.ck); el.closest('.psi').classList.toggle('on', el.checked); refresh(); });
  if ($('ckAll')) $('ckAll').onclick = () => saveChecklist([n], M.PRE_ITEMS.map(i => i.code), 'Villa ' + n + ' · all 28 requests approved');
  if ($('ckNone')) $('ckNone').onclick = () => { ckDraft.set.clear(); box.querySelectorAll('[data-ck]').forEach(el => { el.checked = false; el.closest('.psi').classList.remove('on'); }); refresh(); };
  if (save) save.onclick = () => saveChecklist([n], [...ckDraft.set], 'Villa ' + n + ' · ' + ckDraft.set.size + ' of 28 requests approved');
  refresh();
}
/** Saves the ticked requests for villas (codes = the full list of approved items). */
async function saveChecklist(villas, codes, label) {
  if (!db) { toast('Saving needs the shared database'); return; }
  try { await freshDocs(); } catch (e) { toast(e.message, 6000); return; }
  const at = nowIso(); const changes = new Map();
  for (const n of villas) { const d = nextDoc(n); const old = d.ck || {}; d.ck = {}; for (const c of codes) d.ck[c] = old[c] || {at, by: myId}; changes.set(n, d); }
  ckDraft = null;
  const ok = await saveBatch(changes, {kind: 'manual', label, commands: [{stage: 'SUBMITTALS', state: codes.length === 28 ? 'COMPLETED' : codes.length ? 'PENDING' : 'NOT_SUBMITTED', villas: M.ranges(villas)}]});
  if (ok) renderAll();
}

// ---------------- villa sheet ----------------
function openSheet(n) { selected = n; renderSheet(); draw(); }
function closeSheet() { selected = null; $('sheet').classList.add('hidden'); draw(); }
const uniq = s => [...new Set(String(s || '').split(/\n/).map(x => x.trim()).filter(Boolean))].join(', ');
const WF_ICON = {APPROVED: ['✓', '#1f6b31', '#dff1e2'], APPROVED_AS_NOTED: ['✓', '#1f6b31', '#dff1e2'], REJECTED: ['✕', '#8a2a20', '#f8dcd8'], REVISE_AND_RESUBMIT: ['✕', '#8a2a20', '#f8dcd8']};
/** Who has signed the request, and who it is waiting for (the final approver decides). */
function wfLine(r) {
  if (!r.wf || !r.wf.length) return '';
  const ok = r.wf.filter(x => WF_ICON[x[1]] && WF_ICON[x[1]][0] === '✓').length; const ki = M.keyApprover(r.wf); const key = ki >= 0 ? r.wf[ki][0] : '';
  const wait = r.wf.find(x => !WF_ICON[x[1]]); const back = r.wf.slice(Math.max(ki, 0)).find(x => x[1] === 'REJECTED' || x[1] === 'REVISE_AND_RESUBMIT');
  const head = back ? 'Returned by ' + back[0] + ' (' + (back[1] === 'REJECTED' ? 'rejected' : 'revise & resubmit') + ')' : r.fin ? 'Approved by ' + key + ' — done' : key ? 'Approved ' + ok + ' of ' + r.wf.length + (wait ? ' · waiting for ' + wait[0] : '') + ' · done when ' + key + ' approves' : 'Approved ' + ok + ' of ' + r.wf.length;
  return '<tr class="wfrow"><td></td><td colspan="5"><b>' + esc(head) + '</b><div class="wf">' + r.wf.map(([nm, rsp], i) => { const x = WF_ICON[rsp] || ['…', '#64748B', '#eef1f5']; return '<span class="tag" style="color:' + x[1] + ';background:' + x[2] + (i === ki ? ';outline:1.5px solid ' + x[1] : '') + '">' + x[0] + ' ' + esc(nm) + '</span>'; }).join('') + '</div></td></tr>';
}
function wfBox(n) {
  const d = docs.get(n); const rq = M.latest((d && d.rq && d.rq[stage]) || []).filter(r => r.wf && r.wf.length);
  if (!rq.length) return '';
  return '<div class="pscard" style="padding:10px 12px"><b>Procore workflow</b><table style="width:100%">' + rq.map(r => '<tr><td style="padding:2px 0" class="muted">' + esc(r.no || '') + '</td></tr>' + wfLine(r).replace('<td></td><td colspan="5">', '<td>')).join('') + '</table></div>';
}
function reqRow(r) {
  const ag = M.aging(r, todayLocal());
  return wfRowWrap(r, '<tr><td>' + esc(r.no || '—') + (r.rev ? ' <span class="muted">r' + esc(r.rev) + '</span>' : '') + '</td><td>' + esc(r.t || r.act || '') + (r.miss ? ' <span class="tag t-PENDING">not in latest snapshot</span>' : '') + '</td><td>' + esc(r.rs || '—') + '</td><td>' + esc(uniq(r.rr) || '—') + '</td><td>' + esc(uniq(r.bic) || '—') + '</td><td>' + esc(fmtD(r.dd || r.sd)) + (ag && ag.overdue ? ' <span class="tag t-PENDING">' + ag.overdue + 'd overdue</span>' : '') + '</td></tr>');
}
const wfRowWrap = (r, row) => row + wfLine(r);
function renderSheet() {
  const n = selected; if (!n) return; const g = villaGeo.get(n); const d = docs.get(n) || {};
  const block = M.blockOf(n);
  const rows = M.STAGES.map(st => {
    const r = stateOf(n, st); const ic = r.state === 'COMPLETED' ? '✓' : r.state === 'PENDING' ? '…' : '';
    return '<button class="srow' + (st === stage ? ' cur' : '') + '" data-stage="' + st + '" style="width:100%;border:0;border-bottom:1px solid var(--line);background:' + (st === stage ? '' : 'none') + ';text-align:start"><span class="ic ' + r.state + '"' + (r.state === 'COMPLETED' ? ' style="background:' + STAGE_DONE[st] + '"' : '') + '>' + ic + '</span><span><b>' + esc(M.STAGE_TITLE[st]) + '</b><br><span class="muted" style="font-size:12.5px">' + esc(r.reasons[0] || '') + '</span></span><span class="tag t-' + r.state + '">' + esc(M.STATE_TITLE[r.state]) + '</span></button>';
  }).join('');
  const cur = stateOf(n); const reqs = M.latest((d.rq && d.rq[stage]) || []).sort((a, b) => String(b.sd || '').localeCompare(String(a.sd || '')));
  const man = d.st && d.st[stage];
  $('sheet').innerHTML = '<button class="close" id="shClose" aria-label="Close">×</button>' +
    '<h2>Villa ' + n + '</h2><p class="muted" style="margin:4px 0 8px">Block ' + M.pad2(block) + ' · ' + esc(g && g.v.type ? TYPE_NAME[g.v.type] : 'Type not verified') + '</p>' +
    (g && g.v.geometryStatus !== 'VERIFIED' ? '<div class="warn">Outline needs a manual check: ' + esc(g.v.notes.join('; ')) + '</div>' : '') +
    '<div class="tl4">' + M.STAGES.map(st => { const r = stateOf(n, st); return '<div class="tn' + (st === stage ? ' on' : '') + '"><i style="background:' + colOf(r.state, st) + '">' + (r.state === 'COMPLETED' ? '✓' : r.state === 'PENDING' ? '…' : '') + '</i><span>' + esc(({SUBMITTALS: 'Submittals', SNAGGING: 'Snagging', DESNAGGING: 'De-snag', HANDOVER: 'Handover'})[st]) + '</span></div>'; }).join('') + '</div>' +
    (stage === 'SUBMITTALS' ? '<div class="pscard">' + preSnagHtml(n) + '</div>' : '') +
    (stage === 'SUBMITTALS' ? '<details style="margin-top:10px"><summary>All stages</summary>' + rows + '</details>' : rows) +
    (stage !== 'SUBMITTALS' ? wfBox(n) : '') +
    (stage === 'SNAGGING' ? snagGate(n) : '') +
    (canWrite && stage !== 'SUBMITTALS' ? '<h3 style="margin-top:14px">Set ' + esc(M.STAGE_TITLE[stage]) + '</h3>' +
    '<div class="stbtns"><button data-set="COMPLETED" style="background:var(--done)">✓ Completed</button><button data-set="PENDING" style="background:var(--pend)">Pending</button><button data-set="NOT_SUBMITTED" style="background:#fff">No request</button></div>' +
    (man ? '<div class="row"><span class="muted">Set by hand ' + esc(fmtDT(man.at)) + '</span><button class="btn" data-set="CLEAR">Use imported data</button></div>' : '') +
    '<div id="shConfirm"></div>' : '') +
 (stage === 'SUBMITTALS' && !reqs.length ? '' : '<details style="margin-top:10px"' + (reqs.length ? ' open' : '') + '><summary>' + esc(M.STAGE_TITLE[stage]) + ' requests (' + reqs.length + ')</summary>' +
    '<ul style="padding-inline-start:18px;margin:6px 0">' + cur.reasons.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
    (reqs.length ? '<div class="scroll"><table><thead><tr><th>No.</th><th>Title</th><th>Status</th><th>Response</th><th>BIC</th><th>Due / sent</th></tr></thead><tbody>' + reqs.slice(0, 60).map(reqRow).join('') + '</tbody></table></div>' : '') + '</details>') +
    '<div class="row"><button class="btn pri" id="shLocate">Locate</button><button class="btn" id="shReq">All requests</button><button class="btn" id="shCopy">Copy</button></div>' +
    '<p class="muted" style="font-size:12.5px">Last update ' + esc(fmtDT(d.at)) + '</p>';
  $('sheet').classList.remove('hidden');
  $('shClose').onclick = closeSheet;
  if (stage === 'SUBMITTALS') bindChecklist(n);
  if ($('gateGo')) $('gateGo').onclick = () => { stage = 'SUBMITTALS'; store.set('stage', stage); renderAll(); };
  $('shLocate').onclick = () => locate(n);
  $('shReq').onclick = () => { switchSec('requests'); const q = $('rq'); if (q) { q.value = String(n); renderRequests(); } closeSheet(); $('secnav').scrollIntoView({behavior: 'smooth'}); };
  $('shCopy').onclick = () => copy('Villa ' + n + ' (Block ' + M.pad2(block) + ')\n' + M.STAGES.map(st => M.STAGE_TITLE[st] + ': ' + M.STATE_TITLE[stateOf(n, st).state]).join('\n'));
  $('sheet').querySelectorAll('[data-stage]').forEach(b => b.onclick = () => { stage = b.dataset.stage; store.set('stage', stage); renderAll(); });
  $('sheet').querySelectorAll('[data-set]').forEach(b => b.onclick = () => {
    const st = b.dataset.set; const label = st === 'CLEAR' ? 'go back to the imported data' : M.STATE_TITLE[st];
    const left = stage === 'SNAGGING' && st === 'COMPLETED' ? preOf(n).total - preOf(n).closed : 0;
    $('shConfirm').innerHTML = (left ? '<div class="warn">' + left + ' of 28 Submittals requests are not approved yet. Approving the Snag closes them all.</div>' : '') + '<div class="row"><span>Villa ' + n + ' · ' + esc(M.STAGE_TITLE[stage]) + ' → <b>' + esc(label) + '</b></span><button class="btn pri" id="shYes">Confirm</button><button class="btn" id="shNo">Cancel</button></div>';
    $('shNo').onclick = () => { $('shConfirm').innerHTML = ''; };
    $('shYes').onclick = () => applyManual([{stage, state: st === 'CLEAR' ? null : st, villas: [n], source: 'Villa sheet'}], '', 'Villa ' + n);
  });
}
function locate(n) { const g = villaGeo.get(n); if (!g) return; const b = g.bb; const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; view.s = clampS(Math.max(view.s, 3.2)); view.x = W / 2 - cx * view.s; view.y = H / 2 - cy * view.s; selected = n; draw(); $('fig').scrollIntoView({behavior: 'smooth', block: 'center'}); }

// ---------------- map tools ----------------
$('blockSel').innerHTML = '<option value="">All blocks</option>' + M.BLOCKS.map((r, i) => '<option value="' + (i + 1) + '">Block ' + M.pad2(i + 1) + ' (' + r[0] + '–' + r[1] + ')</option>').join('');
$('blockSel').onchange = e => focusBlock(+e.target.value || null);
function focusBlock(b) {
  blockFocus = b; $('blockSel').value = b || '';
  if (b) fit(blockBounds(b)); else fit();
  if (selectMode && b) { M.villasOfBlock(b).forEach(n => selection.add(n)); renderSelBar(); }
  renderTabs(); renderStats(); draw();
}
$('bFit').onclick = () => fit(blockFocus ? blockBounds(blockFocus) : null);
$('bIn').onclick = () => zoomAt(W / 2, H / 2, 1.6);
$('bOut').onclick = () => zoomAt(W / 2, H / 2, 1 / 1.6);
$('bSel').onclick = e => { if (!canWrite) { toast('View only'); return; } selectMode = !selectMode; e.currentTarget.setAttribute('aria-pressed', selectMode); if (!selectMode) selection.clear(); renderSelBar(); draw(); toast(selectMode ? 'Tap villas or pick a block to select them' : 'Selection off'); };
$('b3d').onclick = () => open3D();
if (window.__O3D_TEST) window.__map = {go: (x, y, s) => { const r = $('cv').getBoundingClientRect(); view.s = s; view.x = r.width / 2 - x * s; view.y = r.height / 2 - y * s; draw(); }};
$('bFull').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await $('fig').requestFullscreen(); } catch (e) { toast('Full screen is not available here'); } };
document.addEventListener('fullscreenchange', () => setTimeout(resize, 60));
$('q').addEventListener('keydown', e => { if (e.key !== 'Enter') return; const n = M.normalizeSearch(e.target.value); if (n) { locate(n); openSheet(n); } else toast('Enter a villa number from 1 to 352'); });
document.addEventListener('keydown', e => {
  if (/INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''))) return;
  if (e.key === '+' || e.key === '=') zoomAt(W / 2, H / 2, 1.4); else if (e.key === '-') zoomAt(W / 2, H / 2, 1 / 1.4); else if (e.key === '0') fit(blockFocus ? blockBounds(blockFocus) : null);
});
function renderSelBar() {
  const sb = $('selbar');
  if (!selectMode) { sb.classList.add('hidden'); return; }
  const vs = [...selection].sort((a, b) => a - b);
  if (stage === 'SUBMITTALS') {
    sb.innerHTML = '<b>' + vs.length + ' selected</b>' + (vs.length ? '<button data-ckb="ALL" style="background:var(--done)">Approve all 28 requests</button><button data-ckb="NONE" style="background:#fff">Clear requests</button><button data-b="CLEAR" style="background:#2a3b57;color:#fff">Clear</button>' : '<span style="opacity:.8">tap villas or choose a block</span>');
    sb.classList.remove('hidden');
    sb.querySelectorAll('[data-ckb]').forEach(b => b.onclick = () => { const all = b.dataset.ckb === 'ALL';
      showModal('<h2>' + (all ? 'Approve all 28 requests' : 'Clear the approved requests') + '</h2><p>' + vs.length + ' villa(s): ' + esc(M.ranges(vs)) + '</p><div class="row"><button class="btn pri" id="selYes">Confirm ' + vs.length + '</button><button class="btn" data-close>Cancel</button></div>');
      $('selYes').onclick = async () => { hideModal(); await saveChecklist(vs, all ? M.PRE_ITEMS.map(i => i.code) : [], (all ? 'All 28 requests approved' : 'Requests cleared') + ' · ' + M.ranges(vs)); selection.clear(); renderSelBar(); draw(); }; });
    const c = sb.querySelector('[data-b=CLEAR]'); if (c) c.onclick = () => { selection.clear(); renderSelBar(); draw(); };
    return;
  }
  sb.innerHTML = '<b>' + vs.length + ' selected</b>' + (vs.length ? '<button data-b="COMPLETED" style="background:var(--done)">Completed</button><button data-b="PENDING" style="background:var(--pend)">Pending</button><button data-b="NOT_SUBMITTED" style="background:#fff">No request</button><button data-b="CLEAR" style="background:#2a3b57;color:#fff">Clear</button>' : '<span style="opacity:.8">tap villas or choose a block</span>');
  sb.classList.remove('hidden');
  sb.querySelectorAll('[data-b]').forEach(b => b.onclick = () => {
    const k = b.dataset.b; if (k === 'CLEAR') { selection.clear(); renderSelBar(); draw(); return; }
    const notReady = stage === 'SNAGGING' && k === 'COMPLETED' ? vs.filter(v => preOf(v).closed < 28) : [];
    showModal('<h2>' + esc(M.STAGE_TITLE[stage]) + ' → ' + esc(M.STATE_TITLE[k]) + '</h2><p>' + vs.length + ' villa(s): ' + esc(M.ranges(vs)) + '</p>' + (notReady.length ? '<div class="warn">' + notReady.length + ' villa(s) still have Submittals requests not approved (' + esc(M.ranges(notReady)) + '). Approving the Snag closes them.</div>' : '') + '<input class="in" id="selNote" style="width:100%" placeholder="Note (optional)"><div class="row"><button class="btn pri" id="selYes">Confirm ' + vs.length + '</button><button class="btn" data-close>Cancel</button></div>');
    $('selYes').onclick = async () => { const note = $('selNote').value.trim(); hideModal(); await applyManual([{stage, state: k, villas: vs, source: 'Map selection'}], note, 'Map selection'); selection.clear(); renderSelBar(); draw(); };
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
// ---------------- database ----------------
const clean = o => JSON.parse(JSON.stringify(o));
const KEEP = new Set(['id', 'no', 'rev', 't', 'act', 'vs', 'sd', 'dd', 'cd', 'rs', 'rr', 's', 'r', 'bic', 'cm', 'k', 'miss', 'fin', 'wf']);
const lines = s => [...new Set(String(s).split(/\n/).map(x => x.trim()).filter(Boolean))].join('\n');
/** Keeps only what the page shows, so big logs stay light in the shared database. */
function compactRec(r) { const o = {}; for (const k in r) { if (!KEEP.has(k)) continue; let v = r[k]; if (v == null || v === '') continue;
  if (k === 'rr' || k === 'bic') v = lines(v); else if ((k === 't' || k === 'act') && v.length > 200) v = v.slice(0, 200); else if (k === 'cm' && v.length > 400) v = v.slice(0, 400);
  o[k] = v; } return o; }
const revNum = v => { const x = parseFloat(String(v == null ? '' : v).replace(/[^\d.]/g, '')); return isNaN(x) ? 0 : x; };
async function freshDocs() {
  const snap = await db.collection('villas').get();
  if (snap.metadata && snap.metadata.fromCache) throw new Error('Could not confirm the latest data from the server. Check the connection and try again.');
  docs.clear(); for (const d of snap.docs) { const v = d.data(); if (v && v.n) docs.set(v.n, v); } cache.clear();
}
async function pool(items, fn, k, prog) { let i = 0, done = 0; await Promise.all(Array.from({length: Math.min(k || 6, items.length)}, async () => { while (i < items.length) { const it = items[i++]; await fn(it); done++; if (prog) prog(done, items.length); } })); }
function progress(text) { showModal('<h2>Saving…</h2><p id="progTxt">' + esc(text) + '</p><div class="track"><i id="progBar" style="width:0;background:var(--navy)"></i></div>', true); }
function setProg(d, t) { const b = $('progBar'); if (b) b.style.width = (d / t * 100) + '%'; const p = $('progTxt'); if (p) p.textContent = d + ' of ' + t + ' villa records'; }

/** changes: Map n -> next doc. Saves undo copies first, then the villa docs, then the history entry. */
async function saveBatch(changes, info) {
  if (!db) { toast('Saving needs an editor sign-in'); return false; }
  const id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const at = nowIso(); const list = [...changes.keys()].sort((a, b) => a - b);
  progress('Preparing ' + list.length + ' villa records');
  try {
    await pool(list, async n => { const prev = docs.get(n); await db.doc('imports/' + id + '/prev/v' + n).set(clean({n, exists: !!prev, doc: prev || null})); }, 8);
    await pool(list, async n => { const next = changes.get(n); next.n = n; next.at = at; next.batch = id; await db.doc('villas/v' + n).set(clean(next)); }, 6, setProg);
    await db.doc('imports/' + id).set(clean(Object.assign({id, at, by: myId, villas: list, count: list.length, undone: false}, info)));
    await db.doc('meta/project').set(clean(Object.assign({}, meta, {lastUpdate: {at, label: info.label, kind: info.kind}}, info.metaPatch || {})));
    if (db.flush) { const t = $('progTxt'); if (t) t.textContent = 'Publishing to the live link…'; await db.flush(); }
    hideModal(); toast('Saved: ' + list.length + ' villa record(s) updated'); schedulePublish(); return true;
  } catch (e) { hideModal(); showModal('<h2>Not saved completely</h2><div class="err">' + esc(e.message || e) + '</div><p>Some villas may already be updated. Open History to review or undo this batch (' + esc(id) + ').</p><div class="row"><button class="btn pri" data-close>Close</button></div>'); return false; }
}
function nextDoc(n) { const d = docs.get(n); return d ? clean(d) : {n, st: {}, rq: {}}; }

async function applyManual(cmds, note, label) {
  if (!db) { toast('Saving needs the shared database'); return; }
  try { await freshDocs(); } catch (e) { toast(e.message, 6000); return; }
  const changes = new Map();
  for (const c of cmds) for (const n of c.villas) {
    const d = changes.get(n) || nextDoc(n); d.st = d.st || {};
    if (c.stage === 'SUBMITTALS') { if (c.state === 'COMPLETED') { const old = d.ck || {}; d.ck = {}; for (const it of M.PRE_ITEMS) d.ck[it.code] = old[it.code] || {at: nowIso(), by: myId}; } else if (c.state !== 'PENDING') d.ck = {}; delete d.st.SUBMITTALS; changes.set(n, d); continue; }
    if (c.state) d.st[c.stage] = {state: c.state, at: nowIso(), note: note || null, src: c.source || 'manual', by: myId};
    else delete d.st[c.stage];
    changes.set(n, d);
  }
  const ok = await saveBatch(changes, {kind: 'manual', label: label || 'Manual update', note: note || null, commands: cmds.map(c => ({stage: c.stage, state: c.state, villas: M.ranges(c.villas)}))});
  if (ok && selected) renderSheet();
}

async function undoBatch(id) {
  try {
    await freshDocs();
    const h = history.find(x => x.id === id); if (!h) return;
    const snap = await db.collection('imports/' + id + '/prev').get();
    const prevs = snap.docs.map(d => d.data()); const changed = (h.villas || []).filter(n => { const cur = docs.get(n); return cur && cur.batch !== id; });
    const doIt = async () => {
      progress('Restoring ' + (h.villas || []).length + ' villa records');
      await pool(h.villas || [], async n => {
        const pd = prevs.find(x => x && x.n === n);
        if (!pd) return;
        if (pd && pd.exists && pd.doc) await db.doc('villas/v' + n).set(clean(pd.doc)); else await db.doc('villas/v' + n).delete();
      }, 6, setProg);
      await db.doc('imports/' + id).set(clean(Object.assign({}, h, {undone: true, undoneAt: nowIso()})));
      await db.doc('meta/project').set(clean(Object.assign({}, meta, {lastUpdate: {at: nowIso(), label: 'Undo: ' + (h.label || h.kind), kind: 'undo'}})));
      if (db.flush) await db.flush();
      hideModal(); toast('Batch undone'); schedulePublish();
    };
    if (changed.length) showModal('<h2>Undo this batch?</h2><div class="warn">' + changed.length + ' villa(s) were changed again after this batch (' + esc(M.ranges(changed)) + '). Undo restores them to the state before this batch, and later changes to those villas are lost.</div><div class="row"><button class="btn pri" id="uYes">Undo anyway</button><button class="btn" data-close>Cancel</button></div>');
    else showModal('<h2>Undo this batch?</h2><p>' + (h.villas || []).length + ' villa record(s) return to their previous state: ' + esc(M.ranges(h.villas || [])) + '</p><div class="row"><button class="btn pri" id="uYes">Undo</button><button class="btn" data-close>Cancel</button></div>');
    $('uYes').onclick = () => doIt().catch(e => { hideModal(); toast(e.message, 6000); });
  } catch (e) { toast(e.message || String(e), 6000); }
}

// ---------------- modal ----------------
function showModal(html, locked) { $('modalBody').innerHTML = html; $('modal').classList.remove('hidden'); $('modal').dataset.locked = locked ? '1' : ''; }
function hideModal() { $('modal').classList.add('hidden'); }
$('modal').addEventListener('click', e => { if (e.target.closest('[data-close]') || (e.target === $('modal') && !$('modal').dataset.locked)) hideModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('modal').classList.contains('hidden') && !$('modal').dataset.locked) hideModal(); else if (selected) closeSheet(); } });

// ---------------- sections ----------------
const SECS = [['import', 'Import file'], ['requests', 'Requests'], ['blocks', 'Blocks'], ['reports', 'Reports'], ['history', 'History & settings'], ['queue', 'Review queue']];
function renderSecNav() { $('secnav').innerHTML = SECS.filter(([k]) => canWrite || (k !== 'import' && k !== 'history')).map(([k, t]) => '<button role="tab" data-sec="' + k + '" aria-selected="' + (k === curSec) + '">' + t + '</button>').join(''); }
$('secnav').addEventListener('click', e => { const b = e.target.closest('[data-sec]'); if (b) switchSec(b.dataset.sec); });
function switchSec(k) { curSec = k; store.set('sec', k); renderSecNav(); renderSection(); }
function renderSection() {
  const p = $('panels');
  if (!canWrite && (curSec === 'import' || curSec === 'history')) curSec = 'requests';
  if (curSec === 'import') renderImport(p);
  else if (curSec === 'requests') { if (!$('rq')) renderRequestsShell(p); renderRequests(); }
  else if (curSec === 'queue') renderQueue(p);
  else if (curSec === 'blocks') renderBlocks(p);
  else if (curSec === 'reports') renderReports(p);
  else renderHistory(p);
}

// ----- Import (one step: choose the Excel, check the summary, Apply) -----
let imp = null;
function renderImport(p) {
  p.innerHTML = '<div class="panel"><h2>Upload a Procore Excel</h2><p class="muted">Snagging, De-Snagging, Handover or Submittals logs. The stage of each request is read from the file (Activity / Title). You see the result before anything is saved, and every upload can be undone from History.</p>' +
    '<label class="drop"><input type="file" id="iFile" accept=".xlsx,.xls,.csv,.txt,.json,.tsv,.pdf"><span>⬆ Choose the Excel file (or the daily Procore PDF)</span></label>' +
    '<div id="iBody"></div></div>';
  $('iFile').onchange = e => { const f = e.target.files[0]; if (f) readFile(f); e.target.value = ''; };
  if (imp) renderImportBody();
}
async function readFile(f) {
  const name = f.name; const ext = name.split('.').pop().toLowerCase();
  const fileDate = f.lastModified ? new Date(f.lastModified).toISOString().slice(0, 10) : null;
  $('iBody').innerHTML = '<p class="muted">Reading ' + esc(name) + '…</p>';
  try {
    if (ext === 'pdf') { $('iBody').innerHTML = ''; imp = null; switchSec('queue'); await importQueuePdf(f); return; }
    if (ext === 'json') {
      const j = JSON.parse(await f.text());
      if (j && j.format === 'mka-sync-1') { restorePreview(j, name); return; }
      const arr = Array.isArray(j) ? j : (j.rows || j.data || []);
      if (!arr.length || typeof arr[0] !== 'object') throw new Error('JSON must be an array of row objects');
      const hdr = Object.keys(arr[0]); loadRows(name, {JSON: [hdr].concat(arr.map(o => hdr.map(h => o[h] == null ? '' : String(o[h]))))}, fileDate); return;
    }
    const mb = f.size / 1048576; const say = t => { const el = $('iBody'); if (el) el.innerHTML = '<p class="muted">' + esc(t) + '</p><div class="track"><i style="width:100%;background:var(--gold);opacity:.5"></i></div>'; };
    say('Reading ' + name + (mb >= 1 ? ' (' + mb.toFixed(1) + ' MB)' : '') + '…');
    let sheets = null;
    if (['xlsx', 'xlsm'].includes(ext) && window.FastXlsx) {
      try { sheets = await FastXlsx.read(new Uint8Array(await f.arrayBuffer()), k => say('Reading ' + name + '… ' + k.toLocaleString() + ' rows')); } catch (e) { sheets = null; }
    }
    if (!sheets) {
      if (!window.XLSX) throw new Error('The Excel reader did not load. Check the connection and try again.');
      await sleep(30);
      const wb = ['csv', 'txt', 'tsv'].includes(ext) ? XLSX.read(await f.text(), {type: 'string', raw: true}) : XLSX.read(new Uint8Array(await f.arrayBuffer()), {type: 'array', cellDates: true, dense: true, cellStyles: false, cellHTML: false});
      sheets = sheetsOf(wb);
    }
    const n = Object.values(sheets).reduce((x, r) => x + r.length, 0);
    say('Checking ' + n.toLocaleString() + ' rows against the 352 villas…'); await sleep(30);
    loadRows(name, sheets, fileDate);
  } catch (e) { $('iBody').innerHTML = '<div class="err">Could not read ' + esc(name) + ': ' + esc(e.message || e) + '</div>'; }
}
function sheetsOf(wb) { const o = {}; for (const n of wb.SheetNames) o[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], {header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: ''}).map(r => r.map(c => c == null ? '' : String(c))); return o; }
function prepare(name, sheets, fileDate) {
  const names = Object.keys(sheets).filter(k => sheets[k].length);
  if (!names.length) throw new Error('The file has no rows.');
  const best = names.map(n => [n, sheets[n].slice(0, 15).reduce((a, r) => Math.max(a, r.filter(h => M.matchHeader(h)).length), 0)]).sort((a, b) => b[1] - a[1])[0][0];
  const o = {name, sheets, fileDate, stageSel: 'AUTO', dateOrder: store.get('dateOrder') || 'DMY', mode: 'INCREMENTAL', ovr: {}, sMap: {}, rMap: {}, titleQ: ''};
  setSheetOn(o, best); return o;
}
function setSheetOn(o, nm) {
  o.sheet = nm; const rows = o.sheets[nm]; const h = M.findHeaderRow(rows);
  o.headerRow = h; o.headers = rows[h].map(x => String(x).trim()); o.rows = rows.slice(h + 1).filter(r => r.some(c => String(c).trim()));
  const m = M.autoMap(o.headers); o.cols = m.cols; o.conflicts = m.conflicts; o.disc = null;
  if ('DISCIPLINE' in o.cols) { const ds = new Set(o.rows.map(r => String(r[o.cols.DISCIPLINE] || '').trim() || '(blank)')); const mine = [...ds].filter(d => /architect|civil/i.test(d)); o.disc = new Set(mine.length ? mine : ds); }
}
function loadRows(name, sheets, fileDate) {
  try { imp = prepare(name, sheets, fileDate); renderImportBody(); } catch (e) { $('iBody').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
}
const isList = o => 'VILLA' in o.cols && ('STATE' in o.cols) && !('NUMBER' in o.cols) && !('SOURCE_ID' in o.cols);
function filteredRows(o) {
  const keep = [], nums = [], map = [];
  o.rows.forEach((r, i) => {
    if (o.disc && 'DISCIPLINE' in o.cols && !o.disc.has(String(r[o.cols.DISCIPLINE] || '').trim() || '(blank)')) return;
    if (o.titleQ && 'TITLE' in o.cols && !String(r[o.cols.TITLE] || '').toLowerCase().includes(o.titleQ.toLowerCase())) return;
    keep.push(r); nums.push(i + 2 + o.headerRow); map.push(i);
  });
  let older = 0;
  if ('NUMBER' in o.cols && 'REVISION' in o.cols) {
    const top = new Map(); const no = r => String(r[o.cols.NUMBER] || '').trim();
    for (const r of keep) { const k = no(r); if (k) top.set(k, Math.max(top.has(k) ? top.get(k) : -1, revNum(r[o.cols.REVISION]))); }
    const k2 = [], n2 = [], m2 = [];
    keep.forEach((r, i) => { const k = no(r); if (k && revNum(r[o.cols.REVISION]) < top.get(k)) { older++; return; } k2.push(r); n2.push(nums[i]); m2.push(map[i]); });
    return {keep: k2, nums: n2, map: m2, older};
  }
  return {keep, nums, map, older};
}
function rowStage(o, r) {
  if (o.stageSel !== 'AUTO') return o.stageSel;
  return ('ACTIVITY' in o.cols ? M.detectStage(r[o.cols.ACTIVITY]) : null) || ('TITLE' in o.cols ? M.detectStage(r[o.cols.TITLE]) : null) || 'SUBMITTALS';
}
function existingFor(st) { const m = new Map(); for (const d of docs.values()) for (const r of ((d.rq && d.rq[st]) || [])) { const p = m.get(r.k); if (p) { if (!p.vs.includes(d.n)) p.vs.push(d.n); } else m.set(r.k, Object.assign({}, r, {vs: (r.vs && r.vs.length ? r.vs.slice() : [d.n])})); } return m; }
function scopeSet() { const el = $('iScope'); const t = (el ? el.value : 'all').trim().toLowerCase(); if (!t || t === 'all') return new Set(ALL); const r = M.parseVillas(t, true); const s = new Set(r.villas); for (const b of r.blocks) M.villasOfBlock(b).forEach(n => s.add(n)); return s; }
/** Splits the file by stage and previews each part against the stored data. */
function computeImport(o) {
  const fr = filteredRows(o); const by = {};
  fr.keep.forEach((r, i) => { const st = rowStage(o, r); const g = by[st] || (by[st] = {rows: [], nums: [], map: []}); g.rows.push(r); g.nums.push(fr.nums[i]); g.map.push(fr.map[i]); });
  const groups = [];
  for (const st of M.STAGES) {
    const g = by[st]; if (!g) continue;
    const ovr = {}; g.map.forEach((orig, i) => { if (o.ovr[orig]) ovr[i] = o.ovr[orig]; });
    const pv = M.previewRequests(g.rows, o.cols, st, existingFor(st), {dateOrder: o.dateOrder, statusMap: Object.assign({}, meta.statusMap, o.sMap), responseMap: Object.assign({}, meta.responseMap, o.rMap),
      mode: o.mode, scope: scopeSet(), lastFileDate: (meta.lastFileDate || {})[st], fileDate: o.fileDate, rowNumbers: g.nums, overrides: ovr});
    pv.rows.forEach(r => { r.orig = g.map[r.i]; });
    groups.push({stage: st, pv, commit: pv.rows.filter(r => r.outcome === 'NEW' || r.outcome === 'UPDATED')});
  }
  return {groups, excluded: o.rows.length - fr.keep.length - fr.older, older: fr.older};
}
/** Applies request lists to villa documents (shared map across stages), without saving. */
function buildImport(st, commit, missing, batchId, next) {
  next = next || new Map(); const ex = existingFor(st); const touched = new Set();
  const get = n => { if (!next.has(n)) { const d = nextDoc(n); d.rq = d.rq || {}; next.set(n, d); } const d = next.get(n); d.rq = d.rq || {}; d.rq[st] = (d.rq[st] || []).slice(); return d; };
  for (const row of commit) {
    const old = ex.get(row.rec.k); const merged = compactRec(Object.assign({}, old || {}, row.rec)); merged.vs = row.rec.vs.slice(); delete merged.miss;
    for (const n of (old ? old.vs : [])) if (!merged.vs.includes(n)) { const d = get(n); d.rq[st] = d.rq[st].filter(r => r.k !== merged.k); touched.add(n); }
    for (const n of merged.vs) { const d = get(n); if (merged.no) d.rq[st] = d.rq[st].filter(r => r.k === merged.k || r.no !== merged.no || revNum(r.rev) > revNum(merged.rev)); const i = d.rq[st].findIndex(r => r.k === merged.k); if (i >= 0) d.rq[st][i] = merged; else d.rq[st].push(merged); touched.add(n); }
  }
  for (const k of missing) { const old = ex.get(k); if (!old) continue; for (const n of old.vs) { const d = get(n); d.rq[st] = d.rq[st].map(r => r.k === k ? Object.assign({}, r, {miss: batchId || 'pending'}) : r); touched.add(n); } }
  return {next, touched};
}
function effectOf(res) {
  const next = new Map(); for (const g of res.groups) buildImport(g.stage, g.commit, g.pv.missing, null, next);
  return res.groups.map(g => {
    const before = {COMPLETED: 0, PENDING: 0, NOT_SUBMITTED: 0}, after = {COMPLETED: 0, PENDING: 0, NOT_SUBMITTED: 0}; let changed = 0;
    for (const n of ALL) {
      const b = stateOf(n, g.stage).state; before[b]++; let a = b;
      if (next.has(n)) { const d = next.get(n); const man = d.st && d.st[g.stage]; a = M.derive(d.rq[g.stage] || [], meta.rules || {}, man && man.state ? man : null).state; }
      after[a]++; if (a !== b) changed++;
    }
    return {stage: g.stage, before, after, changed};
  });
}
function renderImportBody() {
  const body = $('iBody'); if (!body || !imp) return;
  if (isList(imp)) { body.innerHTML = '<h3>' + esc(imp.name) + '</h3><div id="iPrev"></div>'; previewList($('iPrev')); return; }
  const res = computeImport(imp); imp.res = res; const eff = effectOf(res);
  const attention = res.groups.flatMap(g => g.pv.rows.filter(r => !['NEW', 'UPDATED', 'UNCHANGED'].includes(r.outcome) && r.outcome !== 'DUPLICATE_IN_FILE'));
  const unS = [...new Set(res.groups.flatMap(g => g.pv.unS))], unR = [...new Set(res.groups.flatMap(g => g.pv.unR))];
  const warnings = [...new Set(res.groups.flatMap(g => g.pv.warnings))];
  const stale = staleStages(imp, res);
  if (stale.length) warnings.unshift('This sheet is dated ' + fmtD(imp.fileDate) + ', older than the last ' + stale.map(s => M.STAGE_TITLE[s] + ' sheet uploaded (' + fmtD((meta.lastFileDate || {})[s]) + ')').join(', ') + '. Applying it would bring back older statuses.');
  const total = res.groups.reduce((a, g) => a + g.commit.length, 0);
  const mapOpt = (vals, cur) => '<option value="">— choose —</option>' + vals.map(v => '<option' + (v === cur ? ' selected' : '') + '>' + v + '</option>').join('');
  const fOpts = cur => '<option value="">— ignore —</option>' + Object.entries(M.FIELDS).map(([k, v]) => '<option value="' + k + '"' + (cur === k ? ' selected' : '') + '>' + esc(v[0]) + '</option>').join('');
  const colField = i => Object.keys(imp.cols).find(k => imp.cols[k] === i) || '';
  let discHtml = '';
  if ('DISCIPLINE' in imp.cols) { const cnt = {}; imp.rows.forEach(r => { const d = String(r[imp.cols.DISCIPLINE] || '').trim() || '(blank)'; cnt[d] = (cnt[d] || 0) + 1; });
    discHtml = '<div class="row"><b>Disciplines</b>' + Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([d, c]) => '<label style="white-space:nowrap"><input type="checkbox" data-disc="' + esc(d) + '"' + (imp.disc && imp.disc.has(d) ? ' checked' : '') + '> ' + esc(d) + ' (' + c + ')</label>').join(' ') + '</div>'; }
  body.innerHTML = '<h3 style="margin-top:12px">' + esc(imp.name) + '</h3><p class="muted" style="margin:2px 0 8px">' + imp.rows.length.toLocaleString() + ' rows' + (res.older ? ' · ' + res.older.toLocaleString() + ' older revision(s) skipped' : '') + (res.excluded ? ' · ' + res.excluded + ' left out (' + (imp.disc ? 'only ' + esc([...imp.disc].join(', ')) : 'filter') + ')' : '') + '</p>' +
    warnings.map(w => '<div class="warn">' + esc(w) + '</div>').join('') +
    (res.groups.length ? res.groups.map((g, i) => { const e = eff[i]; const c = o => g.pv.rows.filter(r => r.outcome === o).length;
      return '<div class="kpi" style="margin:8px 0"><b>' + esc(M.STAGE_TITLE[g.stage]) + '</b><div style="margin:4px 0">' + ['COMPLETED', 'PENDING', 'NOT_SUBMITTED'].map(k => '<span class="tag t-' + k + '">' + esc(M.STATE_TITLE[k]) + ' ' + e.before[k] + ' → ' + e.after[k] + '</span>').join(' ') + '</div><span class="muted">' + g.pv.rows.length + ' requests: ' + c('NEW') + ' new, ' + c('UPDATED') + ' updated, ' + c('UNCHANGED') + ' unchanged · ' + e.changed + ' villa colour change(s)</span></div>'; }).join('') : '<div class="warn">No requests found. Check the columns under Settings.</div>') +
    (unS.length || unR.length ? '<div class="warn"><b>New status words — choose once:</b>' + unS.map(v => '<div class="row">Status “' + esc(v) + '” = <select class="in" data-ms="' + esc(v) + '">' + mapOpt(['OPEN', 'CLOSED', 'DRAFT', 'VOID'], imp.sMap[M.mkey(v)]) + '</select></div>').join('') + unR.map(v => '<div class="row">Response “' + esc(v) + '” = <select class="in" data-mr="' + esc(v) + '">' + mapOpt(['APPROVED', 'APPROVED_AS_NOTED', 'REVISE_AND_RESUBMIT', 'REJECTED', 'PENDING', 'NONE'], imp.rMap[M.mkey(v)]) + '</select></div>').join('') + '</div>' : '') +
    (attention.length ? '<div class="warn"><b>' + attention.length + ' row(s) need your decision</b> (left out until you set them):' + rowsTable(attention, true) + '</div>' : '') +
    '<div class="row"><button class="btn pri" id="iApply"' + (total ? '' : ' disabled') + '>Apply ' + total + ' request(s)</button><button class="btn" id="iCancel">Cancel</button></div>' +
    '<details><summary>Settings and details</summary>' +
      '<div class="row"><label>Stage <select class="in" id="iStage"><option value="AUTO">Auto (from file)</option>' + M.STAGES.map(s => '<option value="' + s + '"' + (imp.stageSel === s ? ' selected' : '') + '>' + esc(M.STAGE_TITLE[s]) + '</option>').join('') + '</select></label>' +
      '<label>Dates <select class="in" id="iDate"><option value="DMY"' + (imp.dateOrder === 'DMY' ? ' selected' : '') + '>day/month/year</option><option value="MDY"' + (imp.dateOrder === 'MDY' ? ' selected' : '') + '>month/day/year</option></select></label>' +
      '<label>Mode <select class="in" id="iMode"><option value="INCREMENTAL">Incremental update</option><option value="FULL_SNAPSHOT"' + (imp.mode === 'FULL_SNAPSHOT' ? ' selected' : '') + '>Full snapshot (flags missing)</option></select></label>' +
      (imp.mode === 'FULL_SNAPSHOT' ? '<label>Scope <input class="in" id="iScope" value="all" style="width:160px"></label>' : '') + '</div>' +
      (Object.keys(imp.sheets).length > 1 ? '<div class="row"><label>Sheet <select class="in" id="iSheet">' + Object.keys(imp.sheets).map(n => '<option' + (n === imp.sheet ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></label></div>' : '') +
      discHtml + '<div class="row"><label>Only titles containing <input class="in" id="iTitleQ" value="' + esc(imp.titleQ) + '" style="width:200px"></label></div>' +
      imp.conflicts.map(c => '<div class="warn">' + esc(c) + '</div>').join('') +
      '<div class="scroll"><table><thead><tr><th>Column</th><th>Sample</th><th>Use as</th></tr></thead><tbody>' + imp.headers.map((h, i) => '<tr><td>' + esc(h || '(blank)') + '</td><td class="muted">' + esc(String((imp.rows[0] || [])[i] || '').slice(0, 40)) + '</td><td><select class="in" data-col="' + i + '">' + fOpts(colField(i)) + '</select></td></tr>').join('') + '</tbody></table></div>' +
      res.groups.map(g => rowsTable(g.commit, false, M.STAGE_TITLE[g.stage] + ': rows to import')).join('') +
    '</details>';
  const rer = () => renderImportBody();
  body.querySelectorAll('[data-ms]').forEach(el => el.onchange = e => { imp.sMap[M.mkey(e.target.dataset.ms)] = e.target.value || undefined; rer(); });
  body.querySelectorAll('[data-mr]').forEach(el => el.onchange = e => { imp.rMap[M.mkey(e.target.dataset.mr)] = e.target.value || undefined; rer(); });
  body.querySelectorAll('[data-ovr]').forEach(el => el.onchange = e => { imp.ovr[e.target.dataset.ovr] = e.target.value.trim(); rer(); });
  body.querySelectorAll('[data-disc]').forEach(el => el.onchange = e => { const d = e.target.dataset.disc; if (e.target.checked) imp.disc.add(d); else imp.disc.delete(d); rer(); });
  body.querySelectorAll('[data-col]').forEach(el => el.onchange = e => { const i = +e.target.dataset.col; for (const k of Object.keys(imp.cols)) if (imp.cols[k] === i) delete imp.cols[k]; if (e.target.value) imp.cols[e.target.value] = i; rer(); });
  $('iStage').onchange = e => { imp.stageSel = e.target.value; rer(); };
  $('iDate').onchange = e => { imp.dateOrder = e.target.value; store.set('dateOrder', imp.dateOrder); rer(); };
  $('iMode').onchange = e => { imp.mode = e.target.value; rer(); };
  const sh = $('iSheet'); if (sh) sh.onchange = e => { setSheetOn(imp, e.target.value); rer(); };
  $('iTitleQ').onchange = e => { imp.titleQ = e.target.value; rer(); };
  $('iCancel').onclick = () => { imp = null; renderSection(); };
  $('iApply').onclick = () => {
    const st = staleStages(imp, computeImport(imp)); if (!st.length) return applyImport(imp);
    showModal('<h2>Older sheet</h2><p>This sheet is dated ' + esc(fmtD(imp.fileDate)) + ', but a newer ' + esc(st.map(s => M.STAGE_TITLE[s]).join(', ')) + ' sheet (' + esc(fmtD((meta.lastFileDate || {})[st[0]])) + ') is already on the map. Applying it can turn approved villas back to orange.</p><div class="row"><button class="btn" id="stYes">Apply anyway</button><button class="btn pri" data-close>Cancel</button></div>');
    $('stYes').onclick = () => { hideModal(); applyImport(imp); };
  };
}
function rowsTable(rows, editable, title) {
  if (!rows.length) return '';
  const tbl = '<div class="scroll"><table><thead><tr><th>Row</th><th>Number</th><th>Title</th><th>Villas</th><th>Status</th><th>Notes</th></tr></thead><tbody>' +
    rows.slice(0, 300).map(r => '<tr><td>' + r.row + '</td><td>' + esc(r.rec.no || r.rec.id || '') + '</td><td>' + esc((r.rec.t || '').slice(0, 60)) + '</td><td>' + esc(M.ranges(r.rec.vs)) + (r.src ? '<div class="muted">' + esc(r.src) + '</div>' : '') + '</td><td>' + esc(r.rec.rs || '—') + '</td><td>' + esc(r.issues.join('; ')) +
      (editable && (r.outcome === 'AMBIGUOUS_VILLA' || r.src === 'Set by you') ? '<div class="row"><input class="in" style="width:110px" data-ovr="' + r.orig + '" placeholder="Villa no." value="' + esc(imp.ovr[r.orig] || '') + '"><span class="muted">type the villa to include it</span></div>' : '') + '</td></tr>').join('') + '</tbody></table></div>';
  return title ? '<details><summary>' + esc(title) + ' (' + rows.length + ')</summary>' + tbl + '</details>' : tbl;
}
async function applyImport(o, silent) {
  if (!db) { toast('Saving needs the shared database'); return false; }
  try { await freshDocs(); } catch (e) { toast(e.message, 6000); return false; }
  const res = computeImport(o); const next = new Map(); const counts = {};
  for (const g of res.groups) {
    buildImport(g.stage, g.commit, g.pv.missing, 'flag', next);
    const c = x => g.pv.rows.filter(r => r.outcome === x).length;
    counts[M.STAGE_TITLE[g.stage]] = {requests: g.pv.rows.length, new: c('NEW'), updated: c('UPDATED'), unchanged: c('UNCHANGED'), needDecision: c('AMBIGUOUS_VILLA') + c('UNMAPPED_STATUS') + c('NO_IDENTITY') + c('INVALID_VILLA'), missing: g.pv.missing.length};
  }
  const lfd = Object.assign({}, meta.lastFileDate || {});
  for (const g of res.groups) if (o.fileDate && (!lfd[g.stage] || o.fileDate > lfd[g.stage])) lfd[g.stage] = o.fileDate;
  const metaPatch = {statusMap: Object.assign({}, meta.statusMap, clean(o.sMap)), responseMap: Object.assign({}, meta.responseMap, clean(o.rMap)), lastFileDate: lfd,
    appliedBundles: o.bundleId ? [...new Set((meta.appliedBundles || []).concat([o.bundleId]))] : (meta.appliedBundles || [])};
  if (!next.size) {
    try { await db.doc('meta/project').set(clean(Object.assign({}, meta, metaPatch))); } catch (e) {}
    if (!silent) toast('Nothing new in this file — the map is already up to date'); imp = silent ? imp : null; if (!silent) renderSection(); return true;
  }
  const label = o.name + ' → ' + res.groups.map(g => M.STAGE_TITLE[g.stage]).join(', ');
  const changes = importChanges(res.groups.map(g => g.stage), next);
  const ok = await saveBatch(next, {kind: 'import', label, changes, file: o.name, fileDate: o.fileDate || null, stages: res.groups.map(g => g.stage), counts,
    filters: {disciplines: o.disc ? [...o.disc] : null, title: o.titleQ || null, villasSetByYou: Object.keys(o.ovr).filter(k => o.ovr[k]).length}, metaPatch});
  if (ok && !silent) { imp = null; renderSection(); showChanges(changes, o.fileDate); }
  return ok;
}
/** What this upload changes on the map, per stage: approved today, sent back, new requests, resubmitted, and any that lost their approval. */
function staleStages(o, res) { const l = meta.lastFileDate || {}; return o && o.fileDate ? res.groups.map(g => g.stage).filter(s => l[s] && l[s] > o.fileDate) : []; }
function importChanges(stages, next) {
  const out = {};
  for (const st of stages) {
    if (st === 'SUBMITTALS') continue;
    const after = n => { const d = next.get(n) || docs.get(n); const man = d && d.st && d.st[st]; return M.derive((d && d.rq && d.rq[st]) || [], meta.rules || {}, man && man.state ? man : null); };
    const ret = r => r.state === 'NOT_SUBMITTED' && !!r.rejected;
    const c = {approved: [], returned: [], newReq: [], resubmitted: [], lost: [], totals: {completed: 0, pending: 0, returned: 0, none: 0}};
    for (const n of ALL) {
      const b = stateOf(n, st), x = next.has(n) ? after(n) : b;
      if (x.state === 'COMPLETED') c.totals.completed++; else if (x.state === 'PENDING') c.totals.pending++; else if (ret(x)) c.totals.returned++; else c.totals.none++;
      if (!next.has(n)) continue;
      if (x.state === 'COMPLETED' && b.state !== 'COMPLETED') c.approved.push(n);
      else if (b.state === 'COMPLETED' && x.state !== 'COMPLETED') c.lost.push(n);
      else if (ret(x) && !ret(b)) c.returned.push(n);
      else if (x.state === 'PENDING' && ret(b)) c.resubmitted.push(n);
      else if (x.state === 'PENDING' && b.state === 'NOT_SUBMITTED') c.newReq.push(n);
    }
    out[st] = c;
  }
  return out;
}
function changesText(changes, fileDate) {
  const L = [];
  for (const [st, c] of Object.entries(changes || {})) {
    L.push('*Nesaj Sadayem — ' + M.STAGE_TITLE[st] + ' update' + (fileDate ? ' (' + fmtD(fileDate) + ')' : '') + '*');
    const line = (icon, t, l) => { if (l.length) L.push(icon + ' ' + t + ' (' + l.length + '): ' + M.ranges(l)); };
    line('✅', 'Approved', c.approved); line('🔁', 'Revise & resubmit / rejected', c.returned); line('↩️', 'Resubmitted', c.resubmitted); line('🆕', 'New requests', c.newReq); line('⚠️', 'No longer approved', c.lost);
    if (!c.approved.length && !c.returned.length && !c.resubmitted.length && !c.newReq.length && !c.lost.length) L.push('No villa changed colour.');
    L.push('Now: ' + c.totals.completed + ' completed · ' + c.totals.pending + ' pending · ' + c.totals.returned + ' returned · ' + c.totals.none + ' no request', '');
  }
  return L.join('\n').trim();
}
function showChanges(changes, fileDate) {
  const ent = Object.entries(changes || {}); if (!ent.length) return;
  const sec = (cls, t, l, col) => l.length ? '<div class="chg"><div class="chgh" style="color:' + col + '"><b>' + l.length + '</b> ' + esc(t) + '</div><div class="chgv">' + l.map(n => '<a href="#" data-v="' + n + '">' + n + '</a>').join('') + '</div></div>' : '';
  let html = '<h2>What changed in this upload</h2>';
  for (const [st, c] of ent) {
    html += '<p class="muted" style="margin:6px 0 2px">' + esc(M.STAGE_TITLE[st]) + (fileDate ? ' · sheet of ' + esc(fmtD(fileDate)) : '') + '</p>' +
      sec('a', 'turned green — approved', c.approved, '#1f6b31') + sec('r', 'sent back — revise & resubmit / rejected', c.returned, '#B3261E') + sec('s', 'resubmitted, waiting again', c.resubmitted, '#9a4f0b') + sec('n', 'new requests, waiting for inspection', c.newReq, '#9a4f0b') + sec('l', 'no longer approved — check these', c.lost, '#B3261E');
    if (!c.approved.length && !c.returned.length && !c.resubmitted.length && !c.newReq.length && !c.lost.length) html += '<p>No villa changed colour.</p>';
    html += '<p class="muted" style="margin:4px 0 10px">Now: ' + c.totals.completed + ' completed · ' + c.totals.pending + ' pending · ' + c.totals.returned + ' returned · ' + c.totals.none + ' no request</p>';
  }
  html += '<div class="row"><button class="btn pri" id="chgCopy">Copy for WhatsApp</button><button class="btn" id="chgShow">Show on map</button><button class="btn" data-close>Close</button></div>';
  showModal(html);
  $('chgCopy').onclick = () => copy(changesText(changes, fileDate));
  $('chgShow').onclick = () => { const set = new Set(); for (const [, c] of ent) [...c.approved, ...c.returned, ...c.resubmitted, ...c.newReq, ...c.lost].forEach(n => set.add(n)); filter = {set, label: 'changed in the last upload'}; stage = ent[0][0]; hideModal(); renderAll(); $('fig').scrollIntoView({behavior: 'smooth'}); };
  $('modal').querySelectorAll('[data-v]').forEach(el => el.onclick = e => { e.preventDefault(); stage = ent[0][0]; hideModal(); renderAll(); const v = +el.dataset.v; locate(v); openSheet(v); });
}
function previewList(out) {
  const rows = imp.rows, cols = imp.cols; const cmds = [], errs = [];
  rows.forEach((row, i) => {
    const g = f => f in cols ? String(row[cols[f]] || '').trim() : '';
    const refs = M.parseVillas(g('VILLA'), true); const stTxt = g('STAGE');
    const st = stTxt ? M.detectStage(stTxt) : stage;
    const state = M.parseState(g('STATE') || g('STATUS'));
    const rn = i + 2 + imp.headerRow;
    if (!refs.villas.size || refs.ambiguous.length || refs.invalid.length) errs.push('Row ' + rn + ': villa not clear (' + (g('VILLA') || 'empty') + ')');
    else if (!st) errs.push('Row ' + rn + ': stage not recognised');
    else if (!state) errs.push('Row ' + rn + ': state not recognised (' + (g('STATE') || 'empty') + ')');
    else cmds.push({stage: st, state, villas: [...refs.villas], source: imp.name + ' row ' + rn});
  });
  const merged = new Map(); for (const c of cmds) { const k = c.stage + '|' + c.state; if (!merged.has(k)) merged.set(k, {stage: c.stage, state: c.state, villas: [], source: imp.name}); merged.get(k).villas.push(...c.villas); }
  const list = [...merged.values()];
  out.innerHTML = errs.slice(0, 100).map(e => '<div class="err">' + esc(e) + '</div>').join('') +
    '<div class="scroll"><table><tbody>' + list.map(c => '<tr><td>' + esc(M.STAGE_TITLE[c.stage]) + '</td><td><span class="tag t-' + c.state + '">' + esc(M.STATE_TITLE[c.state]) + '</span></td><td>' + esc(M.ranges(c.villas)) + '</td></tr>').join('') + '</tbody></table></div>' +
    '<div class="row"><button class="btn pri" id="iApplyL"' + (list.length ? '' : ' disabled') + '>Apply ' + cmds.length + ' row(s)</button></div>';
  const b = $('iApplyL'); if (b) b.onclick = async () => { await applyManual(list, 'From ' + imp.name, imp.name + ' (status list)'); imp = null; renderSection(); };
}

// ----- Review queue: Procore ball-in-court summary per reviewer -----
let summaries = [], sumSel = null;
const firstName = s => { if (isFirm(s)) return 'BCC'; const w = String(s).replace(/^(eng|mr|mrs|ms|dr)\.?\s+/i, '').trim().split(/\s+/); return w[0] || s; };
const isFirm = n => /^BCC\b/i.test(String(n));
const sumTotals = s => { const t = {snags: 0, requests: 0, asbuilt: 0}; for (const r of s.reviewers || []) if (!/makki/i.test(r.name) && !isFirm(r.name)) { t.snags += +r.snags || 0; t.requests += +r.requests || 0; t.asbuilt += +r.asbuilt || 0; } return t; };
/** Movement since the previous summary: queue changes per reviewer, with hand-overs matched between reviewers. */
function sumMovement(cur, prev) {
  const P = {}; for (const r of (prev && prev.reviewers) || []) P[r.name] = r;
  const cats = [['requests', 'WIRs', 'Requests'], ['snags', 'Snags', 'Snags'], ['asbuilt', 'as-built drawings', 'As-Built']];
  const out = {}; for (const r of cur.reviewers) out[r.name] = {d: {}, notes: []};
  for (const [k, label] of cats) {
    const dec = [], inc = [];
    for (const r of cur.reviewers) { const d = (+r[k] || 0) - (+(P[r.name] || {})[k] || 0); out[r.name].d[k] = prev && P[r.name] ? d : 0; if (!prev || !P[r.name]) continue; if (d < 0) dec.push({r, left: -d}); else if (d > 0) inc.push({r, left: d}); }
    const pass = (a, b) => { const m = Math.min(a.left, b.left); if (!m) return; out[a.r.name].notes.push(m + ' ' + label + ' → ' + firstName(b.r.name)); out[b.r.name].notes.push(m + ' ' + label + ' received from ' + firstName(a.r.name)); a.left -= m; b.left -= m; };
    for (const a of dec) for (const b of inc) if (a.left && a.left === b.left) pass(a, b);          // exact hand-overs first
    for (const a of dec) if (!/makki/i.test(a.r.name)) for (const b of inc) pass(a, b);            // then partial ones; the final approver's drop is work leaving the queue
    for (const a of dec) if (a.left) out[a.r.name].notes.push(a.left + ' ' + label + ' out of queue');
    for (const b of inc) if (b.left) out[b.r.name].notes.push(b.left + ' new ' + label);
  }
  if (prev) for (const r of cur.reviewers) if (!P[r.name]) out[r.name].notes.push('First day in the summary');
  return out;
}
function sumText(s, prev) {
  const mv = sumMovement(s, prev), t = sumTotals(s), pt = prev ? sumTotals(prev) : null; const sg = v => v > 0 ? '+' + v : String(v);
  const ch = (k, l) => l + ' ' + t[k] + (pt ? ' (' + (t[k] === pt[k] ? 'unchanged' : sg(t[k] - pt[k])) + ')' : '');
  const L = ['*Nesaj Sadayem | Procore Summary*', 'As of ' + fmtDT(s.asOf), '', ch('requests', 'Requests') + ' | ' + ch('snags', 'Snags') + ' | ' + ch('asbuilt', 'As-Built'), ''];
  for (const r of s.reviewers) { const m = mv[r.name]; L.push('• ' + r.name + ': ' + (+r.snags || 0) + ' Snags · ' + (+r.requests || 0) + ' Requests · ' + (+r.asbuilt || 0) + ' As-Built' + (m.notes.length ? ' — ' + m.notes.join('; ') : '')); }
  L.push('', 'Review team totals (excluding Makki and BCC): ' + t.snags + ' Snags | ' + t.requests + ' Requests' + (s.wirs != null ? ' (' + s.wirs + ' WIRs + ' + (s.mirs || 0) + ' MIRs)' : '') + ' | ' + t.asbuilt + ' As-Built Drawings');
  return L.join('\n');
}
function renderQueue(p) {
  if (!summaries.length) { p.innerHTML = '<div class="panel"><h2>Review queue</h2><p class="muted">No Procore summary yet.</p>' + (canWrite ? '<div class="row"><button class="btn pri" id="sqPdf">⬆ Procore PDF</button></div>' : '') + '</div>'; if ($('sqPdf')) $('sqPdf').onclick = pickQueuePdf; return; }
  const i = Math.max(0, summaries.findIndex(s => s.id === sumSel)); const s = summaries[i], prev = summaries[i + 1] || null;
  const mv = sumMovement(s, prev), t = sumTotals(s), pt = prev ? sumTotals(prev) : null; const sg = v => v > 0 ? '+' + v : String(v);
  const ch = (k, l) => '<b>' + l + ' ' + t[k] + '</b> <span class="muted">' + (pt ? '(' + (t[k] === pt[k] ? 'unchanged' : sg(t[k] - pt[k])) + ')' : '') + '</span>';
  p.innerHTML = '<div class="panel sq"><div class="sqh"><div><h2 style="margin:0">Nesaj Sadayem | Procore Summary</h2><div class="sqas">As of ' + esc(fmtDT(s.asOf)) + ' · Riyadh (UTC+3)</div></div>' +
    (summaries.length > 1 ? '<select class="in" id="sqPick">' + summaries.map(x => '<option value="' + esc(x.id) + '"' + (x === s ? ' selected' : '') + '>' + esc(fmtDT(x.asOf)) + '</option>').join('') + '</select>' : '') + '</div>' +
    '<p class="muted" style="margin:6px 0">Open records in Ball in Court · Requests = WIRs + MIRs</p>' +
    '<div class="sqk"><span class="sqkt">Key change</span> <span class="muted">' + (prev ? 'vs ' + esc(fmtDT(prev.asOf)) : 'first summary') + '</span><div>' + ch('requests', 'Requests') + ' · ' + ch('snags', 'Snags') + ' · ' + ch('asbuilt', 'As-Built') + '</div></div>' +
    '<div class="scroll"><table class="sqt"><thead><tr><th>Reviewer</th><th>Snags</th><th>Inspection requests</th><th>As-built drawings</th><th>Movement</th></tr></thead><tbody>' +
    s.reviewers.map(r => { const m = mv[r.name], firm = isFirm(r.name);
      const num = (v, l) => '<td class="n' + (+v ? '' : ' z') + '" data-l="' + l + '">' + (+v || 0) + '</td>';
      const chips = [['requests', 'Requests'], ['snags', 'Snags'], ['asbuilt', 'As-Built']].filter(([k]) => m.d[k]).map(([k, l]) => '<span class="mvc ' + (m.d[k] < 0 ? 'dn' : 'up') + '">' + (m.d[k] < 0 ? '▼ ' : '▲ ') + Math.abs(m.d[k]) + ' ' + l + '</span>').join('');
      return '<tr' + (firm ? ' class="firm"' : '') + '><td><b>' + esc(firm ? 'BCC' : r.name) + '</b>' + (firm ? ' <span class="ftag">Contractor</span>' : '') + '</td>' + num(r.snags, 'Snags') + num(r.requests, 'Requests') + num(r.asbuilt, 'As-built') +
        '<td><div class="sqm">' + (chips || '<span class="mvc nc">' + (prev && m.notes[0] === 'First day in the summary' ? 'First day' : 'No change') + '</span>') + '</div>' + (prev && m.notes.length && m.notes[0] !== 'First day in the summary' ? '<div class="sqn">' + esc(m.notes.join('; ')) + '</div>' : '') + '</td></tr>'; }).join('') +
    '</tbody></table></div>' +
    '<div class="sqk"><span class="sqkt">Review team totals</span> <span class="muted">(excluding Makki and BCC)</span><div><b>' + t.snags + ' Snags | ' + t.requests + ' Requests' + (s.wirs != null ? ' (' + s.wirs + ' WIRs + ' + (s.mirs || 0) + ' MIRs)' : '') + ' | ' + t.asbuilt + ' As-Built Drawings</b></div></div>' +
    '<div class="row"><button class="btn pri" id="sqCopy">Copy for WhatsApp</button>' + (canWrite ? '<button class="btn" id="sqPdf">⬆ Procore PDF</button>' : '') + '</div>' + (s.source ? '<p class="muted" style="margin:6px 0 0">Source: ' + esc(s.source) + '</p>' : '') + '</div>';
  if ($('sqPdf')) $('sqPdf').onclick = pickQueuePdf;
  if ($('sqPick')) $('sqPick').onchange = e => { sumSel = e.target.value; renderQueue(p); };
  $('sqCopy').onclick = () => copy(sumText(s, prev));
  if ($('sqNew')) $('sqNew').onclick = () => editSummary(null);
  if ($('sqEdit')) $('sqEdit').onclick = () => editSummary(s);
}
// Procore names that appear under another name in the daily summary
const SQ_ALIAS = {'ahmed ali': 'Eng. Mohamed Khattab'};
const sqKey = n => String(n).replace(/^(eng|mr|mrs|ms|dr)\.?\s+/i, '').toLowerCase().replace(/[^a-z]/g, '');
function pickQueuePdf() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.pdf,application/pdf';
  i.onchange = () => { if (i.files[0]) importQueuePdf(i.files[0]); }; i.click();
}
/** Read the daily Procore "Submittals by Location" PDF and turn it into a review-queue summary. */
async function importQueuePdf(f) {
  if (!canWrite) return toast('Only the editor can add summaries');
  showModal('<h2>Reading the Procore PDF…</h2><p class="muted" id="qpS">' + esc(f.name) + '</p><div class="track"><i id="qpB" style="width:0%;background:var(--gold)"></i></div>');
  try {
    if (!window.pdfjsLib) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
    if (window.pdfjsLib && !pdfjsLib.GlobalWorkerOptions.workerSrc) pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    if (!window.ProcorePdf) await loadScript('procorepdf.js?v=' + (window.__VPDF || '1'));
    const res = await ProcorePdf.parse(pdfjsLib, new Uint8Array(await f.arrayBuffer()), (n, t) => { const b = $('qpB'), st = $('qpS'); if (b) b.style.width = (100 * n / t) + '%'; if (st) st.textContent = 'Page ' + n + ' of ' + t; });
    if (!res.recs.length) throw new Error('No submittal rows were found. Is this the Procore “Submittals by Location” report?');
    const sum = ProcorePdf.summarize(res);
    const prev = summaries.find(x => !res.asOf || x.asOf < res.asOf) || summaries[0] || null;
    // keep the reviewer names and order of the previous summary; reviewers no longer holding anything show 0
    const byKey = new Map(); for (const r of sum.reviewers) { const a = SQ_ALIAS[r.name.toLowerCase()]; byKey.set(sqKey(a || r.name), Object.assign({}, r, {name: a || r.name})); }
    const reviewers = [];
    for (const r of (prev ? prev.reviewers : [{name: 'Eng. Ahmed Makki'}])) { if (isFirm(r.name)) continue; const k = sqKey(r.name), got = byKey.get(k); reviewers.push({name: r.name, snags: got ? got.snags : 0, requests: got ? got.requests : 0, asbuilt: got ? got.asbuilt : 0}); byKey.delete(k); }
    for (const r of byKey.values()) reviewers.push({name: /^(eng|mr|dr)\.?\s/i.test(r.name) ? r.name : 'Eng. ' + r.name, snags: r.snags, requests: r.requests, asbuilt: r.asbuilt});
    const bcc = Object.entries(sum.firms || {}).filter(([k]) => /building construction/i.test(k)).reduce((a, [, f]) => ({snags: a.snags + f.snags, requests: a.requests + f.requests, asbuilt: a.asbuilt + f.asbuilt}), {snags: 0, requests: 0, asbuilt: 0});
    reviewers.push(Object.assign({name: 'BCC (Contractor)'}, bcc));
    const asOf = res.asOf || nowIso();
    const same = summaries.find(x => Math.abs(new Date(x.asOf) - new Date(asOf)) < 90e3);
    const id = same ? same.id : 'sq' + new Date(new Date(asOf).getTime() + 3 * 3600e3).toISOString().slice(0, 16).replace(/\D/g, '');
    const doc = clean({asOf, reviewers, wirs: sum.wirs, mirs: sum.mirs, open: sum.open, source: 'Procore PDF · ' + f.name + ' · ' + res.pages + ' pages, ' + sum.open + ' open records', by: myId, at: nowIso()});
    const old = summaries.filter(x => x.id !== id && x.asOf < asOf)[0] || null;
    const t = sumTotals(doc), others = Object.entries(sum.elsewhere).filter(([k]) => !/building construction/i.test(k)).map(([k, v]) => v + ' with ' + k).join(', ');
    showModal('<h2>Procore PDF · ' + esc(fmtDT(asOf)) + '</h2>' + (same ? '<p class="muted">A summary for this time already exists — it will be replaced.</p>' : '') +
      '<div class="scroll"><table class="sqt"><thead><tr><th>Reviewer</th><th>Snags</th><th>Requests</th><th>As-built</th></tr></thead><tbody>' +
      reviewers.map(r => '<tr><td>' + esc(r.name) + '</td><td class="n">' + r.snags + '</td><td class="n">' + r.requests + '</td><td class="n">' + r.asbuilt + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p><b>' + t.snags + ' Snags | ' + t.requests + ' Requests (' + sum.wirs + ' WIRs + ' + sum.mirs + ' MIRs) | ' + t.asbuilt + ' As-Built</b> <span class="muted">excluding Makki and BCC</span></p>' +
      '<p class="muted">' + sum.open + ' open records in the file' + (others ? ' · ' + esc(others) : '') + (old ? ' · movement is worked out against ' + esc(fmtDT(old.asOf)) : '') + '</p>' +
      '<div class="row"><button class="btn pri" id="qpSave">Save summary</button><button class="btn" data-close>Cancel</button></div>');
    $('qpSave').onclick = async () => {
      try { await db.doc('summaries/' + id).set(doc); if (db.flush) await db.flush(); hideModal(); sumSel = id; toast('Summary saved'); switchSec('queue'); } catch (e) { toast('Not saved: ' + (e.message || e), 6000); }
    };
  } catch (e) { hideModal(); toast('Could not read the PDF: ' + (e.message || e), 8000); }
}
/** Type a summary in by hand (reviewer queues from Procore). */
function editSummary(s) {
  const base = s || (summaries[0] ? {reviewers: summaries[0].reviewers.map(r => ({name: r.name, snags: r.snags, requests: r.requests, asbuilt: r.asbuilt})), wirs: null, mirs: null} : {reviewers: [{name: 'Eng. Ahmed Makki', snags: 0, requests: 0, asbuilt: 0}]});
  const now = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 16);
  const row = r => '<tr><td><input class="in" data-f="name" value="' + esc(r.name || '') + '"></td>' + ['snags', 'requests', 'asbuilt'].map(f => '<td><input class="in" type="number" min="0" style="width:72px" data-f="' + f + '" value="' + (+r[f] || 0) + '"></td>').join('') + '</tr>';
  showModal('<h2>' + (s ? 'Edit summary' : 'New summary') + '</h2><label class="row">As of (Riyadh) <input class="in" type="datetime-local" id="sqAt" value="' + (s ? new Date(new Date(s.asOf).getTime() + 3 * 3600e3).toISOString().slice(0, 16) : now) + '"></label>' +
    '<div class="scroll"><table id="sqRows"><thead><tr><th>Reviewer</th><th>Snags</th><th>Requests</th><th>As-built</th></tr></thead><tbody>' + base.reviewers.map(row).join('') + '</tbody></table></div>' +
    '<div class="row"><button class="btn" id="sqAdd">Add reviewer</button><label>WIRs <input class="in" type="number" id="sqW" style="width:80px" value="' + (base.wirs != null ? base.wirs : '') + '"></label><label>MIRs <input class="in" type="number" id="sqM" style="width:70px" value="' + (base.mirs != null ? base.mirs : '') + '"></label></div>' +
    '<p class="muted">Leave a reviewer’s name empty to remove the row. Totals leave out Eng. Makki.</p><div class="row"><button class="btn pri" id="sqSave">Save</button><button class="btn" data-close>Cancel</button></div>');
  $('sqAdd').onclick = () => $('sqRows').querySelector('tbody').insertAdjacentHTML('beforeend', row({name: ''}));
  $('sqSave').onclick = async () => {
    const reviewers = [...$('sqRows').querySelectorAll('tbody tr')].map(tr => { const o = {}; tr.querySelectorAll('[data-f]').forEach(i => o[i.dataset.f] = i.dataset.f === 'name' ? i.value.trim() : Math.max(0, +i.value || 0)); return o; }).filter(r => r.name);
    const at = $('sqAt').value; const asOf = at ? new Date(at + ':00+03:00').toISOString() : nowIso();
    const w = $('sqW').value, m = $('sqM').value;
    const doc = clean({asOf, reviewers, wirs: w === '' ? null : +w, mirs: m === '' ? null : +m, by: myId, at: nowIso(), source: s ? s.source || 'typed' : 'typed'});
    const id = s ? s.id : 'sq' + Date.now().toString(36);
    try { await db.doc('summaries/' + id).set(doc); if (db.flush) await db.flush(); hideModal(); sumSel = id; toast('Summary saved'); renderSection(); } catch (e) { toast('Not saved: ' + (e.message || e), 6000); }
  };
}

// ----- Requests -----
function renderRequestsShell(p) {
  p.innerHTML = '<div class="panel"><h2>Requests</h2><p class="muted">Type a villa number (e.g. 53) to see all its requests, or words such as “Internal Painting” to search every villa.</p>' +
    '<div class="row"><input class="in" id="rq" style="flex:1 1 220px" placeholder="Villa 53 or activity name" dir="auto"><select class="in" id="rSt"><option value="">All stages</option>' + M.STAGES.map(s => '<option value="' + s + '">' + esc(M.STAGE_TITLE[s]) + '</option>').join('') + '</select>' +
    '<select class="in" id="rF"><option value="">Any status</option><option value="OPEN">Open</option><option value="CLOSED">Closed</option><option value="APPROVED">Approved</option><option value="APPROVED_AS_NOTED">Approved as Noted</option><option value="REJ">Rejected / Revise</option><option value="OVERDUE">Overdue</option></select></div><div id="rOut"></div></div>';
  $('rq').oninput = renderRequests; $('rSt').onchange = renderRequests; $('rF').onchange = renderRequests;
}
function reqPass(r) {
  const f = $('rF').value; if (!f) return true;
  if (f === 'OPEN') return r.s === 'OPEN' || r.s === 'UNMAPPED'; if (f === 'CLOSED') return r.s === 'CLOSED';
  if (f === 'REJ') return r.r === 'REJECTED' || r.r === 'REVISE_AND_RESUBMIT';
  if (f === 'OVERDUE') { const a = M.aging(r, todayLocal()); return !!(a && a.overdue); }
  return r.r === f;
}
function renderRequests() {
  const out = $('rOut'); if (!out) return; const q = $('rq').value.trim(); const sts = $('rSt').value ? [$('rSt').value] : M.STAGES;
  if (!docs.size) { out.innerHTML = '<p class="muted">No requests imported yet. Use Import file.</p>'; return; }
  const n = q ? M.normalizeSearch(q) : null;
  if (n) {
    const d = docs.get(n) || {}; let html = '';
    for (const st of sts) {
      const all = (d.rq && d.rq[st]) || []; const latest = M.latest(all); const rs = latest.filter(reqPass);
      const cnt = f => latest.filter(f).length; const today = todayLocal();
      html += '<h3 style="margin-top:12px">' + esc(M.STAGE_TITLE[st]) + ' <span class="tag t-' + stateOf(n, st).state + '">' + esc(M.STATE_TITLE[stateOf(n, st).state]) + '</span></h3>' +
        '<div class="kpis">' + [['Submitted', latest.length], ['Open', cnt(r => r.s === 'OPEN' || r.s === 'UNMAPPED')], ['Closed', cnt(r => r.s === 'CLOSED')], ['Approved', cnt(r => r.r === 'APPROVED')], ['Approved as Noted', cnt(r => r.r === 'APPROVED_AS_NOTED')], ['Rejected / Revise', cnt(r => r.r === 'REJECTED' || r.r === 'REVISE_AND_RESUBMIT')], ['Pending response', cnt(r => r.r === 'PENDING' || (r.s === 'OPEN' && r.r === 'NONE'))], ['Overdue', cnt(r => { const a = M.aging(r, today); return !!(a && a.overdue); })], ['Submittals requests approved', preOf(n).closed + ' / 28']].map(([l, v]) => '<div class="kpi"><b>' + v + '</b><span class="muted">' + l + '</span></div>').join('') + '</div>' +
        (rs.length ? '<div class="scroll"><table><thead><tr><th>No.</th><th>Title</th><th>Status</th><th>Response</th><th>Ball in Court</th><th>Due / sent</th></tr></thead><tbody>' + rs.map(reqRow).join('') + '</tbody></table></div>' : '<p class="muted">No matching requests.</p>');
    }
    out.innerHTML = '<p>Villa <b>' + n + '</b> · Block ' + M.pad2(M.blockOf(n)) + ' <button class="btn" id="rLoc">Show on layout</button></p>' + html + '<p class="muted">The full Pre-Snag checklist for this villa is in its villa card.</p>';
    $('rLoc').onclick = () => { locate(n); openSheet(n); };
    return;
  }
  if (q.length < 2) { out.innerHTML = '<p class="muted">Type at least 2 characters.</p>'; return; }
  const ql = q.toLowerCase(); const hits = []; const seen = new Set();
  for (const d of docs.values()) for (const st of sts) for (const r of M.latest((d.rq && d.rq[st]) || [])) {
    if (!reqPass(r)) continue;
    const hay = ((r.t || '') + ' ' + (r.act || '') + ' ' + (r.no || '') + ' ' + (r.bic || '') + ' ' + (r.con || '')).toLowerCase();
    if (hay.includes(ql)) { hits.push({n: d.n, st, r}); seen.add(d.n); }
  }
  hits.sort((a, b) => a.n - b.n);
  out.innerHTML = '<p><b>' + hits.length + '</b> request link(s) in <b>' + seen.size + '</b> villa(s). <button class="btn" id="rShow">Highlight on layout</button></p>' +
    '<div class="scroll"><table><thead><tr><th>Villa</th><th>Stage</th><th>No.</th><th>Title</th><th>Status</th><th>Response</th><th>Ball in Court</th></tr></thead><tbody>' +
    hits.slice(0, 500).map(h => '<tr><td><a href="#" data-v="' + h.n + '">' + h.n + '</a></td><td>' + esc(M.STAGE_TITLE[h.st]) + '</td><td>' + esc(h.r.no || '') + '</td><td>' + esc(h.r.t || h.r.act || '') + '</td><td>' + esc(h.r.rs || '') + '</td><td>' + esc(h.r.rr || '') + '</td><td>' + esc(h.r.bic || '') + '</td></tr>').join('') + '</tbody></table></div>' + (hits.length > 500 ? '<p class="muted">First 500 shown.</p>' : '');
  $('rShow').onclick = () => { filter = {set: seen, label: 'matching “' + q + '”'}; renderStats(); draw(); $('fig').scrollIntoView({behavior: 'smooth'}); };
  out.querySelectorAll('[data-v]').forEach(a => a.onclick = e => { e.preventDefault(); const v = +a.dataset.v; locate(v); openSheet(v); });
}

// ----- Blocks -----
function renderBlocks(p) {
  p.innerHTML = '<div class="panel"><h2>Block overview</h2><p class="muted">Completion per block and stage. Tap a block to zoom the drawing to it.</p><div class="blocks">' + M.BLOCKS.map((r, i) => {
    const b = i + 1, vs = M.villasOfBlock(b);
    return '<button class="bc" data-b="' + b + '"><h3>Block ' + M.pad2(b) + '</h3><div class="muted" style="font-size:12.5px">Villas ' + r[0] + '–' + r[1] + ' · ' + vs.length + ' villas</div>' + M.STAGES.map(st => {
      const s = M.stats(n => stateOf(n, st), vs);
      return '<div class="mini"><span>' + esc(M.STAGE_TITLE[st]) + '</span><div class="track"><i style="width:' + (s.completed / s.total * 100) + '%;background:' + STAGE_DONE[st] + '"></i><i style="width:' + (s.pending / s.total * 100) + '%;background:var(--pend)"></i></div><span>' + Math.round(s.pct) + '%</span></div>';
    }).join('') + '</button>';
  }).join('') + '</div></div>';
  p.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { focusBlock(+b.dataset.b); $('fig').scrollIntoView({behavior: 'smooth'}); });
}

// ----- Reports -----
function summaryText() {
  const lines = ['*SAMAA Engineering Consultation — Nesaj Sadayem progress*', 'Nesaj Sadayem | ' + fmtD(todayLocal()), 'Data as of: ' + (meta.lastUpdate ? fmtDT(meta.lastUpdate.at) : 'no data imported'), ''];
  for (const st of M.STAGES) { const s = M.stats(n => stateOf(n, st), ALL); lines.push('*' + M.STAGE_TITLE[st] + '*: ✅ ' + s.completed + ' | 🟠 ' + s.pending + ' | ⬜ ' + s.notSubmitted + ' of 352 (' + s.pct.toFixed(1) + '%)'); }
  const pend = ALL.filter(n => stateOf(n, stage).state === 'PENDING');
  if (pend.length) { lines.push(''); lines.push('Pending ' + M.STAGE_TITLE[stage] + ' inspections: ' + M.ranges(pend)); }
  lines.push(''); lines.push('✅ Completed & closed | 🟠 Pending inspection | ⬜ No request');
  return lines.join('\n');
}
function renderReports(p) {
  p.innerHTML = '<div class="panel"><h2>WhatsApp summary</h2><pre class="code" id="waTxt" dir="auto"></pre><div class="row"><button class="btn pri" id="waCopy">Copy summary</button></div></div>' +
    '<div class="panel exp"><h2>Exports</h2><p class="muted">Files include the project name, report date and the latest data date.</p><div class="row">' +
    '<button class="btn pri" id="xHtml">Share file (opens without login)</button><button class="btn" id="xPng">Layout image (' + esc(M.STAGE_TITLE[stage]) + ')</button><button class="btn" id="xXlsx">Excel workbook</button><button class="btn" id="xCsv">Villa status CSV</button><button class="btn" id="xJson">Backup (JSON)</button></div>' +
    '<p class="muted" id="dlNote"></p><h3>Restore from backup</h3><p class="muted">Choose a backup JSON in Import file. You will see a preview before anything is replaced.</p></div>';
  $('waTxt').textContent = summaryText();
  $('waCopy').onclick = () => copy(summaryText());
  $('xCsv').onclick = () => saveFile('SAMAA_Villa_Status_' + todayLocal() + '.csv', new Blob(['﻿' + toCsv(statusRows())], {type: 'text/csv'}), toCsv(statusRows()));
  $('xXlsx').onclick = () => { if (!window.XLSX) return toast('Excel writer did not load'); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows()), 'Summary'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(statusRows()), 'Villa status'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(requestRows()), 'Requests'); const a = XLSX.write(wb, {type: 'array', bookType: 'xlsx'}); saveFile('SAMAA_Progress_' + todayLocal() + '.xlsx', new Blob([a], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})); };
  $('xJson').onclick = () => { const j = JSON.stringify({format: 'mka-sync-1', exportedAt: nowIso(), project: 'Nesaj Sadayem', meta, villas: [...docs.values()]}); saveFile('SAMAA_Backup_' + todayLocal() + '.json', new Blob([j], {type: 'application/json'})); };
  $('xPng').onclick = exportPng; $('xHtml').onclick = exportStandalone;
  if (!downloads && !gh && window.claude) $('dlNote').textContent = 'File downloads are not available in this view; the summary can still be copied.';
}
async function saveFile(name, blob, fallbackText) {
  if (!downloads && (gh || !window.claude)) {
    // Ordinary browser (own website): a normal download.
    try { const url = URL.createObjectURL(blob instanceof Blob ? blob : new Blob([blob])); const el = document.createElement('a'); el.href = url; el.download = name; document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); toast('Downloaded: ' + name); } catch (e) { toast('Download not completed: ' + (e.message || e)); }
    return;
  }
  if (!downloads) { if (fallbackText) copy(fallbackText); else toast('Downloads are not available in this view'); return; }
  try { await downloads.save({filename: name, data: blob}); } catch (e) { toast('Download not completed: ' + (e.message || e)); }
}
const toCsv = rows => rows.map(r => r.map(v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
function statusRows() { return [['Villa', 'Block', 'Type (drawing)'].concat(M.STAGES.map(s => M.STAGE_TITLE[s])).concat(['Last update'])].concat(ALL.map(n => [n, M.pad2(M.blockOf(n)), (villaGeo.get(n) || {v: {}}).v.type || ''].concat(M.STAGES.map(s => M.STATE_TITLE[stateOf(n, s).state])).concat([docs.get(n) ? fmtDT(docs.get(n).at) : '']))); }
function summaryRows() { const r = [['SAMAA Engineering Consultation — Nesaj Sadayem (main contractor: BCC)'], ['Report date', todayLocal()], ['Latest data', meta.lastUpdate ? meta.lastUpdate.at : 'none'], [], ['Stage', 'Completed', 'Pending', 'Not submitted', 'Total', '%']]; for (const st of M.STAGES) { const s = M.stats(n => stateOf(n, st), ALL); r.push([M.STAGE_TITLE[st], s.completed, s.pending, s.notSubmitted, s.total, +s.pct.toFixed(1)]); } r.push([]); r.push(['Block'].concat(M.STAGES.map(s => M.STAGE_TITLE[s] + ' %'))); for (let b = 1; b <= 22; b++) r.push(['Block ' + M.pad2(b)].concat(M.STAGES.map(st => +M.stats(n => stateOf(n, st), M.villasOfBlock(b)).pct.toFixed(1)))); return r; }
function requestRows() { const r = [['Villa', 'Stage', 'Procore ID', 'Number', 'Rev', 'Title', 'Activity', 'Status', 'Response', 'Ball in Court', 'Submitted', 'Due', 'Closed', 'Comments']]; for (const d of [...docs.values()].sort((a, b) => a.n - b.n)) for (const st of M.STAGES) for (const q of ((d.rq && d.rq[st]) || [])) r.push([d.n, M.STAGE_TITLE[st], q.id || '', q.no || '', q.rev || '', q.t || '', q.act || '', q.rs || '', q.rr || '', q.bic || '', q.sd || '', q.dd || '', q.cd || '', q.cm || '']); return r; }
function exportPng() {
  const fr = frameRect(); const w = 3600, scale = (w - 120) / (fr[2] - fr[0]), top = 150, h = Math.round((fr[3] - fr[1]) * scale) + top + 60;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  drawScene(x, {s: scale, x: 60 - fr[0] * scale, y: top - fr[1] * scale}, w, h, 1, {labelScale: 1.1});
  x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, w, top - 10);
  const s = M.stats(n => stateOf(n), ALL);
  x.fillStyle = '#1F2A24'; x.font = '700 44px Inter, sans-serif'; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  x.fillText('Nesaj Sadayem — ' + M.STAGE_TITLE[stage] + ' progress · SAMAA Engineering Consultation · Main contractor BCC', 60, 64);
  x.font = '400 26px Inter, sans-serif'; x.fillStyle = '#475569';
  x.fillText(fmtD(todayLocal()) + ' · data ' + (meta.lastUpdate ? fmtDT(meta.lastUpdate.at) : 'none imported') + ' · ' + s.completed + ' completed · ' + s.pending + ' pending · ' + s.notSubmitted + ' no request · ' + s.pct.toFixed(1) + '%', 60, 106);
  let lx = w - 900; x.font = '500 26px Inter, sans-serif';
  for (const [k, t] of [['COMPLETED', 'Completed'], ['PENDING', 'Pending'], ['NOT_SUBMITTED', 'No request']]) { x.fillStyle = colOf(k); x.fillRect(lx, 80, 30, 26); x.strokeStyle = '#1F2933'; x.lineWidth = 2; x.strokeRect(lx, 80, 30, 26); x.fillStyle = '#17263B'; x.fillText(t, lx + 40, 102); lx += x.measureText(t).width + 90; }
  c.toBlob(b => saveFile('SAMAA_Layout_' + M.STAGE_TITLE[stage] + '_' + todayLocal() + '.png', b), 'image/png');
}
async function toDataUrl(url) { const b = await (await fetch(url)).blob(); return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); }); }
/** Page sources: the files of the artifact, or the copy carried inside a public live copy. */
async function pageSources() {
  if (window.__SRC) return window.__SRC;
  const txt = async f => { const r = await fetch(f, {cache: 'no-store'}); if (!r.ok) throw new Error(f + ' ' + r.status); return r.text(); };
  const [index, logic, app, fast, logo1, logo2] = await Promise.all([txt('index.html'), txt('logic.js'), txt('app.js'), txt('fastxlsx.js'), toDataUrl('samaa.png'), toDataUrl('bcc.png')]);
  return {index, logic, app, fast, logo1, logo2};
}
const dataSig = () => { let m = ''; for (const d of docs.values()) if (d.at && d.at > m) m = d.at; return docs.size + '|' + m + '|' + ((meta.lastUpdate && meta.lastUpdate.at) || '') + '|' + JSON.stringify(meta.rules || {}); };
/** One self-contained HTML page with today's data. live = the public live copy (keeps editing for the owner). */
async function buildPage(live) {
  const src = await pageSources();
  const safe = code => code.replace(/<\/script/gi, '<\\/script');
  const js = o => JSON.stringify(o).replace(/</g, '\\u003c');
  const bg = {w: RAW.bg.w, h: RAW.bg.h, scale: RAW.bg.scale, rotation: RAW.bg.rotation, groups: {}};
  for (const [k, g] of Object.entries(RAW.bg.groups)) if (k !== 'cars') bg.groups[k] = g;
  const snap = {madeAt: nowIso(), sig: dataSig(), villas: layout, blocks: RAW.blocks, land: RAW.land, bg, docs: [...docs.values()], meta, history: history.slice(0, 20), summaries: summaries.slice(0, 10)};
  let page = src.index;
  if (!live) page = page.replace(/<script src="https:\/\/cdnjs[^"]*"><\/script>/, '');
  page = page.replace(/<script src="(config|ghdb)\.js(\?v=\w+)?"><\/script>/g, '');
  page = page.replace('src="samaa.png"', () => 'src="' + src.logo1 + '"').replace('src="bcc.png"', () => 'src="' + src.logo2 + '"')
    .replace(/<script src="fastxlsx\.js(\?v=\w+)?"><\/script>/, () => live ? '<script>' + safe(src.fast) + '<\/script>' : '')
    .replace(/<script src="logic\.js(\?v=\w+)?"><\/script>/, () => '<script>' + safe(src.logic) + '<\/script>')
    .replace(/<script src="app\.js(\?v=\w+)?"><\/script>/, () => '<script>' + (live ? 'window.__LIVE_COPY = true; window.__SRC = ' + js(src) + ';' : '') + 'window.__SNAPSHOT = ' + js(snap) + ';<\/script><script>' + safe(src.app) + '<\/script>');
  if (!live) page = page.replace('<title>SAMAA Consultant Pro</title>', '<title>Nesaj Sadayem progress — ' + fmtD(todayLocal()) + '</title>');
  return page;
}
/** The same page as one HTML file anyone can open (no login, works offline): read-only snapshot of the current data. */
async function exportStandalone() {
  if (!RAW || !layout) return toast('The drawing is still loading');
  try { toast('Preparing the file…'); const page = await buildPage(false); await saveFile('Nesaj_Sadayem_progress_' + todayLocal() + '.html', new Blob([page], {type: 'text/html'})); }
  catch (e) { toast('Could not make the file: ' + (e.message || e)); }
}

// ---------------- public live link: every save republishes the page with the data inside, so it opens without sign-in ----------------
let artCap = null, pubTimer = null, publishing = false;
const pubFresh = () => !!(SNAP0 && SNAP0.sig === dataSig());
function renderPubBar() {
  const el = $('pubbar'); if (!el) return;
  if (!canWrite || !artCap || !LIVE_DB || !RAW) { el.classList.add('hidden'); return; }
  if (publishing) { el.innerHTML = '<span>Updating the public link…</span>'; el.classList.remove('hidden'); return; }
  if (pubFresh() || pubTimer) { el.classList.add('hidden'); return; }
  el.innerHTML = '<span>The public link' + (SNAP0 ? ' shows data from ' + esc(fmtDT(SNAP0.madeAt)) : ' has no data yet') + '.</span><button class="btn pri" id="pubGo">Update public link</button>';
  el.classList.remove('hidden'); $('pubGo').onclick = () => publishNow();
}
function schedulePublish() { if (!artCap || !canWrite) return; clearTimeout(pubTimer); pubTimer = setTimeout(publishNow, 6000); setSync('on', 'Saved · public link updates in a few seconds'); renderPubBar(); }
async function publishNow() {
  clearTimeout(pubTimer); pubTimer = null;
  if (!artCap || !canWrite || !RAW || !LIVE_DB) return;
  const busy = !$('modal').classList.contains('hidden') || (ckDraft && ckDraft.n === selected && $('ckSave') && !$('ckSave').disabled) || (imp && curSec === 'import') || document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.value;
  if (busy) { pubTimer = setTimeout(publishNow, 8000); return; }
  publishing = true; renderPubBar();
  try {
    try { sessionStorage.setItem('mka.resume', JSON.stringify({sel: selected, view: {s: view.s, x: view.x, y: view.y}, scroll: window.scrollY, block: blockFocus})); } catch (e) {}
    const page = await buildPage(true);
    await artCap.publish(page);
  } catch (e) { const m = String(e && (e.code || e.message) || e); if (!/conflict/i.test(m)) toast('Public link not updated: ' + m, 6000); }
  publishing = false; renderPubBar();
}

function restorePreview(j, name) {
  const vs = (j.villas || []).filter(v => v && Number.isInteger(v.n) && v.n >= 1 && v.n <= 352);
  $('iBody').innerHTML = '<div class="warn"><b>' + esc(name) + '</b>: backup from ' + esc(fmtDT(j.exportedAt)) + ' with ' + vs.length + ' villa record(s). Restoring replaces those villa records (current: ' + docs.size + '). This is recorded in History and can be undone.</div><div class="row"><button class="btn pri" id="rsYes">Restore ' + vs.length + ' records</button></div>';
  $('rsYes').onclick = async () => { try { await freshDocs(); } catch (e) { return toast(e.message, 6000); } const ch = new Map(vs.map(v => [v.n, clean(v)])); await saveBatch(ch, {kind: 'restore', label: 'Restore ' + name}); };
}

// ----- History & settings -----
function renderHistory(p) {
  const r = meta.rules || {};
  p.innerHTML = '<div class="panel"><h2>Import and update history</h2>' + (history.length ? '<div class="scroll"><table><thead><tr><th>When</th><th>What</th><th>Villas</th><th>Details</th><th></th></tr></thead><tbody>' + history.map(h => '<tr><td>' + esc(fmtDT(h.at)) + '</td><td>' + esc(h.label || h.kind) + (h.note ? '<div class="muted">' + esc(h.note) + '</div>' : '') + '</td><td>' + esc(M.ranges(h.villas || [])) + '</td><td class="muted">' + esc(h.counts ? Object.entries(h.counts).map(([k, v]) => v && typeof v === 'object' ? k + ': ' + v.requests + ' requests (' + v.new + ' new, ' + v.updated + ' updated' + (v.needDecision ? ', ' + v.needDecision + ' need a decision' : '') + ')' : k + ' ' + v).join(' · ') : (h.commands || []).map(c => M.STAGE_TITLE[c.stage] + ' ' + (c.state ? M.STATE_TITLE[c.state] : 'manual removed') + ': ' + c.villas).join('; ')) + (h.changes && Object.keys(h.changes).length ? '<div><a href="#" data-chg="' + esc(h.id) + '">' + esc(Object.values(h.changes).map(c => '✅ ' + c.approved.length + ' · 🔁 ' + c.returned.length + ' · 🆕 ' + c.newReq.length).join(' | ')) + ' — what changed</a></div>' : '') + '</td><td>' + (h.undone ? '<span class="muted">Undone</span>' : canWrite ? '<button class="btn" data-undo="' + esc(h.id) + '">Undo</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>' : '<p class="muted">No updates yet.</p>') + '</div>' +
    '<div class="panel"><h2>Colour rules</h2><p class="muted">Shared by everyone who opens this page.</p>' +
    '<label class="row"><input type="checkbox" id="rAN"' + (r.approvedAsNotedIsComplete !== false ? ' checked' : '') + '> A closed request answered “Approved as Noted” counts as green</label>' +
    '<label class="row"><input type="checkbox" id="rNR"' + (r.closedWithoutResponseIsComplete !== false ? ' checked' : '') + '> A closed request with no recorded response counts as green</label>' +
    '<p class="muted">Always: an open request is orange; a request closed as Rejected or Revise &amp; Resubmit leaves the villa white with a note until a new revision is closed; unknown status words are never guessed.</p>' +
    '<h3>Saved status words</h3><p class="muted">' + esc(Object.entries(Object.assign({}, meta.statusMap)).map(([k, v]) => '“' + k + '” = ' + v).concat(Object.entries(Object.assign({}, meta.responseMap)).map(([k, v]) => '“' + k + '” = ' + v)).join(' · ') || 'Only the built-in words (Open, Closed, Approved, Approved as Noted, Rejected, …).') + '</p></div>';
  p.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => undoBatch(b.dataset.undo));
  p.querySelectorAll('[data-chg]').forEach(b => b.onclick = e => { e.preventDefault(); const h = history.find(x => x.id === b.dataset.chg); if (h) showChanges(h.changes, h.fileDate); });
  const saveRules = async () => { if (!db) return toast('Needs the shared database'); const rules = {approvedAsNotedIsComplete: $('rAN').checked, closedWithoutResponseIsComplete: $('rNR').checked}; try { await db.doc('meta/project').set(clean(Object.assign({}, meta, {rules}))); if (db.flush) await db.flush(); toast('Rules saved'); schedulePublish(); } catch (e) { toast(e.message || String(e)); } };
  $('rAN').onchange = saveRules; $('rNR').onchange = saveRules;
  if (!canWrite) { $('rAN').disabled = true; $('rNR').disabled = true; }
}

// ---------------- prepared import: a file sent to Claude is applied once, automatically ----------------
let bundle = null, bundleBusy = false, metaLoaded = false;
async function loadBundle() { try { const r = await fetch('pending_import.json', {cache: 'no-store'}); if (!r.ok) return; bundle = await r.json(); renderBundle(); } catch (e) { bundle = null; } }
async function renderBundle() {
  const el = $('bundle'); if (!el) return;
  if (!bundle || !db || !canWrite || !metaLoaded || (meta.appliedBundles || []).includes(bundle.id)) { el.classList.add('hidden'); return; }
  if (bundleBusy) return; bundleBusy = true;
  el.innerHTML = 'Applying <b>' + esc(bundle.title) + '</b>…'; el.classList.remove('hidden');
  try {
    const o = prepare(bundle.file, {[bundle.sheet]: [bundle.headers].concat(bundle.rows)}, bundle.fileDate);
    o.bundleId = bundle.id; if (bundle.overrides) o.ovr = Object.assign({}, bundle.overrides);
    const ok = await applyImport(o, true);
    if (ok) { el.classList.add('hidden'); toast('Updated from ' + bundle.file + ' — see History to review or undo', 6000); }
    else { el.innerHTML = 'Could not apply ' + esc(bundle.title) + ' automatically. <button class="btn pri" id="bGo">Open it</button>'; $('bGo').onclick = () => { switchSec('import'); imp = o; renderSection(); }; }
  } catch (e) { el.innerHTML = 'Could not apply ' + esc(bundle.title) + ': ' + esc(e.message || e); }
  bundleBusy = false;
}

// ---------------- access: owners and editors change data, everyone else only views ----------------
function applyAccess() {
  document.body.classList.toggle('readonly', !canWrite);
  $('roBadge').classList.toggle('hidden', canWrite);
  if (!canWrite) { selectMode = false; selection.clear(); $('bSel').setAttribute('aria-pressed', 'false'); renderSelBar(); if (curSec === 'import' || curSec === 'history') curSec = 'requests'; }
  $('cmd').placeholder = canWrite ? 'Villa no. or update, e.g. Snagging done 48-55' : 'Villa no., e.g. 53';
  renderSecNav(); renderSection(); if (selected) renderSheet();
}

// ---------------- render all ----------------
function renderAll() { cache.clear(); applyStageColours(); renderTabs(); renderStats(); renderSelBar(); draw(); if (selected) renderSheet(); if (['blocks', 'reports', 'history'].includes(curSec)) renderSection(); else if (curSec === 'requests') renderRequests(); }
function dataChanged() {
  cache.clear(); renderTabs(); renderStats(); draw(); if (selected) renderSheet();
  if (curSec === 'blocks' || curSec === 'history') renderSection(); else if (curSec === 'requests') renderRequests(); else if (curSec === 'reports' && $('waTxt')) $('waTxt').textContent = summaryText();
  renderBundle();
  const lu = meta.lastUpdate; $('lastUpd').textContent = (SNAP && !LIVE_COPY ? 'Snapshot · data as of ' : 'updated ') + (lu ? fmtDT(lu.at) : 'none');
}

// ---------------- snapshot file support ----------------
const SNAP0 = window.__SNAPSHOT || null; let SNAP = SNAP0; let LIVE_DB = false; const LIVE_COPY = !!window.__LIVE_COPY;
function snapDb(S) {
  const wrap = o => ({id: o.id || ('v' + o.n), data: () => o});
  const q = list => ({orderBy: () => q(list), limit: () => q(list), get: async () => ({docs: list.map(wrap), metadata: {fromCache: false}}), onSnapshot: cb => { setTimeout(() => cb({docs: list.map(wrap), metadata: {fromCache: false}}), 0); return () => {}; }});
  return {collection: p => q(p === 'villas' ? S.docs : p === 'imports' ? S.history : p === 'summaries' ? (S.summaries || []) : []),
    doc: () => ({get: async () => ({exists: true, data: () => S.meta}), onSnapshot: cb => { setTimeout(() => cb({exists: true, data: () => S.meta, metadata: {fromCache: false}}), 0); return () => {}; }, set: async () => { throw new Error('Snapshot file: view only'); }})};
}
if (SNAP) document.body.classList.add('snap');

// ---------------- boot ----------------
applyStageColours(); renderTabs(); renderSecNav(); renderStats(); renderSection(); if (!SNAP0) loadBundle();
new ResizeObserver(resize).observe($('fig'));
(async () => {
  try {
    const get = f => fetch(f + (window.__DV ? '?v=' + window.__DV : '')).then(r => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); });
    const [vj, bj, kj, lj] = SNAP ? [SNAP.villas, SNAP.bg, SNAP.blocks, SNAP.land] : await Promise.all([get('villas.json'), get('bg.json'), get('blocks.json'), get('land.json').catch(() => null)]);
    buildGeometry(vj); buildBackground(bj); buildBlocks(kj); buildLand(lj); RAW = {bg: bj, blocks: kj, land: lj};
    { const d = vj.meta.northDeg || 0, r = d * Math.PI / 180; $('northArrow').setAttribute('transform', 'rotate(' + d + ' 24 24)'); $('northN').setAttribute('x', (24 + 18 * Math.sin(r)).toFixed(1)); $('northN').setAttribute('y', (24 - 18 * Math.cos(r)).toFixed(1)); }
    $('loadMsg').textContent = 'Pinch / scroll to zoom · tap a villa'; setTimeout(() => $('loadMsg').classList.add('hidden'), 5000);
    resize(); fit();
    try { const r = JSON.parse(sessionStorage.getItem('mka.resume') || 'null'); sessionStorage.removeItem('mka.resume');
      if (r) { if (r.block) { blockFocus = r.block; $('blockSel').value = r.block; } if (r.view) { view.s = clampS(r.view.s); view.x = r.view.x; view.y = r.view.y; clampView(); draw(); } if (r.sel) { selected = r.sel; setTimeout(() => openSheet(r.sel), 600); } if (r.scroll) setTimeout(() => window.scrollTo(0, r.scroll), 700); } } catch (e) {}
    renderPubBar();
  } catch (e) { $('loadMsg').textContent = 'Drawing failed to load: ' + e.message; }
})();
let unsubs = [];
function connect(dbx, label) {
  unsubs.forEach(u => { try { u(); } catch (e) {} }); unsubs = []; db = dbx;
  const to = setTimeout(() => setSync('', 'Waiting for shared data…'), 10000);
  unsubs.push(db.collection('villas').onSnapshot(snap => {
    clearTimeout(to); docs.clear();
    for (const d of snap.docs) { const v = d.data(); if (v && v.n) docs.set(v.n, v); }
    setSync('on', label || (snap.metadata && snap.metadata.fromCache ? 'Synced (cached)' : 'Live · synced')); dataChanged(); renderPubBar();
  }, err => setSync('err', 'Sync error: ' + (err && err.message || err))));
  unsubs.push(db.collection('summaries').onSnapshot(s => { summaries = s.docs.map(d => Object.assign({id: d.id}, d.data())).sort((x, y) => (y.asOf || '').localeCompare(x.asOf || '')); if (curSec === 'queue') renderSection(); }, () => {}));
  unsubs.push(db.doc('meta/project').onSnapshot(s => { meta = s.exists ? s.data() : {}; metaLoaded = !(s.metadata && s.metadata.fromCache); dataChanged(); renderPubBar(); }, () => {}));
  unsubs.push(db.collection('imports').orderBy('at', 'desc').limit(40).onSnapshot(s => { history = s.docs.map(d => Object.assign({id: d.id}, d.data())); if (curSec === 'history') renderSection(); }, () => {}));
}
const useCap = name => window.claude && window.claude.use ? window.claude.use(name) : Promise.resolve(null);
// ---------------- own website (GitHub Pages): data in the site's repository, editor signs in with a key ----------------
let gh = null;
function renderEditorLink() {
  const el = $('edLink'); if (!el || !gh) return; el.classList.remove('hidden');
  el.textContent = gh.auth.signedIn() ? (canWrite ? 'Editor · sign out' : 'Editor key not accepted · sign in again') : 'Editor sign-in';
  el.onclick = e => { e.preventDefault();
    if (gh.auth.signedIn() && canWrite) { gh.auth.signOut(); canWrite = false; applyAccess(); renderEditorLink(); toast('Signed out — view only'); return; }
    showModal('<h2>Editor sign-in</h2><p class="muted">Paste your editor key. It stays on this device only. Everyone else can only view.</p><input class="in" id="edKey" type="password" autocomplete="off" style="width:100%" placeholder="Editor key"><div id="edErr"></div><div class="row"><button class="btn pri" id="edGo">Sign in</button><button class="btn" data-close>Cancel</button></div>');
    $('edGo').onclick = async () => { $('edGo').disabled = true; try { await gh.auth.signIn($('edKey').value); canWrite = true; try { myId = await gh.user.id(); } catch (x) {} hideModal(); applyAccess(); renderEditorLink(); toast('Signed in — you can edit'); } catch (err) { $('edErr').innerHTML = '<div class="err">' + esc(err.message || err) + '</div>'; $('edGo').disabled = false; } };
  };
}
async function bootHosted() {
  gh = GhDb.create(Object.assign({onError: e => toast('Not saved: ' + (e.message || e), 8000)}, window.GH_CFG));
  userCap = gh.user; downloads = null; artCap = null; SNAP = null; LIVE_DB = true; document.body.classList.remove('snap');
  if (gh.auth.signedIn()) await gh.auth.verify();
  canWrite = await gh.user.canEdit(); try { myId = await gh.user.id(); } catch (e) {}
  applyAccess(); renderEditorLink(); setSync('', 'Connecting…');
  connect(gh.db, null);
}
(async () => {
  try {
    if (window.GH_CFG && window.GhDb) { await bootHosted(); return; }
    if (SNAP) {
      // Snapshot data shows at once (also for people who are not signed in).
      userCap = null; canWrite = false; applyAccess();
      connect(snapDb(SNAP), LIVE_COPY ? 'Live link · updated ' + fmtDT(SNAP.madeAt) : 'Snapshot ' + fmtDT(SNAP.madeAt));
      if (!LIVE_COPY) return;
    }
    const realDb = await useCap('db');
    if (!realDb) { if (!SNAP) setSync('err', 'Not connected — view only'); return; }
    userCap = await useCap('user'); downloads = await useCap('downloads'); artCap = await useCap('artifact');
    if (userCap) {
      try { myId = await userCap.id(); } catch (e) { myId = null; }
      try { canWrite = !!(await userCap.isOwner()) || !!(await userCap.canEdit()); } catch (e) { canWrite = false; }
    }
    // Signed in: switch to the shared database for live editing.
    SNAP = null; LIVE_DB = true; document.body.classList.remove('snap');
    applyAccess(); connect(realDb);
  } catch (e) { if (!SNAP) setSync('err', 'Not connected: ' + (e.message || e)); }
})();
}
