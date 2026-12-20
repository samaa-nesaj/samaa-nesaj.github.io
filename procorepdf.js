/* Procore "Submittals by Location" PDF -> open records + reviewer summary.
   Works in the browser (window.ProcorePdf) and in node (module.exports). */
(function (g) {
  'use strict';
  const STAT = /^(Open|Closed|Draft|Void|Distributed)$/;
  const COLMAP = [
    ['bicco', /^ball in court company$/], ['bic', /^ball in court$/], ['status', /^status$/], ['spec', /^spec section$/],
    ['num', /^submittal number$/], ['rev', /^rev\.?$/], ['title', /^title$/], ['type', /^type$/], ['desc', /^description$/],
    ['wf', /^workflow step$/], ['apr', /^approvers$/], ['resp', /^response$/], ['disc', /^discipline$/], ['act', /^activity$/],
    ['ready', /^ready for inspection on$/], ['recv', /^received from$/], ['mgr', /^submittal manager$/]
  ];

  function pageItems(tc, H) {
    const out = [];
    for (const it of tc.items) {
      const s = (it.str || '').replace(/\s+/g, ' ').trim(); if (!s) continue;
      const h = it.height || Math.abs(it.transform[3]) || 4;
      out.push({s, x: it.transform[4], w: it.width || 0, b: it.transform[5], h, y: H - it.transform[5]}); // y = baseline from the top
    }
    return out;
  }

  // Lines and cell boxes from the drawing operators (in page coordinates, y up)
  function shapes(pdfjs, ol) {
    const O = pdfjs.OPS, out = []; let m = [1, 0, 0, 1, 0, 0]; const stack = [];
    const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
    const tp = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    for (let i = 0; i < ol.fnArray.length; i++) {
      const f = ol.fnArray[i], a = ol.argsArray[i];
      if (f === O.save) stack.push(m.slice());
      else if (f === O.restore) m = stack.pop() || [1, 0, 0, 1, 0, 0];
      else if (f === O.transform) m = mul(m, a);
      else if (f === O.constructPath) {
        const ops = a[0], c = a[1]; let k = 0, pts = [];
        const flush = () => { if (pts.length > 1) { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); out.push({x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys)}); } pts = []; };
        for (const op of ops) {
          if (op === O.rectangle) { flush(); const x = c[k++], y = c[k++], w = c[k++], h = c[k++]; pts = [tp(x, y), tp(x + w, y + h)]; flush(); }
          else if (op === O.moveTo) { flush(); pts.push(tp(c[k++], c[k++])); }
          else if (op === O.lineTo) pts.push(tp(c[k++], c[k++]));
          else if (op === O.curveTo) { k += 4; pts.push(tp(c[k++], c[k++])); }
          else if (op === O.curveTo2 || op === O.curveTo3) { k += 2; pts.push(tp(c[k++], c[k++])); }
        }
        flush();
      }
    }
    return out;
  }

  async function parse(pdfjs, data, onProgress) {
    const doc = await pdfjs.getDocument({data, verbosity: 0}).promise;
    const recs = []; let printed = null, last = null;
    for (let pn = 1; pn <= doc.numPages; pn++) {
      const page = await doc.getPage(pn);
      const items = pageItems(await page.getTextContent(), 0).map(i => Object.assign(i, {cy: i.b + i.h * 0.35, cx: i.x + Math.min(i.w, 6) / 2}));
      if (!printed) { const t = items.map(i => i.s).join(' '); const mm = t.match(/Printed on\s+\w{3}\s+(\d{1,2})\s+(\w{3})\s+(\d{4})\s+at\s+(\d{1,2}):(\d{2})\s*([+-]\d{2})?/); if (mm) printed = mm; }
      const sh = shapes(pdfjs, await page.getOperatorList());
      const rules = sh.filter(r => r.y1 - r.y0 < 1.6 && r.x1 - r.x0 > 300).map(r => (r.y0 + r.y1) / 2).sort((a, b) => b - a);
      // header rows: many boxes of the same height on one line
      const boxes = sh.filter(r => r.y1 - r.y0 > 8 && r.y1 - r.y0 < 40 && r.x1 - r.x0 < 120 && r.x1 - r.x0 > 4);
      const groups = [];
      for (const r of boxes) { const g = groups.find(g => Math.abs(g.y0 - r.y0) < 1 && Math.abs(g.y1 - r.y1) < 1); if (g) g.cells.push(r); else groups.push({y0: r.y0, y1: r.y1, cells: [r]}); }
      const headers = groups.filter(g => g.cells.length >= 8).map(g => {
        const cells = g.cells.sort((a, b) => a.x0 - b.x0).map(c => {
          const label = items.filter(i => i.cx >= c.x0 && i.cx <= c.x1 && i.cy >= g.y0 && i.cy <= g.y1).sort((a, b) => b.b - a.b || a.x - b.x).map(i => i.s).join(' ').toLowerCase().replace(/\s+/g, ' ');
          const mm = COLMAP.find(([, re]) => re.test(label)); return {x0: c.x0, x1: c.x1, key: mm ? mm[0] : label};
        });
        return {y0: g.y0, y1: g.y1, cells};
      }).filter(h => h.cells.some(c => c.key === 'status')).sort((a, b) => b.y0 - a.y0);
      headers.forEach((h, k) => {
        const floor = k + 1 < headers.length ? headers[k + 1].y1 + 12 : -1e9; // section title sits above the next header
        const bounds = [h.y0].concat(rules.filter(y => y < h.y0 - 1 && y > floor));
        const ends = bounds.concat([Math.max(floor, Math.min(...bounds) - 400)]);
        const colOf = x => h.cells.find(c => x >= c.x0 - 0.5 && x < c.x1 + 0.5);
        for (let n = 0; n + 1 < ends.length; n++) {
          const hi = ends[n], lo = ends[n + 1];
          const its = items.filter(i => i.cy < hi && i.cy > lo && i.h < 6).sort((a, b) => b.b - a.b || a.x - b.x);
          if (!its.length) continue;
          const st = its.find(i => { const c = colOf(i.cx); return c && c.key === 'status' && STAT.test(i.s); });
          let r;
          if (st) { r = {status: st.s, page: pn, cells: {}}; recs.push(r); last = r; }
          else if (n === 0 && k === 0 && last) r = last; // record cut by the page break
          else continue;
          for (const i of its) {
            if (i === st) continue; const c = colOf(i.cx); if (!c || c.key === 'status') continue;
            r.cells[c.key] = r.cells[c.key] ? r.cells[c.key] + ' ' + i.s : i.s;
          }
        }
      });
      if (onProgress) onProgress(pn, doc.numPages);
    }
    let asOf = null;
    if (printed) {
      const mon = {Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11}[printed[2]];
      const tz = printed[6] ? +printed[6] : 3;
      asOf = new Date(Date.UTC(+printed[3], mon, +printed[1], +printed[4] - tz, +printed[5])).toISOString();
    }
    return {asOf, pages: doc.numPages, recs: recs.map(r => Object.assign({status: r.status, page: r.page}, r.cells))};
  }

  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  function reviewerOf(bic) {
    const m = clean(bic).match(/([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*)*?)\s*\(([^)]*)\)?/);
    if (m) return {name: m[1].trim(), company: m[2].trim()};
    return bic ? {name: clean(bic), company: ''} : null;
  }
  function category(r) {
    const type = clean(r.type), title = clean(r.title);
    if (/as-?\s?built/i.test(type)) return 'asbuilt';
    if (/snag/i.test(title)) return 'snag';
    if (/material inspection/i.test(type)) return 'mir';
    if (/inspection request/i.test(type)) return 'wir';
    return 'other';
  }
  // Count open records whose ball is with the consultant (SAMAA)
  function summarize(res, opts) {
    opts = opts || {};
    const company = opts.company || /SAMAA/i, out = new Map(), other = {}, firms = {};
    let wirs = 0, mirs = 0, open = 0;
    for (const r of res.recs) {
      if (r.status !== 'Open') continue; open++;
      const who = reviewerOf(r.bic); if (!who) continue;
      const cat = category(r);
      if (!company.test(who.company)) {
        const k = who.company || '?'; other[k] = (other[k] || 0) + 1;
        const f = firms[k] || (firms[k] = {snags: 0, requests: 0, asbuilt: 0, other: 0});
        if (cat === 'snag') f.snags++; else if (cat === 'asbuilt') f.asbuilt++; else if (cat === 'wir' || cat === 'mir') f.requests++; else f.other++;
        continue;
      }
      const o = out.get(who.name) || {name: who.name, snags: 0, requests: 0, asbuilt: 0, other: 0};
      if (cat === 'snag') o.snags++; else if (cat === 'asbuilt') o.asbuilt++; else if (cat === 'wir') { o.requests++; wirs++; } else if (cat === 'mir') { o.requests++; mirs++; } else o.other++;
      out.set(who.name, o);
    }
    return {asOf: res.asOf, open, wirs, mirs, reviewers: [...out.values()], elsewhere: other, firms};
  }
  const api = {parse, summarize, category, reviewerOf};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else g.ProcorePdf = api;
})(typeof window !== 'undefined' ? window : globalThis);
