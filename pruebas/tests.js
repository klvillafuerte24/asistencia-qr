const assert = require('assert');
const { loadApp, tick } = require('./harness');

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['OK', name]); }
  catch (e) { results.push(['FALLA', name, e.message]); }
}

const XSS_MATERIA = `Taller d'arte <img src=x onerror="window.__xss=1">`;
const XSS_NOMBRE = `María O'Connor <script>window.__xss=2</script><img src=x onerror="window.__xss=3">`;

// Respuestas base de la "base de datos" simulada.
function baseResponder(overrides = {}) {
  return (key, q) => {
    if (overrides[key]) return overrides[key](q);
    if (key === 'profesores.select') return { data: { id: 'prof-1', user_id: 'auth-prof', nombre: 'Ana Ruiz', email: 'ana@x.mx' }, error: null };
    if (key === 'grupos.select') return { data: [{ id: 'g1', nombre_materia: XSS_MATERIA, nombre_grupo: `1'B`, periodo: 'FIS1B', profesor_id: 'prof-1' }], error: null };
    if (key === 'alumnos.select') return { data: [{ id: 'al-1', user_id: 'auth-al', nombre_completo: XSS_NOMBRE, matricula: 'KV01', email: 'm@x.mx' }], error: null };
    if (key === 'inscripciones.select') return { data: [{ grupo_id: 'g1', alumno_id: 'al-1' }], error: null };
    if (key === 'sesiones.select') return { data: q.single ? null : [], error: null };
    if (key === 'asistencias.select') return { data: [], error: null };
    if (key === 'auth.signIn') return { userId: 'auth-prof' };
    return null;
  };
}

// Deja la pantalla del alumno lista para registrar con una sesión activa.
async function studentReady(overrides) {
  const app = await loadApp({ responder: baseResponder(overrides) });
  const { w, S } = app;
  S.currentUser = { id: 'al-1', userId: 'auth-al', name: 'María', matricula: 'KV01', role: 'alumno' };
  await w.eval('loadGroupsData()');
  w.eval('finalizeLogin(false)');
  await tick();
  S.sessionActive = true; S.sessionId = 'ses-1'; S.sessionToken = 'QR-ABC'; S.selectedGroupId = 'g1';
  S.schoolLocation = { lat: 1, lng: 1, radiusM: 100, accuracyM: 5 };
  const prep = () => {
    Object.assign(S.gpsVerification, { status: 'verified', verified: true, checkedAt: Date.now() });
    w.document.getElementById('inputAttendanceCode').value = w.eval("getAttendanceCode('QR-ABC')");
  };
  await w.eval('renderStudentPortal()'); await tick();
  prep();
  return { ...app, prep };
}
const visible = (w, id) => !w.document.getElementById(id).classList.contains('hidden');
const inserts = (mock) => mock.calls.filter(c => c.type === 'db' && c.table === 'asistencias' && c.op === 'insert');

