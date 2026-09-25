// Carga index.html + app.js con la librería real @supabase/supabase-js (UMD, la misma del CDN)
// y un servidor simulado de Auth/REST. Permite "recargar" conservando el almacenamiento.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const UMD = fs.readFileSync(require.resolve('@supabase/supabase-js/dist/umd/supabase.js'), 'utf8');
const PROJECT = 'https://rdnrelktneeqnfqropsc.supabase.co';
const TOKEN_KEY = 'sb-rdnrelktneeqnfqropsc-auth-token';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(sub, extra = {}) {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp: now + 3600, iat: now, ...extra })}.firma`;
}
function sessionFor(user) {
  return {
    access_token: jwt(user.id), token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'rt-' + user.id, user
  };
}

// Servidor simulado. `db` responde a la API REST; `auth` define usuarios válidos.
function createServer({ users = {}, db = () => null, offline = {} } = {}) {
  const log = [];
  async function handle(url, init = {}) {
    const u = new URL(url);
    const method = (init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers || {});
    let body = null;
    try { body = init.body ? JSON.parse(init.body) : null; } catch (e) { body = init.body; }
    const entry = { method, path: u.pathname, search: u.search, body, headers };
    log.push(entry);

    const offlineRule = Object.keys(offline).find(k => `${method} ${u.pathname}`.startsWith(k));
    if (offlineRule && offline[offlineRule]()) throw new TypeError('Failed to fetch');

    const json = (status, obj) => new Response(obj === undefined ? null : JSON.stringify(obj),
      { status, headers: { 'content-type': 'application/json' } });

    if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
      const user = users[body.email];
      if (!user || user.password !== body.password) return json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      return json(200, sessionFor(user.user));
    }
    if (u.pathname === '/auth/v1/user' && method === 'GET') {
      const auth = headers.get('authorization') || '';
      const sub = JSON.parse(Buffer.from(auth.split('.')[1] || 'e30', 'base64url').toString()).sub;
      return sub ? json(200, { id: sub, aud: 'authenticated', email: `${sub}@x.mx` }) : json(401, { msg: 'no' });
    }
    if (u.pathname === '/auth/v1/user' && method === 'PUT') return json(200, { id: 'recuperado', email: 'r@x.mx' });
    if (u.pathname === '/auth/v1/logout') return new Response(null, { status: 204 });
    if (u.pathname === '/auth/v1/recover') return json(200, {});
    if (u.pathname.startsWith('/rest/v1/')) {
      const table = u.pathname.replace('/rest/v1/', '');
      const r = await db({ table, method, params: u.searchParams, body, headers });
      if (r && r.status && r.status >= 400) return json(r.status, r.body);
      let data = r ? r.data : [];
      if (method !== 'GET' && !(headers.get('prefer') || '').includes('return=representation')) {
        return new Response(null, { status: method === 'POST' ? 201 : 204 });
      }
      const accept = headers.get('accept') || '';
      if (accept.includes('vnd.pgrst.object')) {
        const arr = Array.isArray(data) ? data : [data];
        if (arr.length !== 1) return json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
        return json(200, arr[0]);
      }
      return json(200, Array.isArray(data) ? data : [data]);
    }
    return json(404, { msg: 'ruta no simulada: ' + u.pathname });
  }
  return { log, handle };
}

function buildHtml(dir) {
  let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  html = html.replace(/<script src="https?:[^"]*"><\/script>/g, '');
  html = html.replace(/<script>\s*tailwind\.config[\s\S]*?<\/script>/, '');
  html = html.replace('<script src="app.js"></script>', '');
  return html;
}

// storage: { local: {...}, session: {...} } para simular recarga o apertura en pestaña nueva.
async function openPage({ dir, server, url = 'https://asistencia-qr-jj.vercel.app/', storage = {}, gps = null }) {
  const dom = new JSDOM(buildHtml(dir), { url, runScripts: 'dangerously', pretendToBeVisual: true });
  const w = dom.window;
  if (w.document.readyState !== 'complete') await new Promise(r => w.addEventListener('load', r));
  for (const [k, v] of Object.entries(storage.local || {})) w.localStorage.setItem(k, v);
  for (const [k, v] of Object.entries(storage.session || {})) w.sessionStorage.setItem(k, v);

  w.fetch = (u, init) => server.handle(String(u), init);
  w.Headers = Headers; w.Request = Request; w.Response = Response;
  w.confirm = () => true;
  w.prompt = () => null;
  const errors = [];
  w.console.error = (...a) => errors.push(a.map(String).join(' '));
  w.console.warn = () => {};
  w.QRCode = function () { this.clear = () => {}; this.makeCode = () => {}; };
  w.QRCode.CorrectLevel = { H: 2 };
  if (gps) {
    Object.defineProperty(w, 'isSecureContext', { value: true });
    Object.defineProperty(w.navigator, 'geolocation', { value: {
      getCurrentPosition: (ok) => setTimeout(() => ok({ coords: { latitude: gps.lat, longitude: gps.lng, accuracy: gps.acc } }), 1)
    } });
  }

  const lib = w.document.createElement('script');
  lib.textContent = UMD;
  w.document.body.appendChild(lib);
  const app = w.document.createElement('script');
  app.textContent = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
  w.document.body.appendChild(app);
  w.dispatchEvent(new w.Event('DOMContentLoaded'));
  await wait(150);
  return { dom, w, errors, S: w.eval('state') };
}

function snapshot(w) {
  const dump = (st) => { const o = {}; for (let i = 0; i < st.length; i++) o[st.key(i)] = st.getItem(st.key(i)); return o; };
  return { local: dump(w.localStorage), session: dump(w.sessionStorage) };
}
const reloadSameTab = (w) => snapshot(w);                       // recarga: se conservan ambos
const reopenBrowser = (w) => ({ local: snapshot(w).local });    // cerrar y volver a abrir: solo localStorage
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const visible = (w, id) => { const el = w.document.getElementById(id); return !!el && !el.classList.contains('hidden'); };

module.exports = { createServer, openPage, reloadSameTab, reopenBrowser, snapshot, wait, visible, TOKEN_KEY, jwt };
