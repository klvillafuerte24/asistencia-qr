// Recorridos pedidos, ejecutados con @supabase/supabase-js real.
// Se ejecutan contra el código original (para observar el comportamiento previo) y el nuevo.
const assert = require('assert');
const H = require('./real-harness');
const { openPage, createServer, reloadSameTab, reopenBrowser, snapshot, wait, visible, TOKEN_KEY, jwt } = H;

const DIR = process.env.WORK || '/home/claude/work';
const MODE = process.env.MODE || 'assert'; // 'observe' solo describe lo que pasa

const MATERIA = `Taller d'arte <img src=x onerror="window.__xss=1">`;
const NOMBRE = `María O'Connor <b>negrita</b><script>window.__xss=2</script>`;

const users = {
  'ana@x.mx': { password: 'clave-profe', user: { id: 'auth-prof', email: 'ana@x.mx', aud: 'authenticated' } },
  'maria@x.mx': { password: 'clave-alumna', user: { id: 'auth-al', email: 'maria@x.mx', aud: 'authenticated' } }
};

function makeDb(opts = {}) {
  const state = { inserts: [], activeSession: opts.activeSession || null, existing: [] };
  const fn = async ({ table, method, params, body }) => {
    const hook = opts.hooks && opts.hooks[`${table}.${method}`];
    if (hook) { const r = await hook({ params, body, state }); if (r) return r; }
    if (table === 'profesores') return { data: [{ id: 'prof-1', user_id: 'auth-prof', nombre: 'Ana Ruiz', email: 'ana@x.mx' }] };
    if (table === 'alumnos') return { data: [{ id: 'al-1', user_id: 'auth-al', nombre_completo: NOMBRE, matricula: 'KV01', email: 'maria@x.mx' }] };
    if (table === 'grupos') return { data: [{ id: 'g1', nombre_materia: MATERIA, nombre_grupo: `1'B <i>`, periodo: 'FIS1B', profesor_id: 'prof-1' }] };
    if (table === 'inscripciones') return { data: [{ grupo_id: 'g1', alumno_id: 'al-1' }] };
    if (table === 'sesiones' && method === 'GET') {
      if (params.get('estado') === 'eq.activa') return { data: state.activeSession ? [state.activeSession] : [] };
      return { data: state.activeSession ? [state.activeSession] : [] };
    }
    if (table === 'asistencias' && method === 'POST') { state.inserts.push(body); return { data: [] }; }
    if (table === 'asistencias' && method === 'GET') return { data: state.existing };
    return { data: [] };
  };
  fn.state = state;
  return fn;
}

const results = [];
async function scenario(name, fn) {
  try {
    const obs = await fn();
    results.push(['OK', name, obs || '']);
  } catch (e) {
    results.push([MODE === 'observe' ? 'OBS' : 'FALLA', name, e.message.split('\n')[0]]);
  }
}
const check = (cond, msg) => { if (!cond) throw new Error(msg); };
const where = (snap) => {
  const inLocal = !!snap.local[TOKEN_KEY], inSession = !!snap.session[TOKEN_KEY];
  const uL = !!snap.local.asistencia_user, uS = !!snap.session.asistencia_user;
  return `token Supabase: ${inLocal ? 'localStorage' : ''}${inSession ? ' sessionStorage' : ''}${!inLocal && !inSession ? 'ninguno' : ''}; ` +
         `usuario app: ${uL ? 'localStorage' : ''}${uS ? ' sessionStorage' : ''}${!uL && !uS ? 'ninguno' : ''}`;
};

async function loginTeacher(remember, server) {
  const p = await openPage({ dir: DIR, server });
  const d = p.w.document;
  d.getElementById('inputDocenteEmail').value = 'ana@x.mx';
  d.getElementById('inputDocentePass').value = 'clave-profe';
  d.getElementById('chkRememberDocente').checked = remember;
  d.getElementById('formDocenteLogin').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
  await wait(200);
  return p;
}