(async () => {
  // ---------- Punto 1 ----------
  await test('1. Sin modal ni funciones de "Restablecer clave" falso', async () => {
    const { w, S } = await loadApp({ responder: baseResponder() });
    assert.strictEqual(w.document.getElementById('modalResetPass'), null);
    assert.strictEqual(typeof w.saveResetStudentPassword, 'undefined');
    S.currentUser = { id: 'prof-1', name: 'Ana', role: 'profesor' };
    await w.eval('loadGroupsData()'); S.selectedGroupId = 'g1';
    w.eval('renderManagementView()');
    const roster = w.document.getElementById('tblRosterBody');
    assert.strictEqual(roster.querySelectorAll('.fa-key').length, 0, 'aún hay botón de llave');
    assert.strictEqual(roster.querySelectorAll('[data-action="remove-student"]').length, 1);
  });

  // ---------- Punto 2 ----------
  await test('2a. Guardado correcto: confirma solo tras respuesta OK', async () => {
    const { w, S, mock } = await studentReady();
    await w.eval('studentRegisterAttendance()'); await tick();
    assert.strictEqual(inserts(mock).length, 1);
    assert.ok(visible(w, 'studentSuccessBox'), 'no se mostró la confirmación');
    assert.ok(!visible(w, 'studentAttendanceError'));
    assert.strictEqual(S.groups[0].alumnos[0].estado, 'presente');
  });

  await test('2b. Error del servidor: no confirma y muestra error comprensible', async () => {
    const { w, S } = await studentReady({ 'asistencias.insert': () => ({ error: { code: 'XX000', message: 'boom' } }) });
    await w.eval('studentRegisterAttendance()'); await tick();
    assert.ok(!visible(w, 'studentSuccessBox'), 'se mostró confirmación falsa');
    assert.ok(visible(w, 'studentAttendanceError'));
    assert.match(w.document.getElementById('studentAttendanceError').textContent, /No se pudo guardar tu asistencia/);
    assert.strictEqual(S.groups[0].alumnos[0].estado, 'falta');
    const btn = w.document.getElementById('btnStudentRegister');
    assert.match(btn.textContent, /REGISTRAR MI ASISTENCIA/, 'el botón no recuperó su texto');
    assert.strictEqual(btn.disabled, false, 'el botón quedó bloqueado tras el error');
  });

  await test('2c. Caída de red (excepción): mensaje de conexión, sin confirmación', async () => {
    const { w, S } = await studentReady({ 'asistencias.insert': () => { throw new TypeError('Failed to fetch'); } });
    await w.eval('studentRegisterAttendance()'); await tick();
    assert.ok(!visible(w, 'studentSuccessBox'));
    assert.match(w.document.getElementById('studentAttendanceError').textContent, /no hay conexión/);
    assert.strictEqual(S.groups[0].alumnos[0].estado, 'falta');
  });

  await test('2d. Error de red devuelto por Supabase (sin excepción)', async () => {
    const { w } = await studentReady({ 'asistencias.insert': () => ({ error: { message: 'TypeError: Failed to fetch' } }) });
    await w.eval('studentRegisterAttendance()'); await tick();
    assert.ok(!visible(w, 'studentSuccessBox'));
    assert.match(w.document.getElementById('studentAttendanceError').textContent, /no hay conexión/);
  });

  await test('2e. Permiso denegado (42501): mensaje de permisos', async () => {
    const { w } = await studentReady({ 'asistencias.insert': () => ({ error: { code: '42501', message: 'rls' } }) });
    await w.eval('studentRegisterAttendance()'); await tick();
    assert.match(w.document.getElementById('studentAttendanceError').textContent, /falta de permisos/);
  });

  await test('2f. Duplicado con registro existente: "ya estaba registrada"', async () => {
    const { w } = await studentReady({
      'asistencias.insert': () => ({ error: { code: '23505', message: 'duplicate' } }),
      'asistencias.select': (q) => q.filters.some(f => f[1] === 'sesion_id')
        ? { data: [{ id: 'a1', estado: 'presente', fecha_registro: new Date().toISOString() }], error: null }
        : { data: [], error: null }
    });
    await w.eval('studentRegisterAttendance()'); await tick();
    assert.ok(visible(w, 'studentSuccessBox'));
    const toasts = w.document.getElementById('toastContainer').textContent;
    assert.match(toasts, /ya estaba registrada/);
  });

  await test('2g. Duplicado sin registro visible: no confirma', async () => {
    const { w } = await studentReady({ 'asistencias.insert': () => ({ error: { code: '23505', message: 'duplicate' } }) });
    await w.eval('studentRegisterAttendance()'); await tick();
    assert.ok(!visible(w, 'studentSuccessBox'));
    assert.ok(visible(w, 'studentAttendanceError'));
  });

  await test('2h. Doble toque mientras guarda: una sola inserción y botón bloqueado', async () => {
    let release;
    const { w, mock } = await studentReady({
      'asistencias.insert': () => new Promise(r => { release = () => r({ error: null }); })
    });
    const p1 = w.eval('studentRegisterAttendance()');
    await tick(5);
    const btn = w.document.getElementById('btnStudentRegister');
    assert.strictEqual(btn.disabled, true, 'el botón no se bloqueó');
    assert.match(btn.textContent, /Guardando/);
    // Una verificación de GPS a mitad del guardado no debe reactivar el botón.
    w.eval("setStudentGpsUi('verified', 'ok', 'success')");
    assert.strictEqual(btn.disabled, true, 'el GPS reactivó el botón durante el guardado');
    const p2 = w.eval('studentRegisterAttendance()');
    btn.click();
    await tick(5);
    release(); await p1; await p2; await tick();
    assert.strictEqual(inserts(mock).length, 1, `hubo ${inserts(mock).length} inserciones`);
    assert.ok(visible(w, 'studentSuccessBox'));
  });

  await test('2i. Código incorrecto: error visible, sin inserción', async () => {
    const { w, mock } = await studentReady();
    w.document.getElementById('inputAttendanceCode').value = '0000' === w.eval("getAttendanceCode('QR-ABC')") ? '1111' : '0000';
    await w.eval('studentRegisterAttendance()'); await tick();
    assert.strictEqual(inserts(mock).length, 0);
    assert.match(w.document.getElementById('studentAttendanceError').textContent, /código del salón es incorrecto/);
  });

  // ---------- Punto 3 ----------
  async function teacherLoggedIn(remember, overrides) {
    const app = await loadApp({ responder: baseResponder(overrides) });
    const { w } = app;
    w.document.getElementById('inputDocenteEmail').value = 'ana@x.mx';
    w.document.getElementById('inputDocentePass').value = 'secreta1';
    w.document.getElementById('chkRememberDocente').checked = remember;
    await w.eval('submitDocenteLogin({ preventDefault(){} })'); await tick();
    return app;
  }

  await test('3a. Sin "Recordar": usuario y token en sessionStorage, nada permanente', async () => {
    const { w, mock } = await teacherLoggedIn(false);
    assert.ok(visible(w, 'appHeader'), 'no entró');
    assert.ok(w.sessionStorage.getItem(mock.TOKEN_KEY));
    assert.ok(w.sessionStorage.getItem('asistencia_user'));
    assert.strictEqual(w.localStorage.getItem(mock.TOKEN_KEY), null);
    assert.strictEqual(w.localStorage.getItem('asistencia_user'), null);
  });

  await test('3b. Con "Recordar": usuario y token en localStorage', async () => {
    const { w, mock } = await teacherLoggedIn(true);
    assert.ok(w.localStorage.getItem(mock.TOKEN_KEY));
    assert.ok(w.localStorage.getItem('asistencia_user'));
    assert.strictEqual(w.sessionStorage.getItem(mock.TOKEN_KEY), null);
  });

  await test('3c. Logout: signOut local, almacenamiento limpio, formularios vacíos', async () => {
    const { w, mock, S } = await teacherLoggedIn(true);
    await w.eval('logout()'); await tick();
    const so = mock.calls.filter(c => c.type === 'signOut');
    assert.strictEqual(so.length, 1);
    assert.strictEqual(so[0].opts.scope, 'local');
    for (const st of [w.localStorage, w.sessionStorage]) {
      assert.strictEqual(st.getItem(mock.TOKEN_KEY), null);
      assert.strictEqual(st.getItem('asistencia_user'), null);
    }
    assert.strictEqual(w.localStorage.getItem('asistencia_remember'), null);
    assert.strictEqual(S.currentUser, null);
    assert.ok(visible(w, 'view-login'));
    assert.strictEqual(w.document.getElementById('inputDocenteEmail').value, '');
  });

  await test('3d. Logout sin conexión: el token se borra igualmente', async () => {
    const { w, mock } = await teacherLoggedIn(true, { 'auth.signOut': () => ({ error: { message: 'Failed to fetch' } }) });
    await w.eval('logout()'); await tick();
    assert.strictEqual(w.localStorage.getItem(mock.TOKEN_KEY), null);
    assert.strictEqual(w.sessionStorage.getItem(mock.TOKEN_KEY), null);
  });

  await test('3e. Logout con pase activo: cierra la sesión en BD sin mostrar el resumen', async () => {
    const { w, mock, S } = await teacherLoggedIn(false);
    S.selectedGroupId = 'g1'; S.sessionActive = true; S.sessionId = 'ses-9';
    await w.eval('logout()'); await tick();
    const upd = mock.calls.find(c => c.type === 'db' && c.table === 'sesiones' && c.op === 'update' && c.filters.some(f => f[2] === 'ses-9'));
    assert.ok(upd, 'no se cerró la sesión en la BD');
    assert.strictEqual(upd.payload.estado, 'cerrada');
    assert.ok(!visible(w, 'modalSummaryClose'), 'el resumen apareció sobre la pantalla de acceso');
    assert.strictEqual(w.eval('state.sessionActive'), false);
  });

  await test('3f. Recarga con "Recordar" y token válido del mismo usuario: restaura', async () => {
    const user = JSON.stringify({ id: 'prof-1', userId: 'auth-prof', name: 'Ana', role: 'profesor' });
    const { w } = await loadApp({ responder: baseResponder(), prefill: { local: {
      asistencia_user: user, asistencia_remember: '1', 'sb-test-auth-token': JSON.stringify({ user: { id: 'auth-prof' } })
    } } });
    await tick(50);
    assert.ok(visible(w, 'appHeader'), 'no restauró la sesión');
  });

  await test('3g. Recarga con datos de app pero sin token de Supabase: pide iniciar sesión', async () => {
    const user = JSON.stringify({ id: 'prof-1', userId: 'auth-prof', name: 'Ana', role: 'profesor' });
    const { w } = await loadApp({ responder: baseResponder(), prefill: { local: { asistencia_user: user, asistencia_remember: '1' } } });
    await tick(50);
    assert.ok(!visible(w, 'appHeader'), 'entró sin sesión de Supabase');
    assert.strictEqual(w.localStorage.getItem('asistencia_user'), null);
  });

  await test('3h. Recarga con token de otro usuario: no restaura y cierra ese token', async () => {
    const user = JSON.stringify({ id: 'prof-1', userId: 'auth-prof', name: 'Ana', role: 'profesor' });
    const { w, mock } = await loadApp({ responder: baseResponder(), prefill: { local: {
      asistencia_user: user, asistencia_remember: '1', 'sb-test-auth-token': JSON.stringify({ user: { id: 'otro' } })
    } } });
    await tick(50);
    assert.ok(!visible(w, 'appHeader'));
    assert.ok(mock.calls.some(c => c.type === 'signOut'));
  });

  await test('3i. Usuario anterior con "Recordar" (sin marca nueva): conserva preferencia', async () => {
    const user = JSON.stringify({ id: 'prof-1', userId: 'auth-prof', name: 'Ana', role: 'profesor' });
    const { w } = await loadApp({ responder: baseResponder(), prefill: { local: {
      asistencia_user: user, 'sb-test-auth-token': JSON.stringify({ user: { id: 'auth-prof' } })
    } } });
    await tick(50);
    assert.ok(visible(w, 'appHeader'));
    assert.strictEqual(w.localStorage.getItem('asistencia_remember'), '1');
  });

  await test('3j. Supabase emite SIGNED_OUT: la app sale sin volver a llamar signOut', async () => {
    const { w, mock } = await teacherLoggedIn(false);
    mock.fireAuth('SIGNED_OUT'); await tick(30);
    assert.ok(visible(w, 'view-login'));
    assert.strictEqual(mock.calls.filter(c => c.type === 'signOut').length, 0);
    assert.match(w.document.getElementById('toastContainer').textContent, /Tu sesión terminó/);
  });

  await test('3k. Contraseña válida pero sin perfil de profesor: no queda sesión abierta', async () => {
    const { w, mock } = await teacherLoggedIn(false, { 'profesores.select': () => ({ data: null, error: null }) });
    assert.ok(!visible(w, 'appHeader'));
    assert.ok(mock.calls.some(c => c.type === 'signOut'));
    assert.strictEqual(await w.eval('getCurrentSupabaseSession()'), null);
  });

  // ---------- Punto 4 ----------
  await test('4a. Datos con HTML y apóstrofos se muestran como texto en todas las vistas', async () => {
    const { w, S } = await loadApp({ responder: baseResponder() });
    w.__xss = 0;
    S.currentUser = { id: 'prof-1', name: 'Ana', role: 'profesor' };
    await w.eval('loadGroupsData()'); S.selectedGroupId = 'g1'; S.reportGroupId = 'g1';
    w.eval('renderManagementView(); renderLiveList(); populateReportGroupSelector();');
    await w.eval('renderReports()');
    S.currentUser = { id: 'al-1', name: 'M', role: 'alumno' };
    await w.eval('renderStudentPortal()');
    w.eval(`showToast(${JSON.stringify(XSS_NOMBRE)}, 'error')`);
    await tick(30);
    const ids = ['groupCardsContainer', 'tblRosterBody', 'tblAsistenciaBody', 'reportGroupCardsContainer',
      'tblReportsBody', 'tblMatrixBody', 'studentEnrolledGroupsList', 'toastContainer'];
    for (const id of ids) {
      const el = w.document.getElementById(id);
      assert.strictEqual(el.querySelectorAll('img, script').length, 0, `se insertó HTML en #${id}`);
    }
    assert.ok(w.document.getElementById('tblRosterBody').textContent.includes(`O'Connor <script>`));
    assert.ok(w.document.getElementById('groupCardsContainer').textContent.includes(`d'arte <img`));
    assert.strictEqual(w.__xss, 0);
  });

  await test('4b. Botones reciben id y nombre con apóstrofo sin romperse', async () => {
    const { w, S } = await loadApp({ responder: baseResponder() });
    S.currentUser = { id: 'prof-1', name: 'Ana', role: 'profesor' };
    await w.eval('loadGroupsData()'); S.selectedGroupId = 'g1';
    const got = {};
    w.removeStudentFromGroup = (id) => { got.remove = id; };
    w.deleteGroupFromSupabase = (id, name) => { got.del = [id, name]; };
    w.manualSetAttendance = (id, st) => { got.manual = [id, st]; };
    w.unenrollStudentFromGroup = (id, name) => { got.unenroll = [id, name]; };
    w.eval('renderManagementView(); renderLiveList();');
    w.document.querySelector('#tblRosterBody [data-action="remove-student"]').click();
    w.document.querySelector('#groupCardsContainer [data-action="delete-group"]').click();
    w.document.querySelector('#tblAsistenciaBody [data-action="toggle-attendance"]').click();
    S.currentUser = { id: 'al-1', name: 'M', role: 'alumno' };
    await w.eval('renderStudentPortal()');
    w.document.querySelector('#studentEnrolledGroupsList [data-action="unenroll"]').click();
    assert.strictEqual(got.remove, 'al-1');
    assert.deepStrictEqual(got.del, ['g1', XSS_MATERIA]);
    assert.deepStrictEqual(got.manual, ['al-1', 'presente']);
    assert.deepStrictEqual(got.unenroll, ['g1', XSS_MATERIA]);
    // Eliminar materia no debe seleccionar la tarjeta (stopPropagation).
  });

  await test('4c. Botón borrar sesión recibe el id correcto', async () => {
    const { w, S } = await loadApp({ responder: baseResponder({
      'sesiones.select': (q) => q.single ? { data: null, error: null }
        : { data: [{ id: `s'1`, grupo_id: 'g1', fecha: new Date().toISOString(), estado: 'cerrada', token_qr: '<b>x</b>' }], error: null }
    }) });
    S.currentUser = { id: 'prof-1', name: 'Ana', role: 'profesor' };
    await w.eval('loadGroupsData()'); S.reportGroupId = 'g1';
    let got; w.deleteSessionFromSupabase = (id) => { got = id; };
    await w.eval('renderReports()');
    const body = w.document.getElementById('tblSessionsManageBody');
    assert.strictEqual(body.querySelectorAll('b').length, 0);
    body.querySelector('[data-action="delete-session"]').click();
    assert.strictEqual(got, `s'1`);
    assert.strictEqual(body.querySelector('.chk-session').value, `s'1`);
  });

  for (const r of results) console.log(r.join(' | '));
  const fails = results.filter(r => r[0] !== 'OK').length;
  console.log(`\n${results.length - fails}/${results.length} pruebas correctas`);
  process.exit(fails ? 1 : 0);
})();
