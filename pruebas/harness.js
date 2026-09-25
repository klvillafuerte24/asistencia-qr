// Carga el index.html y app.js reales en jsdom con un Supabase simulado.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const WORK = process.env.WORK || '/home/claude/work';

function buildHtml() {
  let html = fs.readFileSync(path.join(WORK, 'index.html'), 'utf8');
  // Quitar scripts externos (CDN) y la configuración de Tailwind; app.js se inyecta después.
  html = html.replace(/<script src="https?:[^"]*"><\/script>/g, '');
  html = html.replace(/<script>\s*tailwind\.config[\s\S]*?<\/script>/, '');
  html = html.replace('<script src="app.js"></script>', '');
  return html;
}

function createMockSupabase(responder) {
  const calls = [];
  let storage = null;
  let authCallback = null;
  const TOKEN_KEY = 'sb-test-auth-token';
  const auth = {
    config: null,
    signInWithPassword: async ({ email }) => {
      calls.push({ type: 'signIn', email });
      const r = responder('auth.signIn', { email });
      if (r && r.error) return { data: null, error: r.error };
      const session = { user: { id: r?.userId || 'auth-user-1' }, access_token: 'x' };
      storage.setItem(TOKEN_KEY, JSON.stringify(session));
      return { data: { user: session.user, session }, error: null };
    },
    signUp: async ({ email }) => {
      calls.push({ type: 'signUp', email });
      const session = { user: { id: 'auth-new' } };
      storage.setItem(TOKEN_KEY, JSON.stringify(session));
      return { data: { user: session.user, session }, error: null };
    },
    signOut: async (opts) => {
      calls.push({ type: 'signOut', opts });
      const r = responder('auth.signOut', opts);
      if (r && r.error) return { error: r.error }; // simula fallo de red: no borra el token
      storage.removeItem(TOKEN_KEY);
      return { error: null };
    },
    getSession: async () => {
      const raw = storage.getItem(TOKEN_KEY);
      return { data: { session: raw ? JSON.parse(raw) : null }, error: null };
    },
    onAuthStateChange: (cb) => { authCallback = cb; return { data: { subscription: {} } }; },
    updateUser: async () => ({ error: null }),
    resetPasswordForEmail: async () => ({ error: null })
  };

  function from(table) {
    const q = { table, op: 'select', payload: null, filters: [] };
    const builder = {
      select(cols) { if (q.op === 'select') q.op = 'select'; q.cols = cols; return builder; },
      insert(payload) { q.op = 'insert'; q.payload = payload; return builder; },
      update(payload) { q.op = 'update'; q.payload = payload; return builder; },
      delete() { q.op = 'delete'; return builder; },
      eq(c, v) { q.filters.push(['eq', c, v]); return builder; },
      in(c, v) { q.filters.push(['in', c, v]); return builder; },
      or(v) { q.filters.push(['or', v]); return builder; },
      ilike(c, v) { q.filters.push(['ilike', c, v]); return builder; },
      order() { return builder; },
      limit() { return builder; },
      single() { q.single = true; return builder; },
      maybeSingle() { q.single = true; return builder; },
      then(resolve, reject) {
        calls.push({ type: 'db', ...q });
        let result;
        try {
          result = Promise.resolve(responder(`${table}.${q.op}`, q));
        } catch (e) {
          result = Promise.reject(e);
        }
        return result.then(r => r || { data: q.single ? null : [], error: null }).then(resolve, reject);
      }
    };
    return builder;
  }

  return {
    calls,
    TOKEN_KEY,
    fireAuth: (event) => authCallback && authCallback(event, null),
    factory: {
      createClient: (url, key, options) => {
        auth.config = options;
        storage = options?.auth?.storage;
        if (!storage) { const w = globalThis.__lastWindow; storage = w.localStorage; } // comportamiento por defecto de supabase-js
        return { auth, from };
      }
    }
  };
}

async function loadApp({ responder = () => null, prefill = {}, url = 'https://asistencia.test/' } = {}) {
  const dom = new JSDOM(buildHtml(), { url, runScripts: 'dangerously', pretendToBeVisual: true });
  const w = dom.window;
  if (w.document.readyState !== 'complete') await new Promise(r => w.addEventListener('load', r));
  for (const [k, v] of Object.entries(prefill.local || {})) w.localStorage.setItem(k, v);
  for (const [k, v] of Object.entries(prefill.session || {})) w.sessionStorage.setItem(k, v);

  globalThis.__lastWindow = w;
  const mock = createMockSupabase(responder);
  w.supabase = mock.factory;
  w.QRCode = function () { this.clear = () => {}; this.makeCode = () => {}; };
  w.QRCode.CorrectLevel = { H: 2 };
  w.confirm = () => true;
  w.prompt = () => null;
  w.console.error = () => {};

  const script = w.document.createElement('script');
  script.textContent = fs.readFileSync(path.join(WORK, 'app.js'), 'utf8');
  w.document.body.appendChild(script);
  w.dispatchEvent(new w.Event('DOMContentLoaded'));
  await new Promise(r => setTimeout(r, 30));
  return { dom, w, mock, S: w.eval('state') };
}

const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));

module.exports = { loadApp, tick };
