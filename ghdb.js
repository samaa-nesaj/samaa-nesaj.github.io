/* Shared data kept in the site's own GitHub repository (data/state.json).
   Anyone can read it; only someone holding the editor key (a GitHub token for this repo) can write.
   Viewers check for a new version every few seconds, so changes show up without reloading. */
(function (root) {
  const KEY = 'mka.ghToken';
  function create(cfg) {
    const branch = cfg.branch || 'main';
    const API = 'https://api.github.com/repos/' + cfg.owner + '/' + cfg.repo;
    const RAW = 'https://raw.githubusercontent.com/' + cfg.owner + '/' + cfg.repo + '/';
    const FILE = 'data/state.json';
    let token = null; try { token = localStorage.getItem(KEY) || null; } catch (e) {}
    let server = {docs: {}}, commit = null, etag = null, local = null;
    const pending = []; const prevPending = {}; let flushing = null, flushTimer = null, pollTimer = null;
    const subs = [];
    const hdr = (extra) => Object.assign({Accept: 'application/vnd.github+json'}, token ? {Authorization: 'Bearer ' + token} : {}, extra || {});
    async function gh(method, path, body, extra) {
      const r = await fetch(API + path, {method, headers: hdr(Object.assign(body ? {'Content-Type': 'application/json'} : {}, extra)), body: body ? JSON.stringify(body) : undefined, cache: 'no-store'});
      return r;
    }
    const b64 = s => { const u = new TextEncoder().encode(s); let out = ''; for (let i = 0; i < u.length; i += 0x8000) out += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(out); };
    async function rawAt(ref, file) {
      const r = await fetch(RAW + ref + '/' + file, {cache: 'no-store'});
      if (r.status === 404) return null; if (!r.ok) throw new Error('Could not read ' + file + ' (' + r.status + ')');
      return await r.json();
    }
    /** Latest commit that touched the data file. Conditional request: an unchanged answer costs nothing. */
    async function latestCommit() {
      const r = await gh('GET', '/commits?path=' + encodeURIComponent(FILE) + '&sha=' + branch + '&per_page=1', null, etag ? {'If-None-Match': etag} : {});
      if (r.status === 304) return commit;
      if (!r.ok) throw new Error('GitHub ' + r.status);
      etag = r.headers.get('ETag'); const j = await r.json(); return j[0] ? j[0].sha : null;
    }
    function view() {
      if (!local) { local = JSON.parse(JSON.stringify(server)); for (const op of pending) apply(local, op); }
      return local;
    }
    function apply(st, op) { if (op.v === null) delete st.docs[op.p]; else st.docs[op.p] = op.v; }
    function emit(meta) { local = null; const st = view(); for (const s of subs) s(st, meta || {fromCache: false}); }
    async function pull() {
      const c = await latestCommit();
      if (c && c === commit) return false;
      const data = c ? await rawAt(c, FILE) : null;
      server = data && data.docs ? data : {docs: {}}; commit = c; emit(); return true;
    }
    function startPolling() {
      clearInterval(pollTimer);
      pollTimer = setInterval(() => { if (document.visibilityState === 'visible' && !pending.length && !flushing) pull().catch(() => {}); }, cfg.pollMs || 15000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !pending.length && !flushing) pull().catch(() => {}); });
    }
    async function putFile(path, obj, message) {
      for (let i = 0; i < 5; i++) {
        let sha;
        const m = await gh('GET', '/contents/' + path + '?ref=' + branch);
        if (m.ok) sha = (await m.json()).sha; else if (m.status !== 404) throw new Error('GitHub ' + m.status + ' reading ' + path);
        const base = typeof obj === 'function' ? await obj(sha) : obj;
        const r = await gh('PUT', '/contents/' + path, {message, content: b64(JSON.stringify(base)), branch, sha});
        if (r.ok) return await r.json();
        if (r.status === 409 || r.status === 422) { await new Promise(res => setTimeout(res, 400 * (i + 1))); continue; }
        if (r.status === 401 || r.status === 403) throw new Error('The editor key was refused by GitHub (' + r.status + '). Sign in again.');
        throw new Error('GitHub ' + r.status + ' saving ' + path);
      }
      throw new Error('Could not save after several tries. Check the connection and try again.');
    }
    async function flushNow() {
      clearTimeout(flushTimer); flushTimer = null;
      if (flushing) { await flushing; if (pending.length || Object.keys(prevPending).length) return flushNow(); return; }
      if (!pending.length && !Object.keys(prevPending).length) return;
      flushing = (async () => {
        if (!token) throw new Error('Sign in as editor to save');
        for (const id of Object.keys(prevPending)) { const docs = prevPending[id]; delete prevPending[id]; await putFile('data/prev/' + id + '.json', {docs}, 'Undo copy ' + id); }
        const ops = pending.slice(); const label = (ops.find(o => o.p === 'meta/project' && o.v && o.v.lastUpdate) || {v: {lastUpdate: {label: 'Update'}}}).v.lastUpdate.label;
        const res = await putFile(FILE, async sha => {
          let base = server;
          const c = await latestCommit();
          if (c !== commit) { const d = c ? await rawAt(c, FILE) : null; base = d && d.docs ? d : {docs: {}}; }
          base = JSON.parse(JSON.stringify(base)); for (const op of ops) apply(base, op); base.savedAt = new Date().toISOString(); return base;
        }, String(label || 'Update').slice(0, 120));
        pending.splice(0, ops.length);
        server = JSON.parse(JSON.stringify(view())); commit = res.commit.sha; etag = null; local = null;
      })();
      try { await flushing; } finally { flushing = null; }
    }
    function schedule() { clearTimeout(flushTimer); flushTimer = setTimeout(() => flushNow().catch(e => cfg.onError && cfg.onError(e)), 1500); }
    function write(path, value) {
      const seg = path.split('/');
      if (seg.length === 4 && seg[0] === 'imports' && seg[2] === 'prev') { (prevPending[seg[1]] = prevPending[seg[1]] || {})[seg[3]] = value; schedule(); return Promise.resolve(); }
      pending.push({p: path, v: value === null ? null : JSON.parse(JSON.stringify(value))}); schedule(); emit(); return Promise.resolve();
    }
    const snapDoc = (id, v) => ({id, exists: v != null, data: () => v == null ? undefined : JSON.parse(JSON.stringify(v))});
    function list(st, coll) {
      const n = coll.split('/').length + 1; const out = [];
      for (const [p, v] of Object.entries(st.docs)) { const s = p.split('/'); if (s.length === n && p.startsWith(coll + '/')) out.push(snapDoc(s[n - 1], v)); }
      return out;
    }
    function query(coll, order, lim) {
      const run = st => { let d = list(st, coll); if (order) d.sort((a, b) => { const x = (a.data() || {})[order.f], y = (b.data() || {})[order.f]; return (x < y ? -1 : x > y ? 1 : 0) * (order.d === 'desc' ? -1 : 1); }); if (lim) d = d.slice(0, lim); return d; };
      return {
        orderBy: (f, d) => query(coll, {f, d}, lim), limit: k => query(coll, order, k),
        get: async () => {
          const s = coll.split('/');
          if (s.length === 3 && s[0] === 'imports' && s[2] === 'prev') { const j = await rawAt(branch, 'data/prev/' + s[1] + '.json').catch(() => null); const docs = Object.assign({}, j && j.docs, prevPending[s[1]]); return {docs: Object.entries(docs).map(([k, v]) => snapDoc(k, v)), metadata: {fromCache: false}}; }
          if (!pending.length) await pull().catch(() => {});
          return {docs: run(view()), metadata: {fromCache: false}};
        },
        onSnapshot: (cb, err) => { const f = (st, meta) => { try { cb({docs: run(st), metadata: meta}); } catch (e) { if (err) err(e); } }; subs.push(f); if (ready.done) f(view(), {fromCache: false}); return () => { const i = subs.indexOf(f); if (i >= 0) subs.splice(i, 1); }; }
      };
    }
    const db = {
      collection: c => query(c),
      doc: p => ({
        get: async () => snapDoc(p.split('/').pop(), view().docs[p]),
        set: v => write(p, v), delete: () => write(p, null),
        onSnapshot: (cb) => { const f = (st, meta) => cb(Object.assign(snapDoc(p.split('/').pop(), st.docs[p]), {metadata: meta})); subs.push(f); if (ready.done) f(view(), {fromCache: false}); return () => { const i = subs.indexOf(f); if (i >= 0) subs.splice(i, 1); }; }
      }),
      flush: () => flushNow()
    };
    const ready = {done: false};
    ready.p = (async () => {
      try { await pull(); } catch (e) {
        // GitHub API busy or blocked: fall back to the copy published with the site.
        try { const r = await fetch('data/state.json?t=' + Date.now(), {cache: 'no-store'}); if (r.ok) { server = await r.json(); emit(); } } catch (e2) {}
      }
      ready.done = true; emit(); startPolling();
    })();
    window.addEventListener('beforeunload', e => { if (pending.length || flushing) { e.preventDefault(); e.returnValue = ''; } });
    let login = null, canPush = false;
    async function checkToken(t) {
      const r = await fetch(API, {headers: {Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + t}, cache: 'no-store'});
      if (!r.ok) throw new Error(r.status === 401 ? 'This key is not valid.' : 'GitHub answered ' + r.status);
      const j = await r.json(); if (!j.permissions || !j.permissions.push) throw new Error('This key cannot write to the site.');
      try { const u = await fetch('https://api.github.com/user', {headers: {Authorization: 'Bearer ' + t}}); if (u.ok) login = (await u.json()).login; } catch (e) {}
      return true;
    }
    const auth = {
      signedIn: () => !!token,
      signIn: async t => { t = String(t || '').trim(); await checkToken(t); token = t; canPush = true; try { localStorage.setItem(KEY, t); } catch (e) {} },
      signOut: () => { token = null; canPush = false; try { localStorage.removeItem(KEY); } catch (e) {} },
      verify: async () => { if (!token) return false; try { await checkToken(token); canPush = true; } catch (e) { canPush = false; } return canPush; }
    };
    const user = {id: async () => login || (token ? 'editor' : null), isOwner: async () => canPush, canEdit: async () => canPush};
    return {db, auth, user, ready: ready.p};
  }
  root.GhDb = {create};
})(window);
