/* MKA Consultant Pro — shared engineering logic (web). Mirrors the Android :core module. */
(function (root) {
  'use strict';
  const BLOCKS = [[1,12],[13,20],[21,42],[43,47],[48,55],[56,67],[68,81],[82,107],[108,143],[144,155],[156,175],
    [176,186],[187,237],[238,279],[280,294],[295,312],[313,316],[317,326],[327,333],[334,337],[338,347],[348,352]];
  const TYPE_TOTALS = {A:60, AM:122, B:45, BM:45, C:40, CM:40};
  const STAGES = ['SUBMITTALS','SNAGGING','DESNAGGING','HANDOVER'];
  const STAGE_TITLE = {SUBMITTALS:'Submittals', SNAGGING:'Snagging', DESNAGGING:'De-Snagging', HANDOVER:'Handover'};
  const STATES = ['COMPLETED','PENDING','NOT_SUBMITTED'];
  const STATE_TITLE = {COMPLETED:'Completed', PENDING:'Pending inspection', NOT_SUBMITTED:'Not submitted'};

  const blockOf = n => { for (let i = 0; i < BLOCKS.length; i++) if (n >= BLOCKS[i][0] && n <= BLOCKS[i][1]) return i + 1; return null; };
  const villasOfBlock = b => { const r = BLOCKS[b-1]; if (!r) return []; const o = []; for (let i = r[0]; i <= r[1]; i++) o.push(i); return o; };
  const isValid = n => Number.isInteger(n) && n >= 1 && n <= 352;
  const pad2 = b => String(b).padStart(2, '0');

  // ---------- villa references ----------
  function normalizeDigits(s) {
    let o = '';
    for (const ch of String(s)) {
      const c = ch.charCodeAt(0);
      if (c >= 0x660 && c <= 0x669) o += String.fromCharCode(48 + c - 0x660);
      else if (c >= 0x6F0 && c <= 0x6F9) o += String.fromCharCode(48 + c - 0x6F0);
      else if ('–—‒−~'.includes(ch)) o += '-';
      else if (ch === '،') o += ',';
      else o += ch;
    }
    return o.split('إلى').join(' to ').split('الى').join(' to ').split('لغاية').join(' to ').split('حتى').join(' to ')
      .split('فيلات').join(' villas ').split('فلل').join(' villas ').split('الفيلا').join(' villa ').split('فيلا').join(' villa ')
      .split('فله').join(' villa ').split('بلوك').join(' block ').split('و ').join(' and ');
  }
  const blockRx = /\b(?:block|blk)\s*(?:no\.?|#)?\s*[:\-#.]?\s*(\d{1,2})\b/gi;
  const villaWordRx = /\b(?:villas?|vila|units?|plots?)\b\.?|\bno\.|\bnumber\b|#|\bv(?=\s*-?\s*\d)/gi;
  const explicitRx = /(?:\b(?:villas?|vila|units?)\b\.?\s*(?:no\.?|number|#)?\s*[:\-#]?\s*|\bv\s*-?\s*)(\d[0-9\s,&;\/\-]*(?:\s*(?:to|and)\s*\d[0-9\s,&;\/\-]*)*)/gi;
  const itemRx = /(\d{1,4})\s*(?:-|to)\s*(?:v|villa\s*)?(\d{1,4})|(\d{1,4})/gi;

  function parseList(s, out, invalid, ambiguous) {
    for (const m of s.matchAll(itemRx)) {
      if (m[3]) { const n = +m[3]; if (isValid(n)) out.add(n); else invalid.push(m[3]); }
      else {
        const a = +m[1], b = +m[2];
        if (b < a) ambiguous.push('Reversed range ' + a + '-' + b);
        else if (b - a > 120) ambiguous.push('Range ' + a + '-' + b + ' is unusually large; confirm manually');
        else if (!isValid(a) || !isValid(b)) invalid.push(a + '-' + b);
        else for (let i = a; i <= b; i++) out.add(i);
      }
    }
  }

  function parseVillas(text, dedicated) {
    const res = {villas: new Set(), invalid: [], ambiguous: [], blocks: new Set()};
    if (text == null || String(text).trim() === '') return res;
    const norm = normalizeDigits(text);
    for (const m of norm.matchAll(blockRx)) res.blocks.add(+m[1]);
    const wb = norm.replace(blockRx, ' ');
    let lists = [];
    if (dedicated) {
      const stripped = wb.replace(villaWordRx, ' ');
      const left = stripped.replace(/\bto\b|\band\b/gi, ' ').replace(/[0-9\s,&;\/\-]/g, '');
      if (left.length) res.ambiguous.push('Unrecognised text in villa field: "' + String(text).trim() + '"');
      if (left.length) lists = [...wb.matchAll(explicitRx)].map(m => m[1]);
      else lists = [stripped];
    } else lists = [...wb.matchAll(explicitRx)].map(m => m[1]);
    for (const l of lists) parseList(l, res.villas, res.invalid, res.ambiguous);
    if (dedicated && !res.villas.size && res.blocks.size && !res.ambiguous.length)
      res.ambiguous.push('Block reference without villa numbers: "' + String(text).trim() + '" (not expanded automatically)');
    if (res.blocks.size && res.villas.size) for (const v of res.villas) {
      const b = blockOf(v); if (b && !res.blocks.has(b)) res.ambiguous.push('Villa ' + v + ' belongs to block ' + b + ' but text says block ' + [...res.blocks].join(', '));
    }
    return res;
  }
  function normalizeSearch(q) {
    const r = parseVillas(q, true);
    return r.villas.size === 1 && !r.ambiguous.length && !r.invalid.length ? [...r.villas][0] : null;
  }

  // ---------- typed commands ----------
  const stageWords = [
    ['DESNAGGING', ['de-snagging','desnagging','de snagging','de-snag','desnag','de snag','دي سناجينج','ديسناجينج','دي-سناجينج','دي سناج','ديسناج','ازالة الملاحظات']],
    ['SNAGGING', ['snagging','snag','سناجينج','سناجنج','سناج']],
    ['HANDOVER', ['handover','hand over','هاندوفر','التسليم','تسليم']],
    ['SUBMITTALS', ['submittals','submittal','wirs','wir','سبميتال','الطلبات','طلبات']]];
  const stateWords = [
    ['NOT_SUBMITTED', ['not submitted','no request','reset','clear','white','لم يرفع','مترفعش','ابيض','أبيض','مسح','الغاء','إلغاء']],
    ['COMPLETED', ['completed','complete','done','closed','green','received','تم الاستلام','استلمت','اتقفل','مقفول','مكتمل','تم','اخضر','أخضر']],
    ['PENDING', ['pending','waiting','open','submitted','orange','انتظار','مستني','معلق','مرفوع','اترفع','برتقالي']]];
  const isLatin = s => /^[\x00-\x7f]*$/.test(s);
  function findWord(text, w) {
    if (!isLatin(w)) { const i = text.indexOf(w); return i < 0 ? null : [i, i + w.length]; }
    const m = new RegExp('(?<![a-z])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z])').exec(text);
    return m ? [m.index, m.index + w.length] : null;
  }
  const blank = (s, r) => s.slice(0, r[0]) + ' '.repeat(r[1] - r[0]) + s.slice(r[1]);

  function parseCommands(input, currentStage) {
    const commands = [], errors = [];
    const segs = normalizeDigits(input).toLowerCase().split(/[\n;؛]/).map(s => s.trim()).filter(Boolean);
    if (!segs.length) return {commands, errors: ['Nothing to apply.']};
    for (const seg of segs) {
      let rest = seg; const notes = [];
      const stages = new Set(), states = new Set();
      for (const [st, ws] of stageWords) for (const w of ws) { const r = findWord(rest, w); if (r) { stages.add(st); rest = blank(rest, r); } }
      for (const [st, ws] of stateWords) for (const w of ws) { let r; while ((r = findWord(rest, w))) { states.add(st); rest = blank(rest, r); } }
      let stage;
      if (stages.size > 1) { errors.push('"' + seg + '": more than one stage mentioned'); continue; }
      else if (stages.size === 1) stage = [...stages][0];
      else if (currentStage) { stage = currentStage; notes.push('Stage taken from the open tab (' + STAGE_TITLE[currentStage] + ')'); }
      else { errors.push('"' + seg + '": stage not specified'); continue; }
      if (states.size !== 1) { errors.push('"' + seg + '": ' + (states.size ? 'more than one state mentioned' : 'state not specified (use done / pending / reset, or تم / انتظار / مسح)')); continue; }
      const state = [...states][0];
      const refs = parseVillas(rest, true);
      const villas = new Set(refs.villas);
      const amb = refs.ambiguous.filter(a => !a.startsWith('Block reference'));
      if (!refs.villas.size && refs.blocks.size) {
        for (const b of refs.blocks) { const vs = villasOfBlock(b); if (!vs.length) errors.push('"' + seg + '": block ' + b + ' does not exist'); else { vs.forEach(v => villas.add(v)); notes.push('Whole Block ' + pad2(b) + ' (' + vs[0] + '-' + vs[vs.length - 1] + ')'); } }
      } else amb.forEach(a => errors.push('"' + seg + '": ' + a));
      refs.invalid.forEach(i => errors.push('"' + seg + '": villa ' + i + ' does not exist (1-352)'));
      if (!villas.size) { errors.push('"' + seg + '": no villa numbers found'); continue; }
      if (amb.length || refs.invalid.length) continue;
      commands.push({stage, state, villas: [...villas].sort((a, b) => a - b), source: seg, notes});
    }
    return {commands, errors};
  }
  function detectStage(text) {
    if (text == null || String(text).trim() === '') return null;
    const t = normalizeDigits(String(text)).toLowerCase();
    for (const [st, ws] of stageWords) for (const w of ws) if (findWord(t, w)) return st;
    return null;
  }
  function parseState(text) { const r = parseCommands('snagging ' + text + ' 1', null); return r.errors.length ? null : (r.commands[0] || {}).state || null; }

  // ---------- columns ----------
  const FIELDS = {
    SOURCE_ID: ['Procore ID', ['id','procore id','item id','inspection id','submittal id','record id','unique id']],
    NUMBER: ['Request number', ['number','no','no.','#','request number','request no','inspection number','wir no','wir number','submittal number','submittal no','ref','reference']],
    REVISION: ['Revision', ['revision','rev','rev.','revision number']],
    TITLE: ['Title', ['title','name','subject','inspection title','submittal title','request title']],
    ACTIVITY: ['Inspection activity', ['activity','inspection activity','inspection type','template','checklist','work activity']],
    VILLA: ['Villa', ['villa','villa no','villa number','villas','unit','unit no','plot','villa no.']],
    BLOCK: ['Block', ['block','block no','block number','block no.']],
    STAGE: ['Stage', ['stage','phase','inspection stage']],
    STATE: ['Map state', ['state','map state','stage status','progress','completion','villa status']],
    DISCIPLINE: ['Discipline', ['discipline','trade','division']],
    LOCATION: ['Location', ['location','area','zone']],
    FLOOR: ['Floor', ['floor','level']],
    CONTRACTOR: ['Contractor', ['contractor','responsible contractor','company','vendor','subcontractor']],
    SUBMITTED_BY: ['Submitted by', ['submitted by','created by','requested by','submitter','originator','received from']],
    SUBMITTED_DATE: ['Submission date', ['submitted date','date submitted','submission date','created at','created','date created','issue date','issued date','sent date']],
    DUE_DATE: ['Due date', ['due date','due','required by','response due','due by','final due date']],
    INSPECTION_DATE: ['Inspection date', ['inspection date','date inspected','inspected on','inspection on']],
    CLOSED_DATE: ['Closure date', ['closed date','date closed','closed at','closed on','closure date','completed date','close date']],
    STATUS: ['Status', ['status','workflow status','item status','request status']],
    RESPONSE: ['Response', ['response','result','outcome','approval status','returned status','submittal response','decision']],
    BALL_IN_COURT: ['Ball in Court', ['ball in court','bic','ball-in-court']],
    APPROVERS: ['Approvers', ['approvers','approver','reviewers','reviewer','assignees','assignee']],
    COMMENTS: ['Comments', ['comments','comment','consultant comments','notes','remarks','response comments']],
  };
  const normH = s => String(s).toLowerCase().replace(/[^a-z0-9#؀-ۿ]+/g, ' ').trim();
  function matchHeader(h) { const n = normH(h); if (!n) return null; for (const [f, [, syn]] of Object.entries(FIELDS)) if (syn.some(x => normH(x) === n)) return f; return null; }
  function findHeaderRow(rows) { for (let i = 0; i < Math.min(15, rows.length); i++) if (rows[i].filter(h => String(h).trim() && matchHeader(h)).length >= 2) return i; return 0; }
  function autoMap(headers) {
    const cols = {}, unrec = [], conflicts = [];
    headers.forEach((h, i) => {
      const f = matchHeader(h);
      if (!f) { if (String(h).trim()) unrec.push(h); return; }
      if (f in cols) conflicts.push('Columns "' + headers[cols[f]] + '" and "' + h + '" both look like ' + FIELDS[f][0] + '; the first is used');
      else cols[f] = i;
    });
    return {cols, unrec, conflicts};
  }

  // ---------- status mapping ----------
  const DEFAULT_STATUS = {'open':'OPEN','opened':'OPEN','in review':'OPEN','under review':'OPEN','ready for review':'OPEN','submitted':'OPEN','pending':'OPEN','in progress':'OPEN',
    'closed':'CLOSED','close':'CLOSED','closed out':'CLOSED','draft':'DRAFT','void':'VOID','voided':'VOID','مفتوح':'OPEN','مغلق':'CLOSED','مقفول':'CLOSED',
    // Procore submittal statuses that already carry the returned response (status|response)
    'approved (a)':'CLOSED|APPROVED','approved':'CLOSED|APPROVED','approved as noted (b)':'CLOSED|APPROVED_AS_NOTED','approved as noted':'CLOSED|APPROVED_AS_NOTED',
    'revise & resubmit (c)':'CLOSED|REVISE_AND_RESUBMIT','revise and resubmit (c)':'CLOSED|REVISE_AND_RESUBMIT','revise & resubmit':'CLOSED|REVISE_AND_RESUBMIT','revise and resubmit':'CLOSED|REVISE_AND_RESUBMIT',
    'rejected (d)':'CLOSED|REJECTED','rejected':'CLOSED|REJECTED'};
  const DEFAULT_RESPONSE = {'approved':'APPROVED','approve':'APPROVED','approved as noted':'APPROVED_AS_NOTED','approved with comments':'APPROVED_AS_NOTED','approved as note':'APPROVED_AS_NOTED',
    'revise and resubmit':'REVISE_AND_RESUBMIT','revise & resubmit':'REVISE_AND_RESUBMIT','revise and re-submit':'REVISE_AND_RESUBMIT','rejected':'REJECTED','reject':'REJECTED',
    'pending':'PENDING','no response':'PENDING','awaiting response':'PENDING','conforming':'APPROVED','deficient':'REJECTED'};
  const mkey = s => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
  function mapStatus(raw, custom) { if (raw == null || String(raw).trim() === '') return 'UNMAPPED'; const k = mkey(raw); return (custom && custom[k]) || DEFAULT_STATUS[k] || 'UNMAPPED'; }
  function mapResponse(raw, custom) {
    if (raw == null || String(raw).trim() === '') return 'NONE';
    const lines = [...new Set(String(raw).split(/\r?\n/).map(x => x.trim()).filter(Boolean))];
    const one = l => { const k = mkey(l); return (custom && custom[k]) || DEFAULT_RESPONSE[k] || 'UNMAPPED'; };
    if (lines.length <= 1) return one(lines[0] || raw);
    // one line per approver: any approver still pending means no final response yet
    const m = lines.map(one); if (m.includes('UNMAPPED')) return 'UNMAPPED';
    if (m.includes('PENDING')) return 'PENDING';
    return m.every(x => x === m[0]) ? m[0] : 'UNMAPPED';
  }

  // ---------- dates ----------
  const MON = {jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
  function iso(y, m, d) {
    if (!(m >= 1 && m <= 12 && d >= 1)) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  function parseDate(raw, order) {
    if (raw == null || String(raw).trim() === '') return null;
    const s = normalizeDigits(String(raw).trim());
    let m;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return iso(+m[1], +m[2], +m[3]);
    if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/.exec(s))) { let y = +m[3]; if (y < 100) y += 2000; return order === 'MDY' ? iso(y, +m[1], +m[2]) : iso(y, +m[2], +m[1]); }
    if ((m = /^(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s\-,]+(\d{2,4})/.exec(s))) { const mo = MON[m[2].toLowerCase()]; let y = +m[3]; if (y < 100) y += 2000; return mo ? iso(y, mo, +m[1]) : null; }
    if ((m = /^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(s))) { const mo = MON[m[1].toLowerCase()]; return mo ? iso(+m[3], mo, +m[2]) : null; }
    const n = Number(s); if (!isNaN(n) && n >= 20000 && n <= 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000); return d.toISOString().slice(0, 10); }
    return null;
  }

  // ---------- requests & import ----------
  function identityKey(r, stage) {
    if (r.id && String(r.id).trim()) return 'id:' + String(r.id).trim();
    return 'num:' + stage + ':' + String(r.no || r.t || '').trim().toUpperCase() + ':' + String(r.rev || '0').trim();
  }
  const REC_FIELDS = ['no','rev','t','act','vs','disc','loc','fl','con','by','sd','dd','id8','cd','rs','rr','bic','apr','cm'];

  /**
   * rows: array of arrays (strings). cols: {FIELD: index}. existing: Map key -> record (with .vs array).
   * Returns preview {rows:[{row, outcome, rec, src, issues, changes}], warnings, missing, unS, unR}.
   */
  function previewRequests(rows, cols, stage, existing, opts) {
    opts = opts || {};
    const out = [], seen = new Map(), unS = new Set(), unR = new Set(), warnings = [];
    if (!('STATUS' in cols)) warnings.push('No Status column mapped: rows cannot be classified as open or closed.');
    if (!('VILLA' in cols) && !('LOCATION' in cols) && !('TITLE' in cols)) warnings.push('No Villa, Location or Title column mapped: villa numbers cannot be detected.');
    if (opts.lastFileDate && opts.fileDate && opts.fileDate < opts.lastFileDate) warnings.push('This file (' + opts.fileDate + ') is older than the last imported file for ' + STAGE_TITLE[stage] + ' (' + opts.lastFileDate + ').');
    rows.forEach((row, idx) => {
      const g = f => { if (!(f in cols)) return null; const v = row[cols[f]]; const s = v == null ? '' : String(v).trim(); return s || null; };
      let refs = null, src = null;
      const ov = opts.overrides && opts.overrides[idx];
      if (ov) { refs = parseVillas(ov, true); src = 'Set by you'; }
      else if (g('VILLA') != null) { refs = parseVillas(g('VILLA'), true); src = 'Villa column'; }
      const empty = r => !r || (!r.villas.size && !r.ambiguous.length && !r.invalid.length);
      if (empty(refs) && g('LOCATION') != null) { const r = parseVillas(g('LOCATION'), false); if (!empty(r)) { refs = r; src = 'Location'; } }
      if (empty(refs) && g('TITLE') != null) { const r = parseVillas(g('TITLE'), false); if (!empty(r)) { refs = r; src = 'Title'; } }
      const found = refs; const r0 = refs || {villas: new Set(), invalid: [], ambiguous: [], blocks: new Set()};
      const issues = [];
      if (src === 'Location' && g('TITLE') != null) {
        const tv = parseVillas(g('TITLE'), false);
        if (tv.villas.size && [...tv.villas].sort().join() !== [...r0.villas].sort().join())
          r0.ambiguous = r0.ambiguous.concat(['Location says villa ' + [...r0.villas].join(', ') + ' but the title says villa ' + [...tv.villas].join(', ')]);
      }
      const bc = g('BLOCK') ? parseInt(normalizeDigits(g('BLOCK')).replace(/\D/g, ''), 10) : null;
      if (bc) for (const v of r0.villas) if (blockOf(v) !== bc) issues.push('Villa ' + v + ' is not in block ' + bc + ' (block column)');
      const rs = g('STATUS'), rr = g('RESPONSE');
      let st = mapStatus(rs, opts.statusMap), re;
      if (st.includes('|')) { const p = st.split('|'); st = p[0]; re = p[1]; }
      else { re = mapResponse(rr, opts.responseMap); if (st === 'OPEN' && re === 'UNMAPPED') re = 'PENDING'; }
      // Approval workflow: one approver per line, with their response on the same line of Response.
      let wf = null, fin = 0;
      { const al = String(g('APPROVERS') || '').split(/\r?\n/), rl = String(rr || '').split(/\r?\n/);
        if (al.filter(x => x.trim()).length > 1) wf = al.map((a, i) => a.trim() ? [a.trim().replace(/\s*\(.*$/, ''), mapResponse((rl[i] || '').trim(), opts.responseMap)] : null).filter(Boolean); }
      // The deciding approver (Eng. Ahmed Ali, step 5) closes the request; a later return (Revise & Resubmit / Reject) reopens it.
      const ki = keyApprover(wf);
      if (ki >= 0 && st !== 'VOID' && st !== 'DRAFT') {
        const ok = x => x === 'APPROVED' || x === 'APPROVED_AS_NOTED', bad = x => x === 'REJECTED' || x === 'REVISE_AND_RESUBMIT';
        const later = wf.slice(ki + 1).map(x => x[1]); const kr = wf[ki][1];
        const ret = later.find(bad);
        if (ret) { st = 'CLOSED'; re = ret; }
        else if (ok(kr) || later.some(ok)) { st = 'CLOSED'; re = ok(kr) ? kr : later.find(ok); fin = 1; }
        else if (bad(kr)) { st = 'CLOSED'; re = kr; }
        else if (st !== 'CLOSED') { st = 'OPEN'; re = 'PENDING'; }
      }
      if (st === 'UNMAPPED' && rs) unS.add(rs);
      if (re === 'UNMAPPED' && rr) unR.add(rr);
      const rec = {id: g('SOURCE_ID'), no: g('NUMBER'), rev: g('REVISION'), t: g('TITLE'), act: g('ACTIVITY'), vs: [...r0.villas].sort((a, b) => a - b),
        disc: g('DISCIPLINE'), loc: g('LOCATION'), fl: g('FLOOR'), con: g('CONTRACTOR'), by: g('SUBMITTED_BY'),
        sd: parseDate(g('SUBMITTED_DATE'), opts.dateOrder), dd: parseDate(g('DUE_DATE'), opts.dateOrder), id8: parseDate(g('INSPECTION_DATE'), opts.dateOrder), cd: parseDate(g('CLOSED_DATE'), opts.dateOrder),
        rs, rr, s: st, r: re, bic: g('BALL_IN_COURT'), apr: g('APPROVERS'), cm: g('COMMENTS')}; if (fin) rec.fin = 1; if (wf) rec.wf = wf;
      for (const f of ['SUBMITTED_DATE','DUE_DATE','INSPECTION_DATE','CLOSED_DATE']) { const raw = g(f); if (raw && !parseDate(raw, opts.dateOrder)) issues.push('Unreadable ' + FIELDS[f][0] + ': "' + raw + '"'); }
      rec.k = identityKey(rec, stage);
      let outcome, changes = [];
      if (!rec.id && !rec.no && !rec.t) { outcome = 'NO_IDENTITY'; issues.push('No ID, number or title'); }
      else if (!found || (!r0.villas.size && !r0.ambiguous.length && !r0.invalid.length)) { outcome = 'AMBIGUOUS_VILLA'; issues.push('No villa reference found'); }
      else if (r0.invalid.length && !r0.villas.size) { outcome = 'INVALID_VILLA'; issues.push('Unknown villa number(s): ' + r0.invalid.join(', ')); }
      else if (r0.ambiguous.length || r0.invalid.length || issues.some(i => i.includes('is not in block'))) { outcome = 'AMBIGUOUS_VILLA'; issues.push(...r0.ambiguous); if (r0.invalid.length) issues.push('Unknown villa number(s): ' + r0.invalid.join(', ')); }
      else if (st === 'UNMAPPED' || re === 'UNMAPPED') { outcome = 'UNMAPPED_STATUS'; if (st === 'UNMAPPED') issues.push('Status "' + (rs || '(empty)') + '" is not mapped'); if (re === 'UNMAPPED') issues.push('Response "' + rr + '" is not mapped'); }
      else if (seen.has(rec.k)) {
        const first = out[seen.get(rec.k)];
        outcome = 'DUPLICATE_IN_FILE';
        issues.push(REC_FIELDS.every(f => String(first.rec[f]) === String(rec[f])) ? 'Identical duplicate of row ' + first.row + ' (ignored)' : 'Conflicts with row ' + first.row + ' (same request, different values) — fix the source file');
      } else {
        const ex = existing.get(rec.k);
        if (!ex) outcome = 'NEW';
        else {
          for (const f of REC_FIELDS) {
            const nv = f === 'vs' ? rec.vs.join(',') : rec[f];
            const ov = f === 'vs' ? (ex.vs || []).join(',') : ex[f];
            if (nv != null && nv !== '' && String(ov == null ? '' : ov) !== String(nv)) changes.push({f, old: ov == null ? null : String(ov), new: String(nv)});
          }
          outcome = changes.length ? 'UPDATED' : 'UNCHANGED';
        }
      }
      if (outcome !== 'DUPLICATE_IN_FILE' && outcome !== 'NO_IDENTITY' && !seen.has(rec.k)) seen.set(rec.k, out.length);
      out.push({i: idx, row: opts.rowNumbers ? opts.rowNumbers[idx] : idx + 2 + (opts.headerOffset || 0), outcome, rec, src, issues, changes});
    });
    const missing = [];
    if (opts.mode === 'FULL_SNAPSHOT') {
      const present = new Set(out.map(r => r.rec.k)); const scope = opts.scope || new Set();
      for (const [k, ex] of existing) if (!present.has(k) && (ex.vs || []).some(v => scope.has(v))) missing.push(k);
      if (missing.length) warnings.push(missing.length + ' stored request(s) inside the confirmed scope are not in this file. They are flagged for review and will NOT be closed or deleted.');
    }
    return {rows: out, warnings, missing, unS: [...unS], unR: [...unR]};
  }

  // ---------- map state ----------
  const revNum = r => parseInt(String(r || '').replace(/\D/g, ''), 10) || 0;
  function latest(reqs) {
    const g = new Map();
    for (const r of reqs) { const k = String(r.no || r.k).trim().toUpperCase(); const p = g.get(k); if (!p || revNum(r.rev) >= revNum(p.rev)) g.set(k, r); }
    return [...g.values()];
  }
  function derive(reqs, rules, manual) {
    reqs = reqs || []; rules = rules || {};
    const asNotedOK = rules.approvedAsNotedIsComplete !== false, noRespOK = rules.closedWithoutResponseIsComplete !== false;
    const reasons = []; let needsReview = false, rejected = false, insufficient = false, derived;
    const active = latest(reqs).filter(r => r.s !== 'VOID' && r.s !== 'DRAFT');
    const open = active.filter(r => r.s === 'OPEN' || r.s === 'UNMAPPED');
    const closed = active.filter(r => r.s === 'CLOSED');
    if (!active.length) { reasons.push(reqs.length ? 'Only draft/void requests' : 'No request imported for this stage'); insufficient = !reqs.length; derived = 'NOT_SUBMITTED'; }
    else if (open.length) { reasons.push(open.length + ' open request(s) waiting for inspection'); if (open.some(r => r.s === 'UNMAPPED')) { needsReview = true; reasons.push('Some request statuses are not mapped'); } derived = 'PENDING'; }
    else {
      const bad = closed.filter(r => r.r === 'REJECTED' || r.r === 'REVISE_AND_RESUBMIT');
      const unm = closed.filter(r => r.r === 'UNMAPPED' || r.r === 'PENDING');
      const an = closed.filter(r => r.r === 'APPROVED_AS_NOTED'), nr = closed.filter(r => r.r === 'NONE');
      if (bad.length) { rejected = true; reasons.push(bad.length + ' request(s) closed as Rejected / Revise & Resubmit — awaiting resubmission'); derived = 'NOT_SUBMITTED'; }
      else if (unm.length) { needsReview = true; reasons.push('Closed request(s) with a pending or unmapped response — confirm before marking complete'); derived = 'PENDING'; }
      else if (an.length && !asNotedOK) { reasons.push('Approved as Noted — settings require full approval'); derived = 'PENDING'; }
      else if (nr.length && !noRespOK) { reasons.push('Closed without a recorded response — settings require a response'); derived = 'PENDING'; }
      else { reasons.push('All ' + closed.length + ' request(s) closed' + (an.length ? ' (' + an.length + ' Approved as Noted)' : '')); if (nr.length) reasons.push(nr.length + ' closed without a recorded response'); derived = 'COMPLETED'; }
    }
    let state = derived;
    if (manual && manual.state) {
      reasons.unshift('Manual update ' + String(manual.at || '').slice(0, 10) + ': ' + STATE_TITLE[manual.state] + (manual.note ? ' — ' + manual.note : ''));
      if (manual.state !== derived && reqs.length) reasons.push('Imported data indicates: ' + STATE_TITLE[derived]);
      state = manual.state; insufficient = false;
    }
    return {state, derived, reasons, rejected, needsReview, insufficient, open: open.length, closed: closed.length, manual: !!(manual && manual.state)};
  }
  function stats(stateOf, villas) {
    let c = 0, p = 0, n = 0, ins = 0;
    for (const v of villas) { const r = stateOf(v); if (r.state === 'COMPLETED') c++; else if (r.state === 'PENDING') p++; else { n++; if (r.insufficient) ins++; } }
    const total = villas.length;
    return {completed: c, pending: p, notSubmitted: n, insufficient: ins, total, remaining: total - c, pct: total ? c * 100 / total : 0};
  }
  function ranges(list) {
    const s = [...new Set(list)].sort((a, b) => a - b); if (!s.length) return '—';
    const parts = []; let a = s[0], b = s[0];
    for (let i = 1; i < s.length; i++) { if (s[i] === b + 1) b = s[i]; else { parts.push(a === b ? '' + a : a + '–' + b); a = b = s[i]; } }
    parts.push(a === b ? '' + a : a + '–' + b); return parts.join(', ');
  }
  function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
  function aging(r, today) {
    if (!(r.s === 'OPEN' || r.s === 'UNMAPPED')) return null;
    const od = r.dd ? daysBetween(r.dd, today) : null; const since = r.sd ? daysBetween(r.sd, today) : null;
    const basis = od != null && od > 0 ? od : since;
    let bucket = 'No dates';
    if (basis != null) bucket = basis <= 3 ? '0–3 days' : basis <= 7 ? '4–7 days' : basis <= 14 ? '8–14 days' : basis <= 30 ? '15–30 days' : 'More than 30 days';
    return {overdue: od != null && od > 0 ? od : null, since, bucket};
  }

  // ---------- approved Pre-Snag checklist (consultant's list, 9 Dec 2026) ----------
  const PRE_SNAG = [
    ['Masonry & plastering', 'أعمال المباني واللياسة', [
      ['BLK', 'Blockwork', 'المباني', ['blockwork', 'block work', 'masonry']],
      ['MEP', 'MEP Clearances', 'تصاريح الـMEP المرتبطة بالتشطيبات', ['clearance']],
      ['PLS', 'Plastering', 'اللياسة', ['plaster']],
      ['PCS', 'Precast Panel Sealant', 'سيلانت فواصل البريكاست', ['sealant']]]],
    ['Waterproofing', 'العزل', [
      ['WAW', 'Wet Area Waterproofing & Testing', 'عزل المناطق الرطبة واختباراته', ['wet area', 'toilet waterproof', 'bathroom waterproof', 'toilets waterproof']],
      ['RIN', 'Roof Insulation & Testing', 'عزل الأسطح واختباراته', ['roof insulation', 'roof waterproof', 'roof water proof', 'roof membrane']]]],
    ['Ceilings & painting', 'الأسقف والدهانات', [
      ['GYP', 'Gypsum Board Ceiling', 'الجبسمبورد', ['gypsum', 'false ceiling']],
      ['CRK', 'Crack Filler', 'معالجة الشروخ', ['crack']],
      ['PUT', 'Internal Putty', 'المعجون الداخلي', ['putty'], ['external', 'exterior']],
      ['IPT', 'Internal Painting', 'الدهانات الداخلية', ['internal paint', 'interior paint']],
      ['TEX', 'Exterior Texture Coating', 'الرشة الخارجية', ['texture']],
      ['EPT', 'External Painting', 'الدهانات الخارجية', ['external paint', 'exterior paint']]]],
    ['Tiles & marble', 'السيراميك والرخام', [
      ['WTL', 'Wall Tiles & Grouting', 'سيراميك الحوائط والترويب', ['wall tile', 'wall ceramic', 'wall tiling']],
      ['FTL', 'Floor Tiles, Skirting & Grouting', 'سيراميك الأرضيات والوزر والترويب', ['floor tile', 'floor ceramic', 'floor tiling', 'skirting'], ['external']],
      ['SMB', 'Stair Marble & Grouting', 'رخام الدرج والترويب', ['marble']]]],
    ['Doors & windows', 'الأبواب والشبابيك', [
      ['ALW', 'Aluminum Windows', 'شبابيك الألومنيوم', ['window']],
      ['IWD', 'Internal Wooden Doors', 'الأبواب الخشبية الداخلية', ['internal wooden door', 'internal wood door', 'internal door'], ['external']],
      ['EWD', 'External Wooden Doors', 'الأبواب الخشبية الخارجية', ['external wooden door', 'external wood door', 'external door']],
      ['IND', 'Individual Door', 'الباب المنفرد', ['individual door']],
      ['SDD', 'Side Door', 'الباب الجانبي', ['side door']],
      ['RFD', 'Roof Door', 'باب السطح', ['roof door']],
      ['GRG', 'Garage Door / Shutter', 'باب الجراج', ['garage', 'shutter']]]],
    ['Final fixtures', 'التركيبات النهائية', [
      ['VAN', 'Vanity Installation', 'الفانتي', ['vanity']],
      ['HRL', 'Stair Glass Handrails', 'درابزين الدرج الزجاجي', ['handrail', 'hand rail', 'balustrade', 'glass rail']],
      ['CNC', 'CNC Cladding', 'كسوة الـCNC', ['cnc']]]],
    ['External works & roofs', 'الأعمال الخارجية والأسطح', [
      ['EXT', 'External Ceramic Tiles & Walkways', 'السيراميك الخارجي والممرات', ['external ceramic', 'external tile', 'external tiling', 'walkway']],
      ['ILK', 'Interlock', 'الإنترلوك', ['interlock']],
      ['GRV', 'Roof Gravel', 'جرافل الأسطح', ['gravel']]]],
  ];
  const PRE_ITEMS = PRE_SNAG.flatMap(([g, ga, items]) => items.map(([code, en, ar, keys, not]) => ({code, en, ar, keys, not: not || [], group: g, groupAr: ga})));
  const textOf = r => (' ' + [r.t, r.act].filter(Boolean).join(' ') + ' ').toLowerCase().replace(/aluminium/g, 'aluminum').replace(/[\-_/]+/g, ' ').replace(/\s+/g, ' ');
  function matchItems(r) { const t = textOf(r); return PRE_ITEMS.filter(it => it.keys.some(k => t.includes(k)) && !it.not.some(k => t.includes(k))).map(it => it.code); }
  /**
   * Pre-Snag readiness of one villa from its Submittals (WIR) requests.
   * A villa whose Snagging is already approved has every item closed by that approval.
   */
  /** The 28 requests a villa needs approved before its Snag. ck = items the consultant ticked by hand {CODE:{at,by}}.
      An approved Snag closes every item. Uploaded WIR logs (optional) can also close or flag items. */
  /** Whose approval closes a request: Eng. Ahmed Ali (step 5); workflows without him fall back to Eng. Ahmed Makki. */
  const KEY_APPROVERS = [/^ahmed\s+ali$/i, /makki/i];
  function keyApprover(wf) { if (!wf) return -1; for (const re of KEY_APPROVERS) { const i = wf.findIndex(x => re.test(String(x[0]).trim())); if (i >= 0) return i; } return -1; }
  function preSnag(subReqs, snagState, rules, ck) {
    rules = rules || {}; ck = ck || {};
    const okResp = r => r.r === 'APPROVED' || (r.r === 'APPROVED_AS_NOTED' && rules.approvedAsNotedIsComplete !== false) || (r.r === 'NONE' && rules.closedWithoutResponseIsComplete !== false);
    const reqs = latest(subReqs || []).filter(r => r.s !== 'VOID' && r.s !== 'DRAFT');
    const unmatched = reqs.filter(r => !matchItems(r).length);
    const items = PRE_ITEMS.map(it => {
      const rs = reqs.filter(r => matchItems(r).includes(it.code));
      let state;
      if (snagState === 'COMPLETED') state = 'BY_SNAG';
      else if (ck[it.code]) state = 'CLOSED';
      else if (!rs.length) state = 'TODO';
      else if (rs.some(r => r.s === 'OPEN' || r.s === 'UNMAPPED')) state = 'OPEN';
      else if (rs.some(r => r.r === 'REJECTED' || r.r === 'REVISE_AND_RESUBMIT')) state = 'REJECTED';
      else if (rs.every(okResp)) state = 'CLOSED';
      else state = 'OPEN';
      return Object.assign({}, it, {state, reqs: rs, by: ck[it.code] || null});
    });
    const c = k => items.filter(i => i.state === k).length;
    const closed = c('CLOSED') + c('BY_SNAG');
    const status = snagState === 'COMPLETED' ? 'CLOSED_BY_SNAG' : closed === items.length ? 'READY' : closed || c('OPEN') || c('REJECTED') ? 'PARTIAL' : 'NONE';
    return {status, items, unmatched, closed, open: c('OPEN'), rejected: c('REJECTED'), todo: c('TODO'), missing: c('TODO'), total: items.length};
  }

  const api = {keyApprover, PRE_SNAG, PRE_ITEMS, matchItems, preSnag,BLOCKS, TYPE_TOTALS, STAGES, STAGE_TITLE, STATES, STATE_TITLE, blockOf, villasOfBlock, pad2, normalizeDigits, parseVillas, normalizeSearch,
    parseCommands, parseState, detectStage, FIELDS, matchHeader, findHeaderRow, autoMap, mapStatus, mapResponse, mkey, parseDate, identityKey, previewRequests,
    latest, derive, stats, ranges, aging, daysBetween};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MKA = api;
})(typeof window !== 'undefined' ? window : globalThis);