(async () => {
  // ---------------- Recordar mi sesión ----------------
  for (const remember of [false, true]) {
    await scenario(`Iniciar sesión ${remember ? 'CON' : 'SIN'} «Recordar»`, async () => {
      const server = createServer({ users, db: makeDb() });
      const p = await loginTeacher(remember, server);
      check(visible(p.w, 'appHeader'), 'no entró');
      const snap = snapshot(p.w);
      const obs = where(snap);
      if (MODE === 'assert') {
        if (remember) {
          check(!!snap.local[TOKEN_KEY] && !!snap.local.asistencia_user, 'con Recordar debe quedar en localStorage: ' + obs);
        } else {
          check(!!snap.session[TOKEN_KEY] && !!snap.session.asistencia_user, 'sin Recordar debe quedar en sessionStorage: ' + obs);
          check(!snap.local[TOKEN_KEY] && !snap.local.asistencia_user, 'sin Recordar no debe quedar nada permanente: ' + obs);
        }
      }
      // Recargar la misma pestaña
      const r1 = await openPage({ dir: DIR, server, storage: reloadSameTab(p.w) });
      const afterReload = visible(r1.w, 'appHeader');
      // Cerrar el navegador y volver a abrir
      const r2 = await openPage({ dir: DIR, server, storage: reopenBrowser(p.w) });
      const afterReopen = visible(r2.w, 'appHeader');
      const tokenLeft = !!snapshot(r2.w).local[TOKEN_KEY];
      const summary = `${obs} | recargar: ${afterReload ? 'sigue dentro' : 'pide acceso'} | reabrir navegador: ${afterReopen ? 'sigue dentro' : 'pide acceso'}${!afterReopen && tokenLeft ? ' (pero el token sigue guardado)' : ''}`;
      if (MODE === 'assert') {
        check(afterReload, 'la recarga en la misma pestaña lo sacó de la sesión');
        check(afterReopen === remember, `al reabrir: ${afterReopen}`);
        check(!(!afterReopen && tokenLeft), 'token huérfano tras reabrir');
      }
      return summary;
    });
  }

  await scenario('Token dejado por la versión anterior (sin «Recordar») se borra al abrir', async () => {
    const server = createServer({ users, db: makeDb() });
    const legacy = JSON.stringify({ access_token: jwt('auth-prof'), refresh_token: 'rt', expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600, token_type: 'bearer', user: { id: 'auth-prof' } });
    const p = await openPage({ dir: DIR, server, storage: { local: { [TOKEN_KEY]: legacy } } });
    const left = !!snapshot(p.w).local[TOKEN_KEY];
    const obs = `token anterior tras abrir: ${left ? 'sigue guardado' : 'borrado'} | pantalla: ${visible(p.w, 'appHeader') ? 'panel' : 'acceso'}`;
    if (MODE === 'assert') check(!left && !visible(p.w, 'appHeader'), obs);
    return obs;
  });

  await scenario('Abrir la app en otra pestaña (p. ej. al escanear el QR) no cierra la primera', async () => {
    const server = createServer({ users, db: makeDb() });
    const p1 = await loginTeacher(false, server);
    const p2 = await openPage({ dir: DIR, server, storage: reopenBrowser(p1.w) });
    const secondShowsLogin = !visible(p2.w, 'appHeader');
    const firstStillIn = visible(p1.w, 'appHeader') && !!(await p1.w.eval('getCurrentSupabaseSession()'));
    const obs = `pestaña nueva: ${secondShowsLogin ? 'pide acceso' : 'entra'} | primera pestaña: ${firstStillIn ? 'sigue con sesión' : 'perdió la sesión'}`;
    if (MODE === 'assert') check(secondShowsLogin && firstStillIn, obs);
    return obs;
  });

  // ---------------- Cerrar sesión y recargar ----------------
  await scenario('Cerrar sesión y recargar (con «Recordar»)', async () => {
    const server = createServer({ users, db: makeDb() });
    const p = await loginTeacher(true, server);
    await p.w.eval('logout()'); await wait(150);
    const logoutCall = server.log.find(e => e.path === '/auth/v1/logout');
    const snap = snapshot(p.w);
    const r = await openPage({ dir: DIR, server, storage: reloadSameTab(p.w) });
    const inside = visible(r.w, 'appHeader');
    const obs = `logout en servidor: ${logoutCall ? logoutCall.search : 'no'} | ${where(snap)} | tras recargar: ${inside ? 'sigue dentro' : 'pide acceso'}`;
    if (MODE === 'assert') {
      check(logoutCall && logoutCall.search.includes('scope=local'), 'no cerró la sesión de Supabase (local)');
      check(!snap.local[TOKEN_KEY] && !snap.session[TOKEN_KEY], 'quedó token: ' + where(snap));
      check(!snap.local.asistencia_user && !snap.session.asistencia_user, 'quedó usuario');
      check(!inside, 'la recarga volvió a entrar');
    }
    return obs;
  });

  await scenario('Cerrar sesión sin conexión y recargar', async () => {
    let off = false;
    const server = createServer({ users, db: makeDb(), offline: { 'POST /auth/v1/logout': () => off } });
    const p = await loginTeacher(true, server);
    off = true;
    await p.w.eval('logout()'); await wait(150);
    const snap = snapshot(p.w);
    const r = await openPage({ dir: DIR, server, storage: reloadSameTab(p.w) });
    const obs = `${where(snap)} | tras recargar: ${visible(r.w, 'appHeader') ? 'sigue dentro' : 'pide acceso'}`;
    if (MODE === 'assert') {
      check(!snap.local[TOKEN_KEY] && !snap.session[TOKEN_KEY], 'quedó token sin conexión');
      check(!visible(r.w, 'appHeader'), 'volvió a entrar');
    }
    return obs;
  });

  // ---------------- Enlace de recuperación ----------------
  const recoveryUrl = () => {
    const now = Math.floor(Date.now() / 1000);
    return `https://asistencia-qr-jj.vercel.app/#access_token=${jwt('auth-al')}&expires_at=${now + 3600}&expires_in=3600&refresh_token=rt-rec&token_type=bearer&type=recovery`;
  };

  async function recoveryFlow(extraStorage) {
    const server = createServer({ users, db: makeDb() });
    const p = await openPage({ dir: DIR, server, url: recoveryUrl(), storage: extraStorage });
    await wait(150);
    const modal = visible(p.w, 'modalResetNewPass');
    const header = visible(p.w, 'appHeader');
    const hashCleared = !p.w.location.hash.includes('access_token');
    const tokenWhere = where(snapshot(p.w));
    p.w.document.getElementById('inputNewPasswordRecovery').value = 'nueva-clave-1';
    await p.w.eval('submitNewPasswordRecovery()'); await wait(150);
    const put = server.log.find(e => e.path === '/auth/v1/user' && e.method === 'PUT');
    const out = server.log.find(e => e.path === '/auth/v1/logout');
    const modalAfter = visible(p.w, 'modalResetNewPass');
    const snapAfter = snapshot(p.w);
    const r = await openPage({ dir: DIR, server, storage: reloadSameTab(p.w) });
    const insideAfterReload = visible(r.w, 'appHeader');
    return { p, modal, header, hashCleared, tokenWhere, put, out, modalAfter, snapAfter, insideAfterReload,
      obs: `modal: ${modal ? 'sí' : 'no'} | panel visible: ${header ? 'sí' : 'no'} | token del enlace: ${tokenWhere} | ` +
           `cambio enviado: ${put ? 'sí (password)' : 'no'} | logout: ${out ? out.search || '(global)' : 'no'} | ` +
           `tras guardar: ${where(snapAfter)} | recargar: ${insideAfterReload ? 'entra como ' + (r.S.currentUser?.name || '?') : 'pide acceso'}` };
  }

  await scenario('Abrir enlace de recuperación y cambiar la contraseña', async () => {
    const f = await recoveryFlow();
    if (MODE === 'assert') {
      check(f.modal && !f.header, 'no se mostró la pantalla de nueva contraseña');
      check(f.put && f.put.body.password === 'nueva-clave-1', 'no se envió la nueva contraseña');
      check(f.out, 'no cerró la sesión temporal');
      check(!f.modalAfter, 'el modal siguió abierto');
      check(!f.snapAfter.local[TOKEN_KEY] && !f.snapAfter.session[TOKEN_KEY], 'quedó el token temporal');
      check(!f.insideAfterReload, 'entró sin iniciar sesión');
    }
    return f.obs;
  });

  await scenario('Enlace de recuperación con otro usuario recordado en el navegador', async () => {
    const server = createServer({ users, db: makeDb() });
    const prev = await loginTeacher(true, server);
    const f = await recoveryFlow({ local: snapshot(prev.w).local });
    if (MODE === 'assert') {
      check(f.modal && !f.header, 'restauró al usuario anterior en vez de mostrar la recuperación');
      check(f.put, 'no envió la contraseña');
      check(!f.insideAfterReload, 'tras recuperar, la recarga entró como el usuario anterior sin token');
    }
    return f.obs;
  });

  // ---------------- Alumno sin «Recordar»: recarga vs. QR en otra pestaña ----------------
  const QR_URL = 'https://asistencia-qr-jj.vercel.app/?grupo=g1&token=QR-ABC&action=scan&lat=22.15&lng=-100.97&radio=100&acc=5';
  const PLAIN_URL = 'https://asistencia-qr-jj.vercel.app/';
  const GPS = { lat: 22.15, lng: -100.97, acc: 10 };
  function activeDb(hooks) {
    return makeDb({ activeSession: { id: 'ses-1', grupo_id: 'g1', token_qr: 'QR-ABC', estado: 'activa', fecha: new Date().toISOString() }, hooks });
  }
  async function loginStudentAt(url, server, storage) {
    const p = await openPage({ dir: DIR, server, url, gps: GPS, storage });
    const d = p.w.document;
    d.getElementById('inputAlumnoMatricula').value = 'KV01';
    d.getElementById('inputAlumnoPass').value = 'clave-alumna';
    d.getElementById('chkRememberAlumno').checked = false;
    d.getElementById('formAlumnoLogin').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
    await wait(300);
    return p;
  }
  function studentStatus(p) {
    const d = p.w.document;
    return {
      inside: visible(p.w, 'appHeader'),
      pase: visible(p.w, 'studentActionBox'),
      // jsdom no implementa innerText (lo que usa la app para este texto): se lee el estado interno.
      gps: ({ verified: 'ubicación verificada', unconfigured: 'el profesor no configuró la ubicación', checking: 'comprobando' })[p.S.gpsVerification.status] || p.S.gpsVerification.status,
      canRegister: visible(p.w, 'studentActionBox') && !d.getElementById('btnStudentRegister').disabled
    };
  }
  async function register(p) {
    p.w.document.getElementById('inputAttendanceCode').value = p.w.eval("getAttendanceCode('QR-ABC')");
    p.w.document.getElementById('btnStudentRegister').click();
    await wait(200);
    return visible(p.w, 'studentSuccessBox');
  }

  await scenario('Alumno (abrió el QR) recarga la misma pestaña durante el pase', async () => {
    const db = activeDb(); const server = createServer({ users, db });
    const p1 = await loginStudentAt(QR_URL, server);
    const before = studentStatus(p1);
    const p2 = await openPage({ dir: DIR, server, url: p1.w.location.href, gps: GPS, storage: reloadSameTab(p1.w) });
    await wait(200);
    const after = studentStatus(p2);
    const ok = after.canRegister ? await register(p2) : false;
    const obs = `antes: ${before.canRegister ? 'puede registrar' : 'no puede'} | tras recargar: ${after.inside ? 'sigue dentro' : 'pide acceso'}, pase ${after.pase ? 'visible' : 'no visible'}, GPS «${after.gps}» | registro tras recargar: ${ok ? 'confirmado' : 'no'} (inserciones: ${db.state.inserts.length})`;
    if (MODE === 'assert') check(before.canRegister && after.inside && after.canRegister && ok && db.state.inserts.length === 1, obs);
    return obs;
  });

  await scenario('Alumno ya dentro escanea el QR con la cámara: se abre otra pestaña', async () => {
    const db = activeDb(); const server = createServer({ users, db });
    const tab1 = await loginStudentAt(PLAIN_URL, server);
    await wait(200);
    const t1 = studentStatus(tab1);
    // La cámara abre el enlace en una pestaña nueva: no hereda sessionStorage, solo localStorage.
    const tab2 = await openPage({ dir: DIR, server, url: QR_URL, gps: GPS, storage: reopenBrowser(tab1.w) });
    const t2Before = studentStatus(tab2);
    const tab2In = await loginStudentAt(QR_URL, server, snapshot(tab2.w));
    await wait(200);
    const t2 = studentStatus(tab2In);
    const ok = t2.canRegister ? await register(tab2In) : false;
    const tab1Still = visible(tab1.w, 'appHeader') && !!(await tab1.w.eval('getCurrentSupabaseSession()'));
    const obs = `pestaña original: dentro, GPS «${t1.gps}», ${t1.canRegister ? 'puede registrar' : 'NO puede registrar'} | ` +
                `pestaña del QR: ${t2Before.inside ? 'entra sola' : 'pide iniciar sesión'}; tras entrar: GPS «${t2.gps}», registro ${ok ? 'confirmado' : 'no'} | ` +
                `pestaña original después: ${tab1Still ? 'conserva su sesión' : 'perdió la sesión'}`;
    if (MODE === 'assert') {
      check(!t2Before.inside, 'la pestaña del QR entró sin iniciar sesión');
      check(t2.canRegister && ok, 'no pudo registrar desde la pestaña del QR');
      check(tab1Still, 'la pestaña original perdió la sesión');
    }
    return obs;
  });

  // ---------------- Recuperación interrumpida y enlaces con error ----------------
  await scenario('Recuperación interrumpida por una recarga', async () => {
    const server = createServer({ users, db: makeDb() });
    const now = Math.floor(Date.now() / 1000);
    const url = `https://asistencia-qr-jj.vercel.app/#access_token=${jwt('auth-al')}&expires_at=${now + 3600}&expires_in=3600&refresh_token=rt&token_type=bearer&type=recovery`;
    const p = await openPage({ dir: DIR, server, url });
    await wait(150);
    const modal1 = visible(p.w, 'modalResetNewPass');
    const r = await openPage({ dir: DIR, server, url: p.w.location.href, storage: reloadSameTab(p.w) });
    const snap = snapshot(r.w);
    const obs = `antes: modal ${modal1 ? 'sí' : 'no'} | tras recargar: modal ${visible(r.w, 'modalResetNewPass') ? 'sí' : 'no'}, panel ${visible(r.w, 'appHeader') ? 'sí' : 'no'}, token temporal ${snap.session[TOKEN_KEY] || snap.local[TOKEN_KEY] ? 'sigue guardado' : 'borrado'}`;
    if (MODE === 'assert') check(modal1 && !visible(r.w, 'appHeader') && !snap.session[TOKEN_KEY] && !snap.local[TOKEN_KEY], obs);
    return obs + ' (hay que pedir un enlace nuevo; explicarlo es pendiente de la fase de contraseñas)';
  });

  for (const [label, hash, expect] of [
    ['vencido o usado', '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', /venció o ya se usó/],
    ['con otro error', '#error=server_error&error_description=Unable+to+exchange', /No se pudo validar el enlace/]
  ]) {
    await scenario(`Enlace de recuperación ${label}`, async () => {
      const server = createServer({ users, db: makeDb() });
      const p = await openPage({ dir: DIR, server, url: 'https://asistencia-qr-jj.vercel.app/' + hash });
      await wait(100);
      const notice = p.w.document.getElementById('authLinkNotice');
      const text = notice ? notice.textContent.trim() : '';
      const shown = notice && !notice.classList.contains('hidden');
      const cleaned = !p.w.location.href.includes('error');
      const r = await openPage({ dir: DIR, server, url: p.w.location.href, storage: reloadSameTab(p.w) });
      const again = visible(r.w, 'authLinkNotice');
      const obs = `formulario de nueva contraseña: ${visible(p.w, 'modalResetNewPass') ? 'se abre' : 'no se abre'} | aviso: ${shown ? '«' + text + '»' : 'ninguno'} | dirección limpia: ${cleaned ? 'sí' : 'no'} | al recargar: ${again ? 'el aviso reaparece' : 'sin aviso'}`;
      if (MODE === 'assert') check(!visible(p.w, 'modalResetNewPass') && shown && expect.test(text) && cleaned && !again, obs);
      return obs;
    });
  }

  await scenario('Enlace con ?code= (flujo PKCE) sigue abriendo el formulario, como antes', async () => {
    const server = createServer({ users, db: makeDb() });
    const p = await openPage({ dir: DIR, server, url: 'https://asistencia-qr-jj.vercel.app/?code=abc123' });
    await wait(100);
    const obs = `formulario: ${visible(p.w, 'modalResetNewPass') ? 'se abre' : 'no se abre'} | aviso de error: ${visible(p.w, 'authLinkNotice') ? 'sí' : 'no'}`;
    if (MODE === 'assert') check(visible(p.w, 'modalResetNewPass') && !visible(p.w, 'authLinkNotice'), obs);
    return obs;
  });

  // ---------------- Registro de asistencia ----------------
  async function studentPage(hooks) {
    const active = { id: 'ses-1', grupo_id: 'g1', token_qr: 'QR-ABC', estado: 'activa', fecha: new Date().toISOString() };
    const db = makeDb({ activeSession: active, hooks });
    const server = createServer({ users, db });
    // URL como la del QR: aporta la ubicación del salón (regla sin cambios).
    const url = 'https://asistencia-qr-jj.vercel.app/?grupo=g1&token=QR-ABC&action=scan&lat=22.15&lng=-100.97&radio=100&acc=5';
    const p = await openPage({ dir: DIR, server, url, gps: { lat: 22.15, lng: -100.97, acc: 10 } });
    const d = p.w.document;
    d.getElementById('inputAlumnoMatricula').value = 'KV01';
    d.getElementById('inputAlumnoPass').value = 'clave-alumna';
    d.getElementById('formAlumnoLogin').dispatchEvent(new p.w.Event('submit', { cancelable: true }));
    await wait(300);
    check(visible(p.w, 'studentActionBox'), 'no apareció el pase activo para el alumno');
    const btn = d.getElementById('btnStudentRegister');
    check(!btn.disabled, 'el botón quedó deshabilitado (GPS: ' + d.getElementById('txtGpsStatus').textContent + ')');
    d.getElementById('inputAttendanceCode').value = p.w.eval("getAttendanceCode('QR-ABC')");
    return { ...p, db, server, btn, d };
  }
  const errText = (d) => (d.getElementById('studentAttendanceError')?.textContent || '').trim();

  await scenario('Registrar asistencia con éxito', async () => {
    const p = await studentPage();
    p.btn.click(); await wait(150);
    const ok = visible(p.w, 'studentSuccessBox');
    if (MODE === 'assert') check(ok && p.db.state.inserts.length === 1, `confirmación: ${ok}, inserciones: ${p.db.state.inserts.length}`);
    return `confirmación: ${ok ? 'sí' : 'no'} | inserciones: ${p.db.state.inserts.length}`;
  });

  await scenario('Registrar asistencia con error del servidor (500)', async () => {
    const p = await studentPage({ 'asistencias.POST': () => ({ status: 500, body: { code: 'XX000', message: 'internal error' } }) });
    p.btn.click(); await wait(150);
    const ok = visible(p.w, 'studentSuccessBox');
    const obs = `confirmación: ${ok ? 'SÍ (falsa)' : 'no'} | aviso: ${errText(p.d) || p.d.getElementById('toastContainer').textContent.trim()}`;
    if (MODE === 'assert') {
      check(!ok, 'mostró confirmación falsa');
      check(/No se pudo guardar tu asistencia/.test(errText(p.d)), 'sin aviso comprensible');
      check(!p.btn.disabled, 'el botón quedó bloqueado; no se puede reintentar');
    }
    return obs;
  });

  await scenario('Registrar asistencia sin conexión', async () => {
    const p = await studentPage({ 'asistencias.POST': () => { throw new TypeError('Failed to fetch'); } });
    p.btn.click(); await wait(150);
    const ok = visible(p.w, 'studentSuccessBox');
    const obs = `confirmación: ${ok ? 'SÍ (falsa)' : 'no'} | aviso: ${errText(p.d) || '(solo consola)'}`;
    if (MODE === 'assert') check(!ok && /no hay conexión/.test(errText(p.d)), obs);
    return obs;
  });

  await scenario('Registrar asistencia: duplicado existente (409/23505)', async () => {
    const p = await studentPage({
      'asistencias.POST': () => ({ status: 409, body: { code: '23505', message: 'duplicate key value violates unique constraint' } }),
      'asistencias.GET': ({ params }) => params.get('sesion_id') ? { data: [{ id: 'a1', estado: 'presente', fecha_registro: new Date().toISOString() }] } : null
    });
    p.btn.click(); await wait(200);
    const ok = visible(p.w, 'studentSuccessBox');
    const toast = p.d.getElementById('toastContainer').textContent;
    if (MODE === 'assert') check(ok && /ya estaba registrada/.test(toast), `confirmación ${ok}, aviso ${toast}`);
    return `confirmación: ${ok ? 'sí' : 'no'} | aviso: ${toast.trim()}`;
  });

  await scenario('Registrar asistencia: doble toque', async () => {
    let release;
    const p = await studentPage({ 'asistencias.POST': ({ body, state }) => new Promise(r => { release = () => { state.inserts.push(body); r({ data: [] }); }; }) });
    p.btn.click();
    await wait(30);
    const busy = p.btn.disabled;
    const label = p.btn.textContent.trim();
    p.btn.click(); p.btn.click();
    p.w.eval('studentRegisterAttendance()'); // también una llamada directa
    await wait(30);
    const pending = p.server.log.filter(e => e.path === '/rest/v1/asistencias' && e.method === 'POST').length;
    release && release(); await wait(150);
    const obs = `durante el guardado: botón ${busy ? 'bloqueado' : 'activo'} («${label}») | peticiones de guardado: ${pending}`;
    if (MODE === 'assert') {
      check(busy && /Guardando/.test(label), obs);
      check(pending === 1, obs);
      check(visible(p.w, 'studentSuccessBox'), 'no confirmó al terminar');
    }
    return obs;
  });

  // ---------------- Apóstrofos y HTML ----------------
  await scenario('Nombres y materias con apóstrofos y HTML (profesor y alumno)', async () => {
    const active = { id: 'ses-1', grupo_id: 'g1', token_qr: 'QR-ABC', estado: 'cerrada', fecha: new Date().toISOString() };
    const db = makeDb({ hooks: { 'sesiones.GET': ({ params }) => params.get('estado') ? { data: [] } : { data: [active] } } });
    const server = createServer({ users, db });
    const p = await loginTeacher(false, server);
    p.w.__xss = 0;
    const d = p.w.document;
    const where = {};
    p.w.eval("navigateTab('clase')"); await wait(50);
    where.clase = d.getElementById('tblAsistenciaBody');
    p.w.eval("navigateTab('gestion')"); await wait(50);
    where.materias = d.getElementById('groupCardsContainer'); where.lista = d.getElementById('tblRosterBody');
    p.w.eval("navigateTab('reportes')"); await wait(150);
    where.reportes = d.getElementById('reportGroupCardsContainer'); where.acumulado = d.getElementById('tblReportsBody');
    where.matriz = d.getElementById('tblMatrixBody'); where.sesiones = d.getElementById('tblSessionsManageBody');
    // Botones: dar de baja y eliminar materia reciben los datos correctos
    let confirmText = '';
    p.w.confirm = (t) => { confirmText = t; return false; };
    p.w.eval("navigateTab('gestion')"); await wait(50);
    d.querySelector('#groupCardsContainer [data-action="delete-group"]').click();
    const injected = Object.entries(where).filter(([, el]) => el.querySelector('img, script, b, i:not(.fa-solid)')).map(([k]) => k);
    const shown = d.getElementById('tblRosterBody').textContent.includes(`O'Connor <b>negrita</b>`) &&
                  d.getElementById('groupCardsContainer').textContent.includes(`d'arte <img`);
    const obs = `HTML interpretado en: ${injected.join(', ') || 'ninguna vista'} | texto literal visible: ${shown ? 'sí' : 'no'} | ` +
                `confirmación de eliminar recibe el nombre completo: ${confirmText.includes(MATERIA) ? 'sí' : 'no'} | script ejecutado: ${p.w.__xss ? 'sí' : 'no'}`;
    if (MODE === 'assert') {
      check(injected.length === 0, obs);
      check(shown && confirmText.includes(MATERIA) && !p.w.__xss, obs);
    }
    return obs;
  });

  for (const [st, name, obs] of results) console.log(`${st} | ${name}\n     ${obs}`);
  const fails = results.filter(r => r[0] === 'FALLA').length;
  console.log(`\n${results.filter(r => r[0] === 'OK').length}/${results.length} recorridos correctos`);
  process.exit(fails ? 1 : 0);
})();
