/* Fast .xlsx reader: unzips with the browser's own DecompressionStream and reads cells
   straight from the sheet XML. Much lighter than a full Excel parser for big Procore logs.
   Returns {sheetName: [[cell strings]]}. Throws on anything unusual so the caller can fall back. */
(function (root) {
  const yieldNow = () => new Promise(r => setTimeout(r, 0));
  const td = new TextDecoder();
  async function inflate(data) {
    const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(s).text();
  }
  async function unzip(buf, want) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let e = buf.length - 22; const stop = Math.max(0, buf.length - 66000);
    while (e >= stop && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < stop) throw new Error('Not a zip file');
    const cnt = dv.getUint16(e + 10, true); let cd = dv.getUint32(e + 16, true);
    if (cnt === 0xffff || cd === 0xffffffff) throw new Error('zip64');
    const out = {};
    for (let i = 0; i < cnt; i++) {
      if (dv.getUint32(cd, true) !== 0x02014b50) throw new Error('Bad zip directory');
      const method = dv.getUint16(cd + 10, true), csize = dv.getUint32(cd + 20, true);
      const nlen = dv.getUint16(cd + 28, true), xlen = dv.getUint16(cd + 30, true), clen = dv.getUint16(cd + 32, true), off = dv.getUint32(cd + 42, true);
      const name = td.decode(buf.subarray(cd + 46, cd + 46 + nlen)); cd += 46 + nlen + xlen + clen;
      if (!want(name)) continue;
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      const data = buf.subarray(start, start + csize);
      if (method === 0) out[name] = td.decode(data); else if (method === 8) out[name] = await inflate(data); else throw new Error('Unsupported zip method');
    }
    return out;
  }
  const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
  const unesc = s => s.indexOf('&') < 0 && s.indexOf('_x') < 0 ? s : s
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, g) => g[0] === '#' ? String.fromCodePoint(g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : +g.slice(1)) : ENT[g.toLowerCase()])
    .replace(/_x000[dD]_/g, '').replace(/_x([0-9a-fA-F]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  const texts = xml => { let s = ''; const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g; let m; while ((m = re.exec(xml))) s += m[1]; return unesc(s); };
  function shared(xml) {
    const out = []; if (!xml) return out;
    const re = /<si>([\s\S]*?)<\/si>|<si\/>/g; let m;
    while ((m = re.exec(xml))) out.push(m[1] ? texts(m[1]) : '');
    return out;
  }
  const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
  function dateStyles(xml) {
    const custom = {}; let m;
    const nf = /<numFmt\s+[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g;
    while ((m = nf.exec(xml || ''))) { const f = m[2].replace(/\[[^\]]*\]|"[^"]*"|\\./g, ''); custom[m[1]] = /[dy]/i.test(f) || (/m/i.test(f) && /[dy]/i.test(f)); }
    const set = new Set(); const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml || '');
    if (xfs) { const re = /<xf\b([^>]*)/g; let i = 0; while ((m = re.exec(xfs[1]))) { const id = +((/numFmtId="(\d+)"/.exec(m[1]) || [])[1] || 0); if (BUILTIN_DATE.has(id) || custom[id]) set.add(i); i++; } }
    return set;
  }
  const colIdx = ref => { let n = 0; for (let i = 0; i < ref.length; i++) { const c = ref.charCodeAt(i); if (c < 65 || c > 90) break; n = n * 26 + c - 64; } return n - 1; };
  const serialDate = v => { const d = new Date(Math.round((v - 25569) * 86400000)); return isNaN(d) ? String(v) : d.toISOString().slice(0, 10); };
  async function sheet(xml, sst, dates, prog) {
    const rows = []; const re = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g; let m, k = 0;
    const cre = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    while ((m = re.exec(xml))) {
      const rn = /\sr="(\d+)"/.exec(m[1]); const ri = rn ? +rn[1] - 1 : rows.length;
      while (rows.length < ri) rows.push([]);
      const row = []; const body = m[2] || ''; cre.lastIndex = 0; let c, ci = 0;
      while ((c = cre.exec(body))) {
        const a = c[1]; const r = /\sr="([A-Z]+)/.exec(' ' + a); if (r) ci = colIdx(r[1]);
        const t = (/\st="(\w+)"/.exec(' ' + a) || [])[1]; const inner = c[2] || ''; let v = '';
        if (t === 'inlineStr') v = texts(inner);
        else { const vm = /<v>([\s\S]*?)<\/v>/.exec(inner); const raw = vm ? vm[1] : '';
          if (t === 's') v = sst[+raw] || ''; else if (t === 'str' || t === 'e') v = unesc(raw); else if (t === 'b') v = raw === '1' ? 'TRUE' : 'FALSE';
          else if (raw !== '') { const s = +((/\ss="(\d+)"/.exec(' ' + a) || [])[1] || 0); v = dates.has(s) ? serialDate(+raw) : String(+raw); } }
        while (row.length < ci) row.push(''); row[ci] = v; ci++;
      }
      rows.push(row);
      if (++k % 3000 === 0) { if (prog) prog(k); await yieldNow(); }
    }
    const w = rows.reduce((a, r) => Math.max(a, r.length), 0);
    for (const r of rows) while (r.length < w) r.push('');
    return rows;
  }
  async function read(buf, prog) {
    buf = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (typeof DecompressionStream === 'undefined') throw new Error('No DecompressionStream');
    const files = await unzip(buf, n => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/i.test(n));
    const wb = files['xl/workbook.xml']; if (!wb) throw new Error('No workbook');
    const rels = {}; let m; const rre = /<Relationship\b[^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/g;
    const relXml = files['xl/_rels/workbook.xml.rels'] || '';
    while ((m = rre.exec(relXml))) rels[m[1]] = m[2];
    const rre2 = /<Relationship\b[^>]*?Target="([^"]+)"[^>]*?Id="([^"]+)"/g; while ((m = rre2.exec(relXml))) rels[m[2]] = m[1];
    const sst = shared(files['xl/sharedStrings.xml']); const dates = dateStyles(files['xl/styles.xml']);
    const out = {}; const sre = /<sheet\b([^>]*)\/?>/g;
    while ((m = sre.exec(wb))) {
      const name = unesc((/name="([^"]*)"/.exec(m[1]) || [])[1] || 'Sheet'); const rid = (/r:id="([^"]+)"/.exec(m[1]) || /\bid="([^"]+)"/.exec(m[1]) || [])[1];
      let target = rels[rid]; if (!target) continue; target = target.replace(/^\/?(xl\/)?/, 'xl/');
      const xml = files[target]; if (xml == null) continue;
      out[name] = await sheet(xml, sst, dates, prog);
    }
    if (!Object.keys(out).length) throw new Error('No sheets read');
    return out;
  }
  root.FastXlsx = {read};
  if (typeof module !== 'undefined') module.exports = {read};
})(typeof window !== 'undefined' ? window : globalThis);
