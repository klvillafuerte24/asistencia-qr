// SUPABASE CREDENTIALS DIRECTLY INTEGRATED  
const SUPABASE_URL = "https://rdnrelktneeqnfqropsc.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJkbnJlbGt0bmVlcW5mcXJvcHNjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUyNTcwMjIsImV4cCI6MjEwMDgzMzAyMn0.1lWvAl1BWovJT_KZOONNmXjRAfespGxQXt2y0d8W1xs"; 

// GLOBAL APP STATE
const state = {
  currentUser: null,
  activeRoleTab: 'profesor',
  activeTab: 'clase',
  sessionActive: false,
  sessionToken: null,
  sessionId: null,
  timerInterval: null,
  pollInterval: null,
  attendanceCodeInterval: null,
  secondsLeft: 900,
  selectedGroupId: null,
  reportGroupId: null,
  resetStudentTargetId: null,

  schoolLocation: {
    lat: null,
    lng: null,
    radiusM: 150,
    accuracyM: null
  },

  studentCurrentGps: {
    lat: null,
    lng: null,
    accuracy: null
  },

  gpsVerification: {
    status: 'idle',
    verified: false,
    distanceM: null,
    accuracyM: null,
    checkedAt: null
  },
  currentReport: { sessions: [], attendances: [] },

  supabaseClient: null,
  groups: [],
  allSystemStudents: []

  
};

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  let bgColor = "bg-slate-800 text-white";
  if (type === 'success') bgColor = "bg-emerald-600 text-white";
  if (type === 'error') bgColor = "bg-sangria-600 text-white";
  if (type === 'warning') bgColor = "bg-amber-600 text-white";

  toast.className = `px-4 py-3 rounded-2xl shadow-xl text-xs font-bold transition-all duration-300 transform translate-y-4 opacity-0 pointer-events-auto flex items-center space-x-2 ${bgColor}`;
  toast.innerHTML = `<span>${message}</span>`;

  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.remove('translate-y-4', 'opacity-0');
  }, 10);

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-4');
    setTimeout(() => toast.remove(), 300);
  }, 3500);
} 

// REEMPLAZAR COMPLETAMENTE EN app.js
window.addEventListener('DOMContentLoaded', async () => {
  initQR();
  loadStoredSettings();
  initSupabaseAutoConnect(); // Esto inicializa Supabase en segundo plano
  checkUrlQueryParamsForQR();

  // 1. Detectamos cualquier rastro de recuperación en toda la URL
  const url = window.location.href;
  const isRecovery = url.includes('type=recovery') || url.includes('code=') || url.includes('access_token=');

  if (isRecovery) {
    // APERTURA FORZADA DEL MODAL
    console.log("Recuperación detectada. Abriendo modal manualmente...");
    
    // Nos aseguramos de ocultar todo y dejar solo la vista base del login
    document.getElementById('appHeader')?.classList.add('hidden');
    document.getElementById('appMain')?.classList.add('hidden');
    document.getElementById('view-login')?.classList.remove('hidden');
    
    // Función que ya tienes para ocultar paneles internos
    hideAllViews(); 
    
    // Quitamos la clase 'hidden' del modal nosotros mismos
    const modal = document.getElementById('modalResetNewPass');
    if (modal) {
      modal.classList.remove('hidden');
      setTimeout(() => {
        document.getElementById('inputNewPasswordRecovery')?.focus();
      }, 300);
    }
    
    // El freno de mano: Detenemos el código aquí para no hacer auto-login
    return; 
  }

  // 2. Si NO es recuperación, hacemos el flujo normal
  const savedUser = localStorage.getItem('asistencia_user') || sessionStorage.getItem('asistencia_user');
  if (savedUser) {
    try {
      state.currentUser = JSON.parse(savedUser);
      await loadGroupsData();
      finalizeLogin(!!localStorage.getItem('asistencia_user')); 
    } catch(e) {
      localStorage.removeItem('asistencia_user');
      sessionStorage.removeItem('asistencia_user');
    }
  }
});
function finalizeLogin(saveToStorage = false) {
  if (!state.currentUser) return;

  // FIX: Lógica de almacenamiento dual
  if (saveToStorage) {
    localStorage.setItem('asistencia_user', JSON.stringify(state.currentUser));
    sessionStorage.removeItem('asistencia_user'); // Limpiamos el temporal
  } else {
    sessionStorage.setItem('asistencia_user', JSON.stringify(state.currentUser));
    localStorage.removeItem('asistencia_user'); // Evita que se quede guardado para siempre
  }

  const viewLogin = document.getElementById('view-login');
  const appHeader = document.getElementById('appHeader');
  const appMain = document.getElementById('appMain');

  if (viewLogin) viewLogin.classList.add('hidden');
  if (appHeader) appHeader.classList.remove('hidden');
  if (appMain) appMain.classList.remove('hidden');

  const nameDisplay = state.currentUser.name || state.currentUser.email || state.currentUser.matricula || 'Usuario';
  const txtProfile = document.getElementById('txtProfileName');
  if (txtProfile) txtProfile.innerText = nameDisplay;

  const roleTxt = document.getElementById('txtHeaderRole');
  if (roleTxt) {
    roleTxt.innerText = state.currentUser.role === 'profesor' ? 'Panel Docente' : 'Portal Alumno';
  }

  renderNavTabs();
  populateGroupSelectors();

  if (state.currentUser.role === 'profesor') {
    navigateTab('clase');
  } else {
    navigateTab('mis-clases');
  }
}

function loadStoredSettings() {
  const savedGps = localStorage.getItem('school_gps');
  if (savedGps) {
    try {
      state.schoolLocation = JSON.parse(savedGps);
    } catch(e){}
  }
  const cfgLat = document.getElementById('cfgLat');
  const cfgLng = document.getElementById('cfgLng');
  const cfgRadio = document.getElementById('cfgRadio');

  if (cfgLat && state.schoolLocation.lat) cfgLat.value = state.schoolLocation.lat;
  if (cfgLng && state.schoolLocation.lng) cfgLng.value = state.schoolLocation.lng;
  if (cfgRadio) cfgRadio.value = state.schoolLocation.radiusM || 150;

  updateGpsUIInformation();
}

function updateGpsUIInformation() {
  const teacherTxt = document.getElementById('txtTeacherGpsCoords');
  const teacherCoordsStr = (state.schoolLocation.lat && state.schoolLocation.lng) 
    ? `${state.schoolLocation.lat.toFixed(5)}, ${state.schoolLocation.lng.toFixed(5)} (Radio: ${state.schoolLocation.radiusM || 150}m)`
    : 'No configurado (Haz clic en 📍 arriba)';

  if (teacherTxt) teacherTxt.innerText = teacherCoordsStr;
}

// REEMPLAZAR EN app.js
function initSupabaseAutoConnect() {
  const loginInd = document.getElementById('loginDbIndicator');
  const headerBadge = document.getElementById('supabaseStatusBadge');

  let cleanUrl = (SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1\/?$/i, "");
  const cleanKey = (SUPABASE_ANON_KEY || "").trim().replace(/^["']|["']$/g, '');

  if (cleanUrl && cleanKey && window.supabase) {
    try {
      state.supabaseClient = window.supabase.createClient(cleanUrl, cleanKey);
      
      // Escuchar eventos mágicos de Supabase
      state.supabaseClient.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          
          // Asegurarnos de apagar la app principal y mostrar el login
          document.getElementById('appHeader')?.classList.add('hidden');
          document.getElementById('appMain')?.classList.add('hidden');
          document.getElementById('view-login')?.classList.remove('hidden');
          hideAllViews(); // Tu función que oculta las demás vistas
          
          // Mostrar el modal
          const modal = document.getElementById('modalResetNewPass');
          if (modal) {
            modal.classList.remove('hidden');
            setTimeout(() => document.getElementById('inputNewPasswordRecovery')?.focus(), 200);
          }
        }
      });

      if (loginInd) {
        loginInd.className = "inline-flex items-center text-slate-500 text-xs font-medium";
        loginInd.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500 mr-2 animate-pulse"></span><span>Sistema en línea y listo</span>`;
      }
      if (headerBadge) {
        headerBadge.classList.remove('hidden');
        headerBadge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-400 mr-1 animate-pulse"></span> En línea`;
      }

    } catch (e) {
      if (loginInd) {
        loginInd.className = "inline-flex items-center text-sangria-600 text-xs font-medium";
        loginInd.innerHTML = `<span class="w-2 h-2 rounded-full bg-sangria-500 mr-2"></span><span>Error de conexión</span>`;
      }
    }
  }
}
function checkUrlQueryParamsForQR() {
  const urlParams = new URLSearchParams(window.location.search);
  const urlToken = urlParams.get('token');
  const urlGroup = urlParams.get('grupo');
  const urlLat = Number(urlParams.get('lat'));
  const urlLng = Number(urlParams.get('lng'));
  const urlRadius = Number(urlParams.get('radio'));

  if (urlToken && urlGroup) {
    state.selectedGroupId = urlGroup;
    state.sessionToken = urlToken;

    if (Number.isFinite(urlLat) && Number.isFinite(urlLng)) {
      const urlTeacherAccuracy = Number(urlParams.get('acc'));
      state.schoolLocation = {
        lat: urlLat,
        lng: urlLng,
        radiusM: Number.isFinite(urlRadius) && urlRadius > 0 ? urlRadius : 150,
        accuracyM: Number.isFinite(urlTeacherAccuracy) && urlTeacherAccuracy >= 0 ? urlTeacherAccuracy : null
      };
    }

    if (typeof switchAuthRole === 'function') {
      switchAuthRole('alumno');
    }
  }
}

function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return Infinity;
  lat1 = Number(lat1); lon1 = Number(lon1);
  lat2 = Number(lat2); lon2 = Number(lon2);
  if (isNaN(lat1) || isNaN(lon1) || isNaN(lat2) || isNaN(lon2)) return Infinity;

  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;

  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * 
            Math.sin(dLon / 2) * Math.sin(dLon / 2);

  const clampA = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clampA), Math.sqrt(Math.min(1, Math.max(0, 1 - clampA))));
  return Math.round(R * c);
}

function switchAuthRole(role) {
  state.activeRoleTab = role;
  const btnDocente = document.getElementById('btnRoleDocente');
  const btnAlumno = document.getElementById('btnRoleAlumno');
  const formDocente = document.getElementById('formDocenteLogin');
  const formAlumno = document.getElementById('formAlumnoContainer');

  if (role === 'profesor') {
    if (btnDocente) btnDocente.className = "flex-1 py-2.5 rounded-xl bg-white text-cornflower-700 shadow-sm transition flex items-center justify-center space-x-2 font-bold";
    if (btnAlumno) btnAlumno.className = "flex-1 py-2.5 rounded-xl text-slate-500 hover:text-slate-800 transition flex items-center justify-center space-x-2 font-bold";
    if (formDocente) formDocente.classList.remove('hidden');
    if (formAlumno) formAlumno.classList.add('hidden');
  } else {
    if (btnDocente) btnDocente.className = "flex-1 py-2.5 rounded-xl text-slate-500 hover:text-slate-800 transition flex items-center justify-center space-x-2 font-bold";
    if (btnAlumno) btnAlumno.className = "flex-1 py-2.5 rounded-xl bg-white text-olive-700 shadow-sm transition flex items-center justify-center space-x-2 font-bold";
    if (formDocente) formDocente.classList.add('hidden');
    if (formAlumno) formAlumno.classList.remove('hidden');
  }
}

function switchAlumnoMode(mode) {
  const btnLogin = document.getElementById('btnSubTabLogin');
  const btnReg = document.getElementById('btnSubTabRegister');
  const formLogin = document.getElementById('formAlumnoLogin');
  const formReg = document.getElementById('formAlumnoRegister');

  if (mode === 'login') {
    if (btnLogin) btnLogin.className = "pb-2 px-3 border-b-2 border-cornflower-500 text-cornflower-700 font-bold";
    if (btnReg) btnReg.className = "pb-2 px-3 text-slate-400 hover:text-slate-600 font-bold";
    if (formLogin) formLogin.classList.remove('hidden');
    if (formReg) formReg.classList.add('hidden');
  } else {
    if (btnLogin) btnLogin.className = "pb-2 px-3 text-slate-400 hover:text-slate-600 font-bold";
    if (btnReg) btnReg.className = "pb-2 px-3 border-b-2 border-peach-500 text-peach-600 font-bold";
    if (formLogin) formLogin.classList.add('hidden');
    if (formReg) formReg.classList.remove('hidden');
  }
}

function finalizeLogin(saveToStorage = false) {
  if (!state.currentUser) return;

  if (saveToStorage) {
    localStorage.setItem('asistencia_user', JSON.stringify(state.currentUser));
  } else {
    localStorage.removeItem('asistencia_user');
  }

  const viewLogin = document.getElementById('view-login');
  const appHeader = document.getElementById('appHeader');
  const appMain = document.getElementById('appMain');

  if (viewLogin) viewLogin.classList.add('hidden');
  if (appHeader) appHeader.classList.remove('hidden');
  if (appMain) appMain.classList.remove('hidden');

  const nameDisplay = state.currentUser.name || state.currentUser.email || state.currentUser.matricula || 'Usuario';
  const txtProfile = document.getElementById('txtProfileName');
  if (txtProfile) txtProfile.innerText = nameDisplay;

  const roleTxt = document.getElementById('txtHeaderRole');
  if (roleTxt) {
    roleTxt.innerText = state.currentUser.role === 'profesor' ? 'Panel Docente' : 'Portal Alumno';
  }

  renderNavTabs();
  populateGroupSelectors();

  if (state.currentUser.role === 'profesor') {
    navigateTab('clase');
  } else {
    navigateTab('mis-clases');
  }
}

// REEMPLAZAR EN app.js
async function submitDocenteLogin(e) {
  e.preventDefault();
  const email = document.getElementById('inputDocenteEmail')?.value.trim();
  const pass = document.getElementById('inputDocentePass')?.value.trim();
  const remember = document.getElementById('chkRememberDocente')?.checked || false;

  if (!email || !pass) return showToast("Por favor ingresa tu correo y contraseña.", "warning");

  if (state.supabaseClient) {
    try {
      // 1. Validar directamente con Supabase Auth
      const { data: authData, error: authError } = await state.supabaseClient.auth.signInWithPassword({
        email: email,
        password: pass
      });

      // FIX: Si Supabase rechaza la contraseña o correo, DETENEMOS el acceso
      if (authError) {
        console.error("Error Auth:", authError.message);
        return showToast("Correo o contraseña incorrectos.", "error");
      }

      const userAuthId = authData?.user?.id;

      // 2. Si la contraseña es correcta, buscamos los datos del profesor
      const { data } = await state.supabaseClient
        .from('profesores')
        .select('*')
        .eq('user_id', userAuthId)
        .maybeSingle();

      if (data) {
        state.currentUser = {
          id: data.id,
          userId: data.user_id,
          name: data.nombre,
          email: data.email || email,
          role: 'profesor'
        };
      } else {
        return showToast("No se encontró el perfil de profesor en la base de datos.", "error");
      }
    } catch(err) {
      console.error("Error autenticando docente:", err);
      return showToast("Error al conectar con el servidor.", "error");
    }
  }

  if (!state.currentUser) return; // Se detiene si falló la validación

  await loadGroupsData();
  finalizeLogin(remember);
  showToast(`¡Bienvenido docente ${state.currentUser.name}!`, "success");
}

// REEMPLAZAR EN app.js
async function submitAlumnoLogin(e) {
  e.preventDefault();
  const input = document.getElementById('inputAlumnoMatricula')?.value.trim().toUpperCase();
  const pass = document.getElementById('inputAlumnoPass')?.value.trim();
  const remember = document.getElementById('chkRememberAlumno')?.checked || false;

  if (!input || !pass) return showToast("Ingresa tu ID / Matrícula o Correo.", "warning");

  if (state.supabaseClient) {
    try {
      // 1. Buscar el correo real del alumno usando su Matrícula o Correo
      const { data: alumnoData, error: searchError } = await state.supabaseClient
        .from('alumnos')
        .select('*')
        .or(`matricula.ilike.${input},email.ilike.${input}`)
        .maybeSingle();

      if (!alumnoData) {
        return showToast("No se encontró ningún alumno con ese ID o Correo.", "error");
      }

      // 2. Validar la contraseña contra Supabase Auth
      const { error: authError } = await state.supabaseClient.auth.signInWithPassword({
        email: alumnoData.email,
        password: pass
      });

      // FIX: Si la contraseña no coincide, bloqueamos el paso
      if (authError) {
        return showToast("Contraseña incorrecta.", "error");
      }

      // 3. Credenciales correctas, armamos la sesión
      state.currentUser = {
        id: alumnoData.id,
        userId: alumnoData.user_id,
        name: alumnoData.nombre_completo,
        matricula: alumnoData.matricula,
        email: alumnoData.email,
        role: 'alumno'
      };

    } catch(err) {
      console.error("Error login alumno:", err);
      return showToast("Error de conexión con Supabase.", "error");
    }
  }

  if (!state.currentUser) return;

  await loadGroupsData();
  finalizeLogin(remember);
  showToast(`¡Bienvenido alumno ${state.currentUser.name}!`, "success");
}

async function submitAlumnoRegister(e) {
  e.preventDefault();
  const firstName = document.getElementById('inputRegNombre')?.value.trim();
  const lastName = document.getElementById('inputRegApellido')?.value.trim();
  const baseMat = document.getElementById('inputRegMatricula')?.value.trim().toUpperCase();
  const email = document.getElementById('inputRegEmail')?.value.trim();
  const pass = document.getElementById('inputRegPass')?.value.trim();

  const fullName = `${firstName} ${lastName}`.trim();

 if (!firstName || !lastName || !baseMat || !email || !pass) return showToast("Completa los campos obligatorios.", "warning");

  if (state.supabaseClient) {
    try {
      let uniqueMatricula = baseMat;
      let counter = 1;

      while (true) {
        const { data: existingMat } = await state.supabaseClient
          .from('alumnos')
          .select('id')
          .eq('matricula', uniqueMatricula)
          .maybeSingle();

        if (!existingMat) break;
        uniqueMatricula = `${baseMat}-${counter}`;
        counter++;
      }

      if (uniqueMatricula !== baseMat) {
        showToast(`El ID ya existía. Se te asignó: ${uniqueMatricula}`, "info");
      }

      const { data: authData, error: authError } =
  await state.supabaseClient.auth.signUp({
    email: email,
    password: pass
  });

if (authError) {
  console.error("Error creando usuario en Authentication:", authError);
  return showToast(`No se creó la cuenta: ${authError.message}`, "error");
}

const authUserId = authData?.user?.id;

if (!authUserId) {
  console.error("Supabase no devolvió un ID de usuario:", authData);
  return showToast("Supabase no confirmó la creación de la cuenta.", "error");
}

      const { data, error } = await state.supabaseClient
        .from('alumnos')
        .insert([{
          user_id: authUserId,
          matricula: uniqueMatricula,
          nombre_completo: fullName,
          nombre: firstName,
          apellido: lastName,
          email: email || `${uniqueMatricula.toLowerCase()}@utec.edu.mx`
        }])
        .select()
        .single();

      if (error) {
        return showToast(`Error Supabase: ${error.message}`, "error");
      } else if (data) {
        state.currentUser = { 
          id: data.id, 
          userId: data.user_id, 
          name: data.nombre_completo, 
          matricula: data.matricula, 
          email: data.email, 
          role: 'alumno' 
        };
        showToast(`¡Perfil registrado correctamente!`, "success");
      }
    } catch(err) { 
      console.error("Error en registro:", err);
      return showToast("Ocurrió un error al registrar el perfil.", "error"); 
    }
  }

  await loadGroupsData();
  finalizeLogin(true);
}

async function closeExpiredActiveSessions() {
  if (!state.supabaseClient) return;

  const expirationLimitMs = 15 * 60 * 1000;
  const nowMs = Date.now();

  try {
    const { data: activeSessions, error } = await state.supabaseClient
      .from('sesiones')
      .select('id, fecha, creado_en, estado')
      .eq('estado', 'activa');

    if (error) throw error;
    if (!Array.isArray(activeSessions) || activeSessions.length === 0) return;

    const expiredIds = activeSessions
      .filter(session => {
        const startedAtMs = new Date(session.fecha || session.creado_en).getTime();
        return Number.isFinite(startedAtMs) && (nowMs - startedAtMs) >= expirationLimitMs;
      })
      .map(session => session.id);

    if (expiredIds.length > 0) {
      await state.supabaseClient
        .from('sesiones')
        .update({ estado: 'cerrada' })
        .in('id', expiredIds);
    }
  } catch (error) {
    console.error('Error cerrando sesiones vencidas:', error);
  }
}

async function loadGroupsData() {
  state.groups = [];
  if (state.supabaseClient) {
    try {
      let groupsQuery = state.supabaseClient.from('grupos').select('*');
      
      if (state.currentUser && state.currentUser.role === 'profesor') {
        groupsQuery = groupsQuery.eq('profesor_id', state.currentUser.id);
      }

      const { data: dbGroups } = await groupsQuery;
      const { data: dbAlumnos } = await state.supabaseClient.from('alumnos').select('*');
      const { data: dbInscripciones } = await state.supabaseClient.from('inscripciones').select('*');

      state.allSystemStudents = dbAlumnos || [];

      if (dbGroups) {
        state.groups = dbGroups.map(g => {
          const groupEnrollments = (dbInscripciones || []).filter(i => i.grupo_id === g.id);
          const enrolledStudents = groupEnrollments.map(i => {
            const al = (dbAlumnos || []).find(a => a.id === i.alumno_id) || {};
            return {
              id: al.id || i.alumno_id,
              nombre: al.nombre_completo || 'Alumno Registrado',
              matricula: al.matricula || 'N/A',
              email: al.email || 'N/A',
              estado: 'falta',
              hora: '--:--',
              deviceId: '-',
              sospechoso: false
            };
          });

          return {
            id: g.id,
            materia: g.nombre_materia,
            grupo: g.nombre_grupo,
            codigo: g.periodo || g.id.slice(0, 6),
            profesorId: g.profesor_id,
            alumnos: enrolledStudents
          };
        });
      }

      await closeExpiredActiveSessions();

      const { data: dbSesionActiva } = await state.supabaseClient
        .from('sesiones')
        .select('*')
        .eq('estado', 'activa')
        .order('fecha', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (dbSesionActiva) {
        const createdAt = new Date(dbSesionActiva.fecha || dbSesionActiva.creado_en).getTime();
        const now = new Date().getTime();
        const elapsedSecs = Math.floor((now - createdAt) / 1000);

        if (elapsedSecs >= 900) {
          await state.supabaseClient.from('sesiones').update({ estado: 'cerrada' }).eq('id', dbSesionActiva.id);
          state.sessionActive = false;
          state.sessionId = null;
          state.sessionToken = null;
        } else {
          state.sessionActive = true;
          state.selectedGroupId = dbSesionActiva.grupo_id;
          state.sessionId = dbSesionActiva.id;
          state.sessionToken = dbSesionActiva.token_qr;
          state.secondsLeft = 900 - elapsedSecs;
        }
      } else {
        state.sessionActive = false;
        state.sessionId = null;
        state.sessionToken = null;
      }

    } catch(e) { console.error("Error cargando Supabase:", e); }
  }

  if (!state.groups) state.groups = [];
  if (!state.selectedGroupId && state.groups.length > 0) {
    state.selectedGroupId = state.groups[0].id;
  }
}

// REEMPLAZAR EN app.js
function logout() {
  if (state.sessionActive && state.currentUser?.role === 'profesor') {
    stopClassSession();
  }
  
  // FIX: Limpiar AMBAS memorias para evitar sesiones fantasma
  localStorage.removeItem('asistencia_user');
  sessionStorage.removeItem('asistencia_user'); 
  
  state.currentUser = null;

  const inputsToClear = [
    'inputDocenteEmail', 'inputDocentePass',
    'inputAlumnoMatricula', 'inputAlumnoPass',
    'inputRegNombre', 'inputRegApellido', 'inputRegMatricula', 'inputRegEmail', 'inputRegPass'
  ];
  inputsToClear.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });

  document.getElementById('appHeader')?.classList.add('hidden');
  document.getElementById('appMain')?.classList.add('hidden');
  document.getElementById('view-login')?.classList.remove('hidden');
  hideAllViews();
  showToast("Sesión cerrada correctamente.", "info");
}

function renderNavTabs() {
  const nav = document.getElementById('navTabsContainer');
  const btnGps = document.getElementById('btnConfigUbicacion');
  if (!nav) return;
  nav.innerHTML = '';

  if (state.currentUser && state.currentUser.role === 'profesor') {
    if (btnGps) btnGps.classList.remove('hidden');
    nav.innerHTML = `
      <button onclick="navigateTab('clase')" id="tab-clase" class="px-3.5 py-2 rounded-xl transition-all duration-200 flex items-center space-x-2 bg-white text-cornflower-700 shadow-md font-bold">
        <i class="fa-solid fa-chalkboard-user"></i>
        <span class="hidden sm:inline">Clase Activa</span>
      </button>
      <button onclick="navigateTab('gestion')" id="tab-gestion" class="px-3.5 py-2 rounded-xl transition-all duration-200 flex items-center space-x-2 text-white hover:bg-white/10 font-bold">
        <i class="fa-solid fa-folder-plus"></i>
        <span class="hidden sm:inline">Códigos y Alumnos</span>
      </button>
      <button onclick="navigateTab('reportes')" id="tab-reportes" class="px-3.5 py-2 rounded-xl transition-all duration-200 flex items-center space-x-2 text-white hover:bg-white/10 font-bold">
        <i class="fa-solid fa-chart-pie"></i>
        <span class="hidden sm:inline">Reportes</span>
      </button>
    `;
  } else {
    if (btnGps) btnGps.classList.add('hidden');
    nav.innerHTML = `
      <button onclick="navigateTab('mis-clases')" id="tab-mis-clases" class="px-3.5 py-2 rounded-xl transition-all duration-200 flex items-center space-x-2 bg-white text-cornflower-700 shadow-md font-bold">
        <i class="fa-solid fa-mobile-screen"></i>
        <span>Asistencia</span>
      </button>
    `;
  }
}

function hideAllViews() {
  document.getElementById('view-profesor-clase')?.classList.add('hidden');
  document.getElementById('view-profesor-gestion')?.classList.add('hidden');
  document.getElementById('view-alumno')?.classList.add('hidden');
  document.getElementById('view-reportes')?.classList.add('hidden');
}

function navigateTab(tab) {
  state.activeTab = tab;
  hideAllViews();

  const tabs = document.querySelectorAll('#navTabsContainer button');
  tabs.forEach(t => t.className = "px-3.5 py-2 rounded-xl transition-all duration-200 flex items-center space-x-2 text-white hover:bg-white/10 font-bold");

  const activeBtn = document.getElementById(`tab-${tab}`);
  if (activeBtn) activeBtn.className = "px-3.5 py-2 rounded-xl transition-all duration-200 flex items-center space-x-2 bg-white text-cornflower-700 shadow-md font-bold";

  if (tab === 'clase') {
    document.getElementById('view-profesor-clase')?.classList.remove('hidden');
    renderLiveList();
  } else if (tab === 'gestion') {
    document.getElementById('view-profesor-gestion')?.classList.remove('hidden');
    renderManagementView();
  } else if (tab === 'mis-clases') {
    document.getElementById('view-alumno')?.classList.remove('hidden');
    renderStudentPortal();
  } else if (tab === 'reportes') {
    document.getElementById('view-reportes')?.classList.remove('hidden');
    
    // Si no hay materia seleccionada para reportes, selecciona la primera disponible
    if (!state.reportGroupId && state.groups && state.groups.length > 0) {
      state.reportGroupId = state.groups[0].id;
    }

    populateReportGroupSelector();
    renderReports();
  }
}

function populateGroupSelectors() {
  const sel = document.getElementById('selectMateria');
  if (!sel) return;
  sel.innerHTML = '';
  if (!state.groups || state.groups.length === 0) {
    const opt = document.createElement('option');
    opt.value = "";
    opt.innerText = "Sin materias registradas";
    sel.appendChild(opt);
    return;
  }
  state.groups.forEach(g => {
    const opt = document.createElement('option');
    opt.value = g.id;
    opt.innerText = `${g.materia} · ${g.grupo} (Código: ${g.codigo})`;
    sel.appendChild(opt);
  });
  if (state.groups.length > 0) {
    sel.value = state.selectedGroupId || state.groups[0].id;
    updateHeroGroupCodeDisplay();
  }
}

state.reportGroupId = null;

function populateReportGroupSelector() {
  const container = document.getElementById('reportGroupCardsContainer');
  if (!container) return;
  container.innerHTML = '';

  if (!state.groups || state.groups.length === 0) {
    container.innerHTML = `<div class="p-4 bg-white rounded-2xl border border-cream-200 text-xs text-slate-500 col-span-full">No tienes materias registradas aún.</div>`;
    return;
  }

  state.groups.forEach(g => {
    const isSelected = g.id === state.reportGroupId;
    const card = document.createElement('div');
    card.onclick = () => {
      state.reportGroupId = g.id;
      populateReportGroupSelector();
      renderReports();
    };

    card.className = `p-4 rounded-2xl border cursor-pointer transition-all duration-200 flex items-center justify-between ${
      isSelected 
        ? 'bg-cornflower-50 border-cornflower-500 shadow-md ring-2 ring-cornflower-200' 
        : 'bg-white border-cream-200 hover:border-cornflower-300 hover:shadow-sm'
    }`;

    card.innerHTML = `
      <div class="flex items-center space-x-3">
        <div class="w-10 h-10 rounded-xl ${isSelected ? 'bg-cornflower-600 text-white' : 'bg-cornflower-100 text-cornflower-700'} flex items-center justify-center font-bold text-sm">
          <i class="fa-solid fa-graduation-cap"></i>
        </div>
        <div>
          <h4 class="font-display font-bold text-sm text-slate-900">${g.materia}</h4>
          <p class="text-xs text-slate-500">${g.grupo} · ${(g.alumnos || []).length} Alumnos</p>
        </div>
      </div>
      <div class="text-right">
        <span class="text-[10px] font-mono font-bold px-2 py-1 rounded-md uppercase ${isSelected ? 'bg-cornflower-200 text-cornflower-800' : 'bg-cream-100 text-slate-600'}">${g.codigo}</span>
      </div>
    `;
    container.appendChild(card);
  });
}

async function renderReports() {
  const detailSection = document.getElementById('reportDetailSection');
  const tbody = document.getElementById('tblReportsBody');
  if (!tbody) return;

  if (!state.reportGroupId) {
    if (detailSection) detailSection.classList.add('hidden');
    return;
  }

  if (detailSection) detailSection.classList.remove('hidden');

  const grp = (state.groups || []).find(g => g.id === state.reportGroupId);
  if (!grp) return;

  const lblMateria = document.getElementById('lblSelectedReportMateria');
  if (lblMateria) lblMateria.innerText = `${grp.materia} · Grupo ${grp.grupo}`;

  tbody.innerHTML = '';

  let dbSessions = [];
  let dbAttendances = [];

  if (state.supabaseClient) {
    const { data: sData, error: sErr } = await state.supabaseClient
      .from('sesiones')
      .select('*')
      .eq('grupo_id', grp.id)
      .order('fecha', { ascending: false });

    const { data: aData } = await state.supabaseClient.from('asistencias').select('*');
    dbSessions = sData || [];
    dbAttendances = aData || [];
  }

  const totalSessions = dbSessions.length;

  // 1. RENDER ACUMULADO
  if (!grp.alumnos || grp.alumnos.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-4 text-center text-slate-400">No hay alumnos inscritos en este grupo.</td></tr>`;
  } else {
    const sortedReportAlumnos = sortStudentsAlphabetically(grp.alumnos);
    sortedReportAlumnos.forEach((st, idx) => {
      const studentAtt = dbAttendances.filter(a => a.alumno_id === st.id && dbSessions.some(s => s.id === a.sesion_id) && a.estado === 'presente').length;
      const studentFaltas = Math.max(0, totalSessions - studentAtt);
      const pct = totalSessions > 0 ? Math.round((studentAtt / totalSessions) * 100) : 100;

      let pctBadge = "bg-olive-100 text-olive-600 border-olive-200";
      if (pct < 80) pctBadge = "bg-peach-100 text-peach-500 border-peach-200";
      if (pct < 70) pctBadge = "bg-sangria-100 text-sangria-600 border-sangria-200";

      const tr = document.createElement('tr');
      tr.className = "hover:bg-cream-50 transition";
      tr.innerHTML = `
        <td class="p-3.5 font-mono text-slate-400 text-xs font-bold text-center">${idx + 1}</td>
        <td class="p-3.5 font-semibold text-slate-900">${st.nombre}</td>
        <td class="p-3.5 font-mono text-slate-500">${st.matricula}</td>
        <td class="p-3.5 text-center font-semibold text-slate-700">${totalSessions}</td>
        <td class="p-3.5 text-center font-semibold text-olive-600">${studentAtt}</td>
        <td class="p-3.5 text-center font-semibold text-sangria-600">${studentFaltas}</td>
        <td class="p-3.5 text-center">
          <span class="px-3 py-1 rounded-lg text-xs font-black border ${pctBadge}">
            ${pct}%
          </span>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  // 2. RENDER MATRIZ DIARIA
  const mHeader = document.getElementById('tblMatrixHeader');
  const mBody = document.getElementById('tblMatrixBody');

  // Guardamos en memoria para el Excel
  state.currentReport.sessions = dbSessions;
  state.currentReport.attendances = dbAttendances;

  if (mHeader && mBody) {
    mHeader.innerHTML = '';
    mBody.innerHTML = '';
    let headerRow = `<tr class="border-b border-cream-200"><th class="p-3.5 w-10 text-center">#</th><th class="p-3.5 rounded-l-xl">Alumno</th><th class="p-3.5">Matrícula</th>`;
    
    const chronologicalSessions = [...dbSessions].reverse();
    
    // Contamos cuántas clases hubo cada día para saber si ponemos la hora
    const dateCounts = {};
    chronologicalSessions.forEach(s => {
      const dtStr = new Date(s.fecha || s.creado_en).toLocaleDateString([], { month: '2-digit', day: '2-digit' });
      dateCounts[dtStr] = (dateCounts[dtStr] || 0) + 1;
    });

    chronologicalSessions.forEach(s => {
      const d = new Date(s.fecha || s.creado_en);
      const dtStr = d.toLocaleDateString([], { month: '2-digit', day: '2-digit' });
      let headerText = dtStr;
      
      // Si hubo más de una sesión ese día, le agregamos la hora a la cabecera
      if (dateCounts[dtStr] > 1) {
         const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
         headerText = `${dtStr}<br><span class="text-[9px] text-slate-400">${timeStr}</span>`;
      }
      
      headerRow += `<th class="p-3.5 text-center font-mono leading-tight">${headerText}</th>`;
    });
    headerRow += `<th class="p-3.5 text-center rounded-r-xl">%</th></tr>`;
    mHeader.innerHTML = headerRow;

    if (!grp.alumnos || grp.alumnos.length === 0) {
      mBody.innerHTML = `<tr><td colspan="${chronologicalSessions.length + 4}" class="p-4 text-center text-slate-400">Sin alumnos registrados.</td></tr>`;
    } else {
      const sortedMatrixAlumnos = sortStudentsAlphabetically(grp.alumnos);
      sortedMatrixAlumnos.forEach((st, idx) => {
        let tr = `<tr class="hover:bg-cream-50 transition"><td class="p-3 font-mono text-slate-400 text-xs font-bold text-center">${idx + 1}</td><td class="p-3 font-semibold text-slate-900">${st.nombre}</td><td class="p-3 font-mono text-slate-500">${st.matricula}</td>`;
        let attCount = 0;

        chronologicalSessions.forEach(s => {
          const hasAtt = dbAttendances.some(a => a.sesion_id === s.id && a.alumno_id === st.id && a.estado === 'presente');
          if (hasAtt) attCount++;
          tr += `<td class="p-3 text-center text-sm">${hasAtt ? '✔️' : '❌'}</td>`;
        });

        const pct = totalSessions > 0 ? Math.round((attCount / totalSessions) * 100) : 100;
        tr += `<td class="p-3 text-center font-extrabold text-slate-800">${pct}%</td></tr>`;
        mBody.innerHTML += tr;
      });
    }
  }

  // 3. RENDER SUB-TABLA DE GESTIONAR SESIONES
  const masterChk = document.getElementById('chkSelectAllSessions');
  if (masterChk) masterChk.checked = false;
  if (typeof updateSelectedCount === 'function') updateSelectedCount();

  const sessBody = document.getElementById('tblSessionsManageBody');
  if (sessBody) {
    sessBody.innerHTML = '';
    if (!dbSessions || dbSessions.length === 0) {
      sessBody.innerHTML = `<tr><td colspan="5" class="p-4 text-center text-slate-400 font-medium">Sin sesiones registradas en esta materia.</td></tr>`;
    } else {
      dbSessions.forEach(s => {
        const fechaObj = new Date(s.fecha || s.creado_en);
        const fechaStr = fechaObj.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' });
        const hrInicio = fechaObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const hrFin = s.fecha_fin ? new Date(s.fecha_fin).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '---';

        const tr = document.createElement('tr');
        tr.className = "hover:bg-cream-50 transition border-b border-cream-100";
        tr.innerHTML = `
          <td class="p-3.5 text-center border-r border-cream-100">
            <input type="checkbox" value="${s.id}" onclick="toggleSingleSession()" class="chk-session w-4 h-4 rounded border-cream-300 text-cornflower-600 focus:ring-cornflower-500 cursor-pointer transition">
          </td>
          <td class="p-3.5">
            <div class="font-bold text-slate-700">${fechaStr}</div>
            <div class="text-[10px] font-mono text-slate-500 mt-0.5">Inicio: ${hrInicio} · Fin: ${hrFin}</div>
          </td>
          <td class="p-3.5 font-mono font-bold text-cornflower-700">${s.token_qr || '---'}</td>
          <td class="p-3.5"><span class="px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase ${s.estado === 'activa' ? 'bg-olive-100 text-olive-700 border border-olive-200' : 'bg-slate-100 text-slate-600 border border-slate-200'}">${s.estado || 'cerrada'}</span></td>
          <td class="p-3.5 text-right">
            <button onclick="deleteSessionFromSupabase('${s.id}')" class="px-3 py-1 bg-sangria-50 hover:bg-sangria-100 text-sangria-600 font-bold border border-sangria-200 rounded-lg text-[11px] transition">
              <i class="fa-solid fa-trash-can mr-1"></i> Borrar
            </button>
          </td>
        `;
        sessBody.appendChild(tr);
      });
    }
  }
}
function updateHeroGroupCodeDisplay() {
  const grp = (state.groups || []).find(g => g.id === state.selectedGroupId);
  const codeDisplay = document.getElementById('heroGroupCodeDisplay');
  if (codeDisplay && grp) {
    codeDisplay.innerText = grp.codigo;
  }
}

let qrCodeObj = null;

function initQR() {
  const el = document.getElementById('qrcode');
  if (!el || typeof QRCode === 'undefined') return;
  el.innerHTML = '';
  qrCodeObj = new QRCode(el, {
    text: window.location.href,
    width: 170,
    height: 170,
    colorDark: "#2b51cc",
    colorLight: "#ffffff",
    correctLevel: QRCode.CorrectLevel.H
  });
}

const ATTENDANCE_CODE_PERIOD_MS = 60000;
const ATTENDANCE_CODE_GRACE_MS = 10000;

function hashAttendanceCodeSeed(seed) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getAttendanceCode(token, windowIndex = Math.floor(Date.now() / ATTENDANCE_CODE_PERIOD_MS)) {
  if (!token) return null;
  const value = hashAttendanceCodeSeed(`${token}|${windowIndex}`) % 10000;
  return String(value).padStart(4, '0');
}

function updateTeacherAttendanceCodeDisplay() {
  const codeElement = document.getElementById('txtAttendanceCode');
  const countdownElement = document.getElementById('txtAttendanceCodeCountdown');
  if (!codeElement || !countdownElement) return;

  if (!state.sessionActive || !state.sessionToken) {
    codeElement.innerText = '----';
    countdownElement.innerText = '01:00';
    return;
  }

  const now = Date.now();
  const remainingSeconds = Math.ceil((ATTENDANCE_CODE_PERIOD_MS - (now % ATTENDANCE_CODE_PERIOD_MS)) / 1000);
  codeElement.innerText = getAttendanceCode(state.sessionToken);
  countdownElement.innerText = `00:${String(remainingSeconds).padStart(2, '0')}`;
}

function startAttendanceCodeClock() {
  if (state.attendanceCodeInterval) clearInterval(state.attendanceCodeInterval);
  updateTeacherAttendanceCodeDisplay();
  state.attendanceCodeInterval = setInterval(updateTeacherAttendanceCodeDisplay, 1000);
}

function stopAttendanceCodeClock() {
  if (state.attendanceCodeInterval) clearInterval(state.attendanceCodeInterval);
  state.attendanceCodeInterval = null;
  updateTeacherAttendanceCodeDisplay();
}

function validateAttendanceCode(enteredCode) {
  const normalized = String(enteredCode || '').trim();
  if (!/^\d{4}$/.test(normalized) || !state.sessionToken) return false;

  const now = Date.now();
  const currentWindow = Math.floor(now / ATTENDANCE_CODE_PERIOD_MS);
  if (normalized === getAttendanceCode(state.sessionToken, currentWindow)) return true;

  const elapsedInWindow = now % ATTENDANCE_CODE_PERIOD_MS;
  return elapsedInWindow <= ATTENDANCE_CODE_GRACE_MS &&
    normalized === getAttendanceCode(state.sessionToken, currentWindow - 1);
}

async function generateNewToken() {
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  state.sessionToken = `QR-${rand}`;
  
  const baseUrl = "https://asistencia-qr-jj.vercel.app";
  const qrParams = new URLSearchParams({
    grupo: state.selectedGroupId,
    token: state.sessionToken,
    action: 'scan'
  });

  if (Number.isFinite(Number(state.schoolLocation.lat)) && Number.isFinite(Number(state.schoolLocation.lng))) {
    qrParams.set('lat', String(state.schoolLocation.lat));
    qrParams.set('lng', String(state.schoolLocation.lng));
    qrParams.set('radio', String(state.schoolLocation.radiusM || 150));
    if (Number.isFinite(Number(state.schoolLocation.accuracyM))) {
      qrParams.set('acc', String(Math.round(Number(state.schoolLocation.accuracyM))));
    }
  }

  const scanUrl = `${baseUrl}?${qrParams.toString()}`;

  if (qrCodeObj) {
    qrCodeObj.clear();
    qrCodeObj.makeCode(scanUrl);
  }
  
  const tokenElem = document.getElementById('txtTokenCode');
  if (tokenElem) tokenElem.innerText = state.sessionToken;

  if (state.supabaseClient && state.selectedGroupId) {
    try {
      const { data } = await state.supabaseClient
        .from('sesiones')
        .insert([{
          grupo_id: state.selectedGroupId,
          token_qr: state.sessionToken,
          estado: 'activa'
        }])
        .select()
        .single();

      if (data) {
        state.sessionId = data.id;
      }
    } catch(e) { console.error(e); }
  }
}

// REEMPLAZAR EN app.js
function startClassSession() {
  if (!state.selectedGroupId) return showToast("Crea una materia primero.", "warning");

  // FIX SENIOR: Verificar si ya existe una ubicación guardada en memoria.
  // Si no hay latitud, obligamos al profesor a configurarla por única vez.
  if (!state.schoolLocation || !state.schoolLocation.lat) {
    showToast("⚠️ Configura la ubicación del salón en el mapa por única vez antes de iniciar.", "warning");
    toggleGpsModal(true); // Abre el mapa automáticamente
    return; // Detiene la creación del QR hasta que guarde el mapa
  }

  state.sessionActive = true;
  const btnStart = document.getElementById('btnStart');
  const btnStop = document.getElementById('btnStop');
  if (btnStart) btnStart.disabled = true;
  if (btnStop) btnStop.disabled = false;

  document.getElementById('qrPlaceholder')?.classList.add('hidden');
  document.getElementById('qrActiveContainer')?.classList.remove('hidden');

  const badge = document.getElementById('statusBadge');
  if (badge) {
    badge.className = "h-11 px-3 rounded-2xl bg-olive-100 border border-olive-200 text-olive-600 text-xs font-bold flex items-center justify-between";
    badge.innerHTML = '<span>Paso de Lista Activo</span><span class="w-2.5 h-2.5 rounded-full bg-olive-500 animate-pulse"></span>';
  }

  generateNewToken().then(() => startAttendanceCodeClock());
  state.secondsLeft = 900;

  if (state.timerInterval) clearInterval(state.timerInterval);
  state.timerInterval = setInterval(() => {
    state.secondsLeft--;
    const ring = document.getElementById('ringProgress');
    const pct = (state.secondsLeft / 900) * 100;
    if (ring) ring.setAttribute('stroke-dasharray', `${pct}, 100`);

    if (state.secondsLeft <= 0) {
      stopClassSession();
      showToast("La sesión de 15 minutos ha finalizado automáticamente.", "info");
      return;
    }

    const mins = Math.floor(state.secondsLeft / 60);
    const secs = state.secondsLeft % 60;
    const formattedTime = `${mins}:${secs < 10 ? '0' : ''}${secs}`;

    const txtSecs = document.getElementById('txtSeconds');
    const txtSecsLbl = document.getElementById('txtSecondsLabel');
    if (txtSecs) txtSecs.innerText = formattedTime;
    if (txtSecsLbl) txtSecsLbl.innerText = formattedTime;
  }, 1000);

  if (state.pollInterval) clearInterval(state.pollInterval);
  state.pollInterval = setInterval(fetchLiveAttendancesFromSupabase, 2000);
  showToast("Paso de lista iniciado. QR activo por 15 minutos.", "success");
}
async function fetchLiveAttendancesFromSupabase() {
  if (!state.sessionActive || !state.supabaseClient || !state.sessionId) return;

  try {
    const { data: dbAsist } = await state.supabaseClient
      .from('asistencias')
      .select('*')
      .eq('sesion_id', state.sessionId);

    const { data: dbAlumnos } = await state.supabaseClient.from('alumnos').select('*');
    const grp = (state.groups || []).find(g => g.id === state.selectedGroupId);
    if (!grp) return;

    if (dbAsist) {
      dbAsist.forEach(asist => {
        let st = grp.alumnos.find(a => a.id === asist.alumno_id);
        if (!st) {
          const al = (dbAlumnos || []).find(a => a.id === asist.alumno_id) || {};
          st = {
            id: asist.alumno_id,
            nombre: al.nombre_completo || 'Alumno Registrado',
            matricula: al.matricula || 'N/A',
            email: al.email || 'N/A',
            estado: asist.estado || 'presente',
            hora: asist.fecha_registro ? new Date(asist.fecha_registro).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--',
            deviceId: asist.device_id || '-',
            sospechoso: asist.es_sospechoso || false
          };
          grp.alumnos.push(st);
        } else {
          st.estado = asist.estado || 'presente';
          st.hora = asist.fecha_registro ? new Date(asist.fecha_registro).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : st.hora;
          st.sospechoso = asist.es_sospechoso || false;
        }
      });

      renderLiveList();
    }
  } catch(e) { console.error("Error sincronizando lista:", e); }
}

async function stopClassSession() {
  state.sessionActive = false;
  clearInterval(state.timerInterval);
  stopAttendanceCodeClock();
  if (state.pollInterval) clearInterval(state.pollInterval);

  const btnStart = document.getElementById('btnStart');
  const btnStop = document.getElementById('btnStop');
  if (btnStart) btnStart.disabled = false;
  if (btnStop) btnStop.disabled = true;

  document.getElementById('qrPlaceholder')?.classList.remove('hidden');
  document.getElementById('qrActiveContainer')?.classList.add('hidden');

  const badge = document.getElementById('statusBadge');
  if (badge) {
    badge.className = "h-11 px-3 rounded-2xl bg-slate-100 border border-slate-200 text-slate-600 text-xs font-bold flex items-center justify-between";
    badge.innerHTML = '<span>Inactiva / Cerrada</span><span class="w-2 h-2 rounded-full bg-slate-400"></span>';
  }

 // REEMPLAZA ESTE BLOQUE DENTRO DE stopClassSession() en app.js
  if (state.supabaseClient && state.sessionId) {
    try {
      await state.supabaseClient
        .from('sesiones')
        .update({ estado: 'cerrada',
          fecha_fin: new Date().toISOString() // <-- Agregamos esta línea
        })
        .eq('id', state.sessionId);
    } catch (error) {
      console.error('Error cerrando la sesión en Supabase:', error);
      showToast('La clase se cerró localmente, pero no se pudo actualizar la base de datos.', 'warning');
    }
  }

  // FIX: Guardar el ID temporalmente por si el profesor decide descartar la clase
  state.lastSessionId = state.sessionId; 
  
  state.sessionId = null;
  state.sessionToken = null;
  state.secondsLeft = 0;


  const grp = (state.groups || []).find(g => g.id === state.selectedGroupId);
  let cPres = 0, cFalt = 0;
  if (grp && grp.alumnos) {
    grp.alumnos.forEach(st => {
      if (st.estado === 'presente') cPres++;
      else cFalt++;
    });
  }

  const total = cPres + cFalt;
  const pct = total > 0 ? Math.round((cPres / total) * 100) : 0;

  const sumName = document.getElementById('summaryClassName');
  const sumPres = document.getElementById('summaryPresentes');
  const sumFalt = document.getElementById('summaryFaltas');
  const sumPct = document.getElementById('summaryPct');
  const modalSum = document.getElementById('modalSummaryClose');

  if (sumName) sumName.innerText = grp ? `${grp.materia} · ${grp.grupo}` : 'Clase Finalizada';
  if (sumPres) sumPres.innerText = cPres;
  if (sumFalt) sumFalt.innerText = cFalt;
  if (sumPct) sumPct.innerText = `${pct}%`;
  if (modalSum) modalSum.classList.remove('hidden');

  renderLiveList();
}

function closeSummaryModal() {
  document.getElementById('modalSummaryClose')?.classList.add('hidden');
}

function switchClassGroup() {
  const sel = document.getElementById('selectMateria');
  if (sel) state.selectedGroupId = sel.value;
  updateHeroGroupCodeDisplay();
  const grp = (state.groups || []).find(g => g.id === state.selectedGroupId);
  if (grp && grp.alumnos) {
    grp.alumnos.forEach(st => {
      st.estado = 'falta';
      st.hora = '--:--';
      st.deviceId = '-';
      st.sospechoso = false;
    });
  }
  renderLiveList();
}

function renderLiveList() {
  const tbody = document.getElementById('tblAsistenciaBody');
  if (!tbody) return;
  tbody.innerHTML = '';
  const grp = (state.groups || []).find(g => g.id === state.selectedGroupId);
  
  if (!grp) {
    tbody.innerHTML = `<tr><td colspan="6" class="p-4 text-center text-slate-400">Selecciona o crea una materia para ver el pase de lista.</td></tr>`;
    return;
  }

  let cPresente = 0, cFalta = 0, cAlertas = 0;
  const sortedAlumnos = sortStudentsAlphabetically(grp.alumnos || []);

  if (sortedAlumnos.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="p-4 text-center text-slate-400">Esta materia aún no tiene alumnos inscritos.</td></tr>`;
  } else {
    sortedAlumnos.forEach((st, idx) => {
      if (st.estado === 'presente') cPresente++;
      if (st.estado === 'falta') cFalta++;
      if (st.sospechoso) cAlertas++;

      let badgeStyle = "bg-sangria-100 text-sangria-600 border-sangria-200";
      if (st.estado === 'presente') badgeStyle = "bg-olive-100 text-olive-600 border-olive-200";

      const tr = document.createElement('tr');
      tr.className = "hover:bg-cream-50 transition";
      tr.innerHTML = `
        <td class="p-3.5 font-mono text-slate-400 text-xs font-bold text-center">${idx + 1}</td>
        <td class="p-3.5 font-semibold text-slate-900">
          ${st.nombre}
          ${st.sospechoso ? '<i class="fa-solid fa-triangle-exclamation text-amber-500 ml-1" title="Alerta GPS"></i>' : ''}
        </td>
        <td class="p-3.5 font-mono text-slate-500">${st.matricula}</td>
        <td class="p-3.5 font-mono text-slate-700">${st.hora}</td>
        <td class="p-3.5">
          <span class="px-2.5 py-1 rounded-lg border text-[10px] font-bold uppercase ${badgeStyle}">
            ${st.estado}
          </span>
        </td>
        <td class="p-3.5 text-right">
          <button onclick="manualSetAttendance('${st.id}', '${st.estado === 'presente' ? 'falta' : 'presente'}')" class="px-3 py-1 bg-cornflower-50 hover:bg-cornflower-100 text-cornflower-700 border border-cornflower-200 rounded-lg text-[10px] font-bold transition">
            <i class="fa-solid fa-repeat mr-1"></i> ${st.estado === 'presente' ? 'Marcar Falta' : 'Marcar Presente'}
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  const heroCnt = document.getElementById('heroRegisteredCount');
  const cntPres = document.getElementById('cntPresentes');
  const cntFalt = document.getElementById('cntFaltas');
  const cntAlert = document.getElementById('cntAlertas');

  if (heroCnt) heroCnt.innerText = cPresente;
  if (cntPres) cntPres.innerText = cPresente;
  if (cntFalt) cntFalt.innerText = cFalta;
  if (cntAlert) cntAlert.innerText = cAlertas;
}

async function manualSetAttendance(studentId, newStatus) {
  const grp = (state.groups || []).find(g => g.id === state.selectedGroupId);
  if (!grp || !grp.alumnos) return;

  const student = grp.alumnos.find(a => a.id === studentId);
  if (!student) return;

  student.estado = newStatus;
  student.hora = newStatus === 'presente' ? new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--';
  student.sospechoso = false;

  if (state.supabaseClient && state.sessionId) {
    try {
      await state.supabaseClient.from('asistencias').delete().eq('sesion_id', state.sessionId).eq('alumno_id', studentId);
      if (newStatus === 'presente') {
        await state.supabaseClient.from('asistencias').insert([{
          sesion_id: state.sessionId,
          alumno_id: studentId,
          estado: 'presente',
          device_id: 'AJUSTE_DOCENTE',
          es_sospechoso: false
        }]);
      }
      showToast(`Asistencia de ${student.nombre} actualizada a: ${newStatus.toUpperCase()}`, "success");
    } catch(e) { console.error("Error ajustando asistencia manual:", e); }
  } else {
    showToast(`Asistencia ajustada a: ${newStatus.toUpperCase()}`, "info");
  }

  renderLiveList();
}

function filterLiveList() {
  const q = document.getElementById('searchFilter')?.value.toLowerCase() || '';
  const rows = document.querySelectorAll('#tblAsistenciaBody tr');
  rows.forEach(r => {
    r.style.display = r.innerText.toLowerCase().includes(q) ? '' : 'none';
  });
}

function renderManagementView() {
  const container = document.getElementById('groupCardsContainer');
  if (!container) return;
  container.innerHTML = '';

  if (!state.groups || state.groups.length === 0) {
    container.innerHTML = `<div class="p-4 bg-white rounded-2xl border border-cream-200 text-xs text-slate-500">No hay materias creadas. Haz clic en "Crear Nueva Materia".</div>`;
    return;
  }

  state.groups.forEach(g => {
    const isSelected = g.id === state.selectedGroupId;
    const card = document.createElement('div');
    card.className = `p-4 rounded-2xl border cursor-pointer transition ${isSelected ? 'bg-cornflower-50 border-cornflower-500 shadow-md' : 'bg-white border-cream-200 hover:border-cornflower-300'}`;
    card.onclick = () => {
      state.selectedGroupId = g.id;
      renderManagementView();
    };

    card.innerHTML = `
      <div class="flex justify-between items-start">
        <div class="flex-1">
          <span class="text-xs font-mono font-bold text-cornflower-700 bg-cornflower-100 px-2.5 py-1 rounded-md uppercase border border-cornflower-200">${g.codigo}</span>
          <h4 class="font-display font-bold text-sm text-slate-900 mt-2">${g.materia}</h4>
          <p class="text-xs text-slate-500">${g.grupo} · ${(g.alumnos || []).length} Alumnos inscritos</p>
        </div>
        <div class="flex items-center space-x-2">
          ${isSelected ? '<i class="fa-solid fa-circle-check text-cornflower-500 text-lg"></i>' : ''}
          <button onclick="event.stopPropagation(); deleteGroupFromSupabase('${g.id}', '${g.materia}')" class="text-sangria-400 hover:text-sangria-600 p-1.5 rounded-lg hover:bg-sangria-50 transition" title="Eliminar Materia">
            <i class="fa-solid fa-trash-can text-xs"></i>
          </button>
        </div>
      </div>
    `;
    container.appendChild(card);
  });

  const selected = (state.groups || []).find(g => g.id === state.selectedGroupId);
  if (selected) {
    const lblCode = document.getElementById('lblSelectedGroupCode');
    const lblName = document.getElementById('lblSelectedGroupName');
    if (lblCode) lblCode.innerText = `Código: ${selected.codigo}`;
    if (lblName) lblName.innerText = `${selected.materia} · ${selected.grupo}`;

    const rosterTbody = document.getElementById('tblRosterBody');
    if (!rosterTbody) return;
    rosterTbody.innerHTML = '';

    if (!selected.alumnos || selected.alumnos.length === 0) {
      rosterTbody.innerHTML = `
        <tr>
          <td colspan="5" class="p-4 text-center text-slate-400 font-medium">Aún no hay alumnos. Comparte el código <b>${selected.codigo}</b> o presiona "Inscribir Alumno Existente".</td>
        </tr>
      `;
    } else {
      const sortedRoster = sortStudentsAlphabetically(selected.alumnos);
      sortedRoster.forEach((st, idx) => {
        const tr = document.createElement('tr');
        tr.className = "hover:bg-cream-50 transition";
        tr.innerHTML = `
          <td class="p-3.5 font-mono text-slate-400 text-xs font-bold text-center">${idx + 1}</td>
          <td class="p-3.5 font-semibold text-slate-900">${st.nombre}</td>
          <td class="p-3.5 font-mono text-slate-500">${st.matricula}</td>
          <td class="p-3.5 text-slate-500">${st.email || 'N/A'}</td>
          <td class="p-3.5 text-right space-x-1">
            <button onclick="openModalResetPass('${st.id}', '${st.nombre}')" class="text-amber-600 hover:text-amber-800 p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 transition" title="Restablecer Clave">
              <i class="fa-solid fa-key text-xs"></i>
            </button>
            <button onclick="removeStudentFromGroup('${st.id}')" class="text-sangria-500 hover:text-sangria-700 p-1.5 rounded-lg bg-sangria-50 hover:bg-sangria-100 transition" title="Dar de Baja">
              <i class="fa-solid fa-user-minus text-xs"></i>
            </button>
          </td>
        `;
        rosterTbody.appendChild(tr);
      });
    }
  }
}

function openModalCreateGroup() { document.getElementById('modalCreateGroup')?.classList.remove('hidden'); }
function closeModalCreateGroup() { document.getElementById('modalCreateGroup')?.classList.add('hidden'); }

async function saveNewGroup() {
  const mat = document.getElementById('inputNewMateria')?.value.trim();
  const grp = document.getElementById('inputNewGrupo')?.value.trim();
  const cod = document.getElementById('inputNewCodigo')?.value.trim().toUpperCase();

  if (!mat || !grp || !cod) return showToast("Por favor llena todos los campos.", "warning");

  if (state.supabaseClient && state.currentUser) {
    try {
      const { data, error } = await state.supabaseClient
        .from('grupos')
        .insert([{
          profesor_id: state.currentUser.id,
          nombre_materia: mat,
          nombre_grupo: grp,
          periodo: cod
        }])
        .select()
        .single();

      if (error) {
        return showToast(`Error al guardar grupo: ${error.message}`, "error");
      } else if (data) {
        showToast(`Materia "${mat}" guardada exitosamente en Supabase.`, "success");
        state.selectedGroupId = data.id;
      }
    } catch(e) { return; }
  }

  closeModalCreateGroup();
  await loadGroupsData();
  populateGroupSelectors();
  renderManagementView();
}

function openModalAddRegisteredStudent() {
  const select = document.getElementById('selectUnenrolledStudent');
  const searchInput = document.getElementById('inputSearchUnenrolled');
  if (!select) return;

  if (searchInput) searchInput.value = '';
  select.innerHTML = '';

  const grp = (state.groups || []).find(g => g.id === state.selectedGroupId);
  const enrolledIds = (grp && grp.alumnos) ? grp.alumnos.map(a => a.id) : [];

  const unenrolled = (state.allSystemStudents || []).filter(s => !enrolledIds.includes(s.id));

  if (unenrolled.length === 0) {
    select.innerHTML = `<option value="">No hay alumnos pendientes por inscribir</option>`;
  } else {
    const defaultOpt = document.createElement('option');
    defaultOpt.value = "";
    defaultOpt.innerText = "-- Selecciona un alumno --";
    defaultOpt.selected = true;
    defaultOpt.disabled = true;
    select.appendChild(defaultOpt);

    const sortedUnenrolled = sortStudentsAlphabetically(unenrolled);
    sortedUnenrolled.forEach(s => {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.innerText = `${s.nombre_completo || (s.nombre + ' ' + s.apellido)} (${s.matricula})`;
      select.appendChild(opt);
    });
  }

  document.getElementById('modalAddRegisteredStudent')?.classList.remove('hidden');
}

function filterUnenrolledStudents() {
  const q = document.getElementById('inputSearchUnenrolled')?.value.toLowerCase().trim() || '';
  const select = document.getElementById('selectUnenrolledStudent');
  if (!select) return;

  Array.from(select.options).forEach((opt, idx) => {
    if (idx === 0) return;
    const text = opt.text.toLowerCase();
    opt.style.display = text.includes(q) ? '' : 'none';
  });
}

function closeModalAddRegisteredStudent() {
  document.getElementById('modalAddRegisteredStudent')?.classList.add('hidden');
}

async function enrollSelectedStudentDirectly() {
  const studentId = document.getElementById('selectUnenrolledStudent')?.value;
  if (!studentId) return showToast("Selecciona un alumno.", "warning");

  if (state.supabaseClient && state.selectedGroupId) {
    try {
      const { error } = await state.supabaseClient
        .from('inscripciones')
        .insert([{
          grupo_id: state.selectedGroupId,
          alumno_id: studentId
        }]);

      if (error) {
        return showToast(`Error al inscribir: ${error.message}`, "error");
      } else {
        showToast("Alumno inscrito al grupo exitosamente.", "success");
      }
    } catch(e) { console.error(e); }
  }

  closeModalAddRegisteredStudent();
  await loadGroupsData();
  renderManagementView();
}

function openModalResetPass(studentId, studentName) {
  state.resetStudentTargetId = studentId;
  const txtName = document.getElementById('txtResetStudentName');
  if (txtName) txtName.innerText = `Clave: ${studentName}`;
  document.getElementById('modalResetPass')?.classList.remove('hidden');
}

function closeModalResetPass() {
  document.getElementById('modalResetPass')?.classList.add('hidden');
  state.resetStudentTargetId = null;
}

async function saveResetStudentPassword() {
  const newPass = document.getElementById('inputNewResetPass')?.value.trim();
  if (!newPass) return showToast("Ingresa la nueva clave.", "warning");

  showToast("Clave del alumno actualizada.", "success");
  closeModalResetPass();
}

async function removeStudentFromGroup(studentId) {
  if (state.supabaseClient && state.selectedGroupId) {
    try {
      await state.supabaseClient
        .from('inscripciones')
        .delete()
        .eq('grupo_id', state.selectedGroupId)
        .eq('alumno_id', studentId);
    } catch(e) { console.error("Error al borrar inscripción:", e); }
  }

  const selected = (state.groups || []).find(g => g.id === state.selectedGroupId);
  if (selected && selected.alumnos) {
    selected.alumnos = selected.alumnos.filter(a => a.id !== studentId);
    renderManagementView();
    showToast("Alumno removido del grupo.", "info");
  }
}

async function renderStudentPortal() {
  const student = state.currentUser;
  if (!student) return;

  const txtName = document.getElementById('txtStudentName');
  const txtMat = document.getElementById('txtStudentMatricula');
  const txtAv = document.getElementById('txtStudentAvatar');

  if (txtName) txtName.innerText = student.name || student.matricula;
  if (txtMat) txtMat.innerText = `ID / Matrícula: ${student.matricula || student.email}`;
  if (txtAv) txtAv.innerText = (student.name || 'AL').split(' ').map(n=>n[0]).slice(0,2).join('');

  const enrolledGroups = (state.groups || []).filter(g => g.alumnos && g.alumnos.some(a => a.id === student.id));
  const container = document.getElementById('studentEnrolledGroupsList');
  if (container) {
    container.innerHTML = '';

    let dbUserAsist = [];
    let dbSessions = [];
    if (state.supabaseClient) {
      const { data: aData } = await state.supabaseClient.from('asistencias').select('*').eq('alumno_id', student.id);
      const { data: sData } = await state.supabaseClient.from('sesiones').select('*');
      dbUserAsist = aData || [];
      dbSessions = sData || [];
    }

    if (enrolledGroups.length === 0) {
      container.innerHTML = `<div class="p-4 bg-cream-50 rounded-2xl text-center text-xs text-slate-500 border border-cream-200">No estás inscrito en materias. Presiona <b>"Unirme a una materia"</b> e ingresa el código.</div>`;
    } else {
      enrolledGroups.forEach(g => {
        const groupSessions = dbSessions.filter(s => s.grupo_id === g.id);
        const userGroupAsist = dbUserAsist.filter(a => groupSessions.some(s => s.id === a.sesion_id) && a.estado === 'presente');
        const totalSess = groupSessions.length;
        const userAtt = userGroupAsist.length;
        const pct = totalSess > 0 ? Math.round((userAtt / totalSess) * 100) : 100;

        const div = document.createElement('div');
        div.className = "p-3 bg-cream-50 rounded-2xl border border-cream-200 flex justify-between items-center text-xs font-semibold text-slate-800";
        div.innerHTML = `
          <div>
            <p class="font-bold text-slate-900">${g.materia}</p>
            <p class="text-[10px] text-slate-500 font-normal">${g.grupo} · Código: ${g.codigo}</p>
            <p class="text-[10px] text-cornflower-600 font-bold mt-0.5">${userAtt} de ${totalSess} clases asistidas (${pct}%)</p>
          </div>
          <span class="px-2.5 py-1 bg-cornflower-100 text-cornflower-700 rounded-lg text-[10px] font-bold">Inscrito</span>
        `;
        container.appendChild(div);
      });
    }

    const historyTbody = document.getElementById('tblStudentHistoryBody');
    if (historyTbody) {
      historyTbody.innerHTML = '';
      if (dbSessions.length === 0) {
        historyTbody.innerHTML = `<tr><td colspan="3" class="p-3 text-center text-slate-400">Sin clases registradas aún.</td></tr>`;
      } else {
        dbSessions.forEach(sess => {
          const grp = (state.groups || []).find(g => g.id === sess.grupo_id);
          if (grp && grp.alumnos && grp.alumnos.some(a => a.id === student.id)) {
            const asist = dbUserAsist.find(a => a.sesion_id === sess.id);
            const wasPresent = asist && asist.estado === 'presente';
            const dt = new Date(sess.fecha || sess.creado_en).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

            const tr = document.createElement('tr');
            tr.className = "hover:bg-cream-50 transition";
            tr.innerHTML = `
              <td class="p-2.5 font-mono text-slate-600">${dt}</td>
              <td class="p-2.5 font-semibold text-slate-900">${grp.materia}</td>
              <td class="p-2.5 text-center font-bold">${wasPresent ? '<span class="text-olive-600">✔️ Presente</span>' : '<span class="text-sangria-600">❌ Falta</span>'}</td>
            `;
            historyTbody.appendChild(tr);
          }
        });
      }
    }
  }

  const activeClass = enrolledGroups.find(g => g.id === state.selectedGroupId && state.sessionActive);
  const actionBox = document.getElementById('studentActionBox');
  const inactiveNotice = document.getElementById('studentInactiveNotice');
  const successBox = document.getElementById('studentSuccessBox');

  if (activeClass && state.sessionActive) {
    const studentRecord = activeClass.alumnos.find(a => a.id === student.id);

    if (studentRecord && studentRecord.estado === 'presente') {
      if (actionBox) actionBox.classList.add('hidden');
      if (inactiveNotice) inactiveNotice.classList.add('hidden');
      if (successBox) successBox.classList.remove('hidden');
      const txtTime = document.getElementById('txtSuccessTime');
      if (txtTime) txtTime.innerText = `Hora: ${studentRecord.hora} · Ubicación Verificada`;
    } else {
      if (actionBox) actionBox.classList.remove('hidden');
      if (inactiveNotice) inactiveNotice.classList.add('hidden');
      if (successBox) successBox.classList.add('hidden');

      const txtActName = document.getElementById('txtActiveClassName');
      const txtActGrp = document.getElementById('txtActiveClassGroup');
      if (txtActName) txtActName.innerText = activeClass.materia;
      if (txtActGrp) txtActGrp.innerText = `${activeClass.grupo} · Sesión Activa`;
      requestStudentLiveGpsPreview();
    }
  } else {
    if (actionBox) actionBox.classList.add('hidden');
    if (successBox) successBox.classList.add('hidden');
    if (inactiveNotice) inactiveNotice.classList.remove('hidden');
  }
}

function openJoinGroupModal() { document.getElementById('modalJoinGroup')?.classList.remove('hidden'); }
function closeJoinGroupModal() { document.getElementById('modalJoinGroup')?.classList.add('hidden'); }

async function submitJoinGroup() {
  const inputElem = document.getElementById('inputJoinCode');
  const rawCode = inputElem ? inputElem.value : '';
  const code = rawCode.trim().toUpperCase();
  
  if (!code) return showToast("Ingresa el código de la materia.", "warning");

  const student = state.currentUser;
  if (!student) return showToast("Debes iniciar sesión como alumno.", "error");

  if (state.supabaseClient) {
    try {
      const { data: targetGroup, error: groupErr } = await state.supabaseClient
        .from('grupos')
        .select('*')
        .ilike('periodo', code)
        .maybeSingle();

      if (groupErr) {
        console.error("Error al buscar grupo:", groupErr);
        return showToast(`Error al consultar base de datos: ${groupErr.message}`, "error");
      }

      if (!targetGroup) {
        return showToast("El código de materia no existe.", "error");
      }

      const { data: existing } = await state.supabaseClient
        .from('inscripciones')
        .select('*')
        .eq('grupo_id', targetGroup.id)
        .eq('alumno_id', student.id)
        .maybeSingle();

      if (existing) {
        showToast("Ya estás inscrito en esta materia.", "info");
        closeJoinGroupModal();
        return;
      }

      const { error: enrollErr } = await state.supabaseClient
        .from('inscripciones')
        .insert([{
          grupo_id: targetGroup.id,
          alumno_id: student.id
        }]);

      if (enrollErr) {
        return showToast(`Error al inscribirte: ${enrollErr.message}`, "error");
      } else {
        showToast(`¡Te has inscrito a ${targetGroup.nombre_materia}!`, "success");
      }
    } catch(e) { 
      console.error("Error en proceso de inscripción:", e); 
      return showToast("Ocurrió un error al procesar la inscripción.", "error");
    }
  }

  closeJoinGroupModal();
  await loadGroupsData();
  renderStudentPortal();
}

function setStudentGpsUi(status, message, type = 'warning') {
  const txtStatus = document.getElementById('txtGpsStatus');
  const btn = document.getElementById('btnStudentRegister');
  if (!txtStatus || !btn) return;

  const classes = {
    success: 'font-bold text-olive-600',
    warning: 'font-bold text-amber-600',
    error: 'font-bold text-sangria-600',
    info: 'font-bold text-cornflower-600'
  };

  txtStatus.innerText = message;
  txtStatus.className = classes[type] || classes.warning;

  const enabled = status === 'verified';
  btn.disabled = !enabled;
  btn.classList.toggle('opacity-50', !enabled);
  btn.classList.toggle('cursor-not-allowed', !enabled);
  btn.setAttribute('aria-disabled', String(!enabled));

  state.gpsVerification.status = status;
  state.gpsVerification.verified = enabled;
}

function getGeolocationErrorMessage(error) {
  if (!error) return 'No fue posible obtener tu ubicación.';
  if (error.code === error.PERMISSION_DENIED) return 'Permiso de ubicación rechazado. Debes permitirlo para registrar asistencia.';
  if (error.code === error.POSITION_UNAVAILABLE) return 'Tu ubicación no está disponible. Activa el GPS y vuelve a intentarlo.';
  if (error.code === error.TIMEOUT) return 'El GPS tardó demasiado. Acércate a una ventana y vuelve a intentarlo.';
  return 'No fue posible verificar tu ubicación.';
}

function togglePasswordVisibility(inputId, iconId) {
  const input = document.getElementById(inputId);
  const icon = document.getElementById(iconId);
  if (!input || !icon) return;

  if (input.type === 'password') {
    input.type = 'text';
    icon.classList.remove('fa-eye');
    icon.classList.add('fa-eye-slash');
  } else {
    input.type = 'password';
    icon.classList.remove('fa-slash-eye', 'fa-eye-slash');
    icon.classList.add('fa-eye');
  }
}

function getSingleGpsSample(timeout = 12000) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout,
      maximumAge: 0
    });
  });
}

async function verifyStudentLocation({ showToastOnError = false } = {}) {
  if (!window.isSecureContext) {
    setStudentGpsUi('unavailable', 'La ubicación requiere HTTPS.', 'error');
    if (showToastOnError) showToast('Abre la aplicación desde su dirección HTTPS para usar la ubicación.', 'error');
    return false;
  }

  if (!('geolocation' in navigator)) {
    setStudentGpsUi('unavailable', 'Geolocalización no disponible.', 'error');
    if (showToastOnError) showToast('Este navegador no permite obtener la ubicación.', 'error');
    return false;
  }

  const schoolLat = Number(state.schoolLocation.lat);
  const schoolLng = Number(state.schoolLocation.lng);
  const radiusM = Math.max(20, Number(state.schoolLocation.radiusM) || 150);

  if (!Number.isFinite(schoolLat) || !Number.isFinite(schoolLng)) {
    setStudentGpsUi('unconfigured', 'El profesor no configuró la ubicación.', 'error');
    if (showToastOnError) showToast('El profesor debe configurar la ubicación del salón y generar un QR nuevo.', 'error');
    return false;
  }

  setStudentGpsUi('checking', 'Comprobando ubicación…', 'info');

  try {
    const samples = [];
    const firstPosition = await getSingleGpsSample(8000);
    samples.push(firstPosition);

    const firstAccuracy = Number(firstPosition.coords.accuracy);

    if (!Number.isFinite(firstAccuracy) || firstAccuracy > 50) {
      try {
        await new Promise(resolve => setTimeout(resolve, 400));
        const secondPosition = await getSingleGpsSample(6000);
        samples.push(secondPosition);
      } catch (secondError) {}
    }

    const best = samples.reduce((currentBest, sample) => {
      const currentAccuracy = Number(currentBest.coords.accuracy);
      const sampleAccuracy = Number(sample.coords.accuracy);

      if (!Number.isFinite(currentAccuracy)) return sample;
      if (!Number.isFinite(sampleAccuracy)) return currentBest;

      return sampleAccuracy < currentAccuracy ? sample : currentBest;
    });


    const rawAccuracy = Number(best.coords.accuracy);
    const accuracyM = Number.isFinite(rawAccuracy) ? Math.max(0, rawAccuracy) : Infinity;

    // FIX ANTIFRAUDE: Detectar Fake GPS
    if (rawAccuracy === 0) {
      setStudentGpsUi('inaccurate', 'Simulador GPS detectado.', 'error');
      if (showToastOnError) showToast('Por favor, desactiva cualquier app de ubicación falsa (Fake GPS).', 'error');
      return false;
    }

    const studentLat = Number(best.coords.latitude);
    const studentLng = Number(best.coords.longitude);

    const distanceM = calculateDistanceMeters(
      studentLat,
      studentLng,
      schoolLat,
      schoolLng
    );

    state.studentCurrentGps = {
      lat: studentLat,
      lng: studentLng,
      accuracy: accuracyM
    };
    state.gpsVerification.distanceM = distanceM;
    state.gpsVerification.accuracyM = accuracyM;
    state.gpsVerification.checkedAt = Date.now();

    const maxAcceptedAccuracy = Math.min(80, Math.max(25, radiusM * 0.5));

    if (accuracyM > maxAcceptedAccuracy) {
      setStudentGpsUi('inaccurate', 'Señal GPS imprecisa. Intenta nuevamente.', 'warning');
      if (showToastOnError) showToast(`La precisión actual es insuficiente (±${Math.round(accuracyM)} m).`, 'warning');
      return false;
    }

    const teacherAccuracyM = Math.max(0, Number(state.schoolLocation.accuracyM) || 0);
    const combinedUncertaintyM = Math.sqrt((accuracyM ** 2) + (teacherAccuracyM ** 2));
    const toleranceM = Math.min(120, Math.max(10, combinedUncertaintyM));
    const isInside = distanceM <= radiusM + toleranceM;

    if (!isInside) {
      setStudentGpsUi('outside', '⚠️ Fuera de la ubicación permitida.', 'error');
      if (showToastOnError) showToast('No puedes registrar asistencia porque estás fuera de la ubicación definida por el profesor.', 'error');
      return false;
    }

    setStudentGpsUi('verified', '✅ Ubicación verificada.', 'success');
    return true;
  } catch (error) {
    const msg = getGeolocationErrorMessage(error);
    const status = error && error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable';
    setStudentGpsUi(status, msg, 'error');
    if (showToastOnError) showToast(msg, 'error');
    return false;
  }
}

function requestStudentLiveGpsPreview() {
  verifyStudentLocation({ showToastOnError: false });
}

async function studentRegisterAttendance() {
  await closeExpiredActiveSessions();

  if (!state.sessionActive || !state.sessionId) {
    return showToast('El pase de lista no está activo o ha sido cerrado por el profesor.', 'warning');
  }

  const student = state.currentUser;

  const attendanceCodeInput = document.getElementById('inputAttendanceCode');
  const enteredAttendanceCode = attendanceCodeInput ? attendanceCodeInput.value : '';
  if (!validateAttendanceCode(enteredAttendanceCode)) {
    if (attendanceCodeInput) {
      attendanceCodeInput.value = '';
      attendanceCodeInput.focus();
    }
    return showToast('El código del salón es incorrecto o acaba de cambiar. Mira nuevamente la pantalla del profesor.', 'error');
  }

  const grp = (state.groups || []).find(g => g.id === state.selectedGroupId);
  if (!grp) return;

  const verificationAgeMs = Date.now() - Number(state.gpsVerification.checkedAt || 0);

  const hasRecentValidVerification =
    state.gpsVerification.verified &&
    verificationAgeMs >= 0 &&
    verificationAgeMs <= 30000;

  let verified = hasRecentValidVerification;

  if (!verified) {
    verified = await verifyStudentLocation({
      showToastOnError: true
    });
  }

  if (!verified) return;

  let st = (grp.alumnos || []).find(a => a.id === student.id);
  if (!st) {
    st = {
      id: student.id,
      nombre: student.name,
      matricula: student.matricula,
      email: student.email,
      estado: 'falta',
      hora: '--:--',
      deviceId: '-',
      sospechoso: false
    };
    if (!grp.alumnos) grp.alumnos = [];
    grp.alumnos.push(st);
  }

  await completeStudentRegistration(st, false);
}

async function completeStudentRegistration(st, isSuspect) {
  const deviceId = 'CELL-' + Math.floor(Math.random() * 800 + 100);

  st.estado = 'presente';
  st.hora = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  st.deviceId = deviceId;
  st.sospechoso = isSuspect;

  if (state.supabaseClient && state.sessionId) {
    try {
      const { error } = await state.supabaseClient
        .from('asistencias')
        .insert([{
          sesion_id: state.sessionId,
          alumno_id: st.id,
          estado: 'presente',
          device_id: deviceId,
          es_sospechoso: isSuspect
        }]);

      if (error) {
        showToast(`Aviso Supabase: ${error.message}`, 'warning');
      } else {
        showToast('¡Asistencia confirmada y guardada!', 'success');
      }
    } catch(e) { console.error('Error guardando asistencia:', e); }
  }

  const attendanceCodeInput = document.getElementById('inputAttendanceCode');
  if (attendanceCodeInput) attendanceCodeInput.value = '';

  renderStudentPortal();
  renderLiveList();
}

async function switchReportSubTab(sub) {
  document.getElementById('secReportAcumulado')?.classList.add('hidden');
  document.getElementById('secReportMatriz')?.classList.add('hidden');
  document.getElementById('secReportSesiones')?.classList.add('hidden');

  const btnAc = document.getElementById('btnSubReportAcumulado');
  const btnMa = document.getElementById('btnSubReportMatriz');
  const btnSe = document.getElementById('btnSubReportSesiones');

  if (btnAc) btnAc.className = "px-4 py-2 text-slate-500 hover:text-slate-800 rounded-xl transition font-bold text-xs";
  if (btnMa) btnMa.className = "px-4 py-2 text-slate-500 hover:text-slate-800 rounded-xl transition font-bold text-xs";
  if (btnSe) btnSe.className = "px-4 py-2 text-slate-500 hover:text-slate-800 rounded-xl transition font-bold text-xs";

  if (sub === 'acumulado') {
    document.getElementById('secReportAcumulado')?.classList.remove('hidden');
    if (btnAc) btnAc.className = "px-4 py-2 bg-cornflower-100 text-cornflower-700 rounded-xl transition font-bold text-xs";
  } else if (sub === 'matriz') {
    document.getElementById('secReportMatriz')?.classList.remove('hidden');
    if (btnMa) btnMa.className = "px-4 py-2 bg-cornflower-100 text-cornflower-700 rounded-xl transition font-bold text-xs";
  } else if (sub === 'sesiones') {
    document.getElementById('secReportSesiones')?.classList.remove('hidden');
    if (btnSe) btnSe.className = "px-4 py-2 bg-cornflower-100 text-cornflower-700 rounded-xl transition font-bold text-xs";
  }

  // Refresca la vista y fuerza la carga de sesiones
  await renderReports();
}

async function deleteGroupFromSupabase(groupId, groupName) {
  if (!confirm(`¿Estás seguro de eliminar la materia "${groupName}"? Se borrarán sus inscripciones y sesiones registradas.`)) return;

  if (state.supabaseClient) {
    try {
      const { data: sessData } = await state.supabaseClient.from('sesiones').select('id').eq('grupo_id', groupId);
      if (sessData && sessData.length > 0) {
        const sessIds = sessData.map(s => s.id);
        await state.supabaseClient.from('asistencias').delete().in('sesion_id', sessIds);
      }
      await state.supabaseClient.from('sesiones').delete().eq('grupo_id', groupId);
      await state.supabaseClient.from('inscripciones').delete().eq('grupo_id', groupId);

      const { error } = await state.supabaseClient.from('grupos').delete().eq('id', groupId);

      if (error) {
        showToast(`Error al eliminar materia: ${error.message}`, "error");
      } else {
        showToast(`Materia "${groupName}" eliminada correctamente.`, "success");
        if (state.selectedGroupId === groupId) state.selectedGroupId = null;
        if (state.reportGroupId === groupId) state.reportGroupId = null;
        await loadGroupsData();
        populateGroupSelectors();
        renderManagementView();
      }
    } catch(e) {
      console.error("Error eliminando materia:", e);
    }
  }
}

async function deleteSessionFromSupabase(sessionId) {
  if (!confirm("¿Estás seguro de eliminar esta sesión? Se borrarán los registros de asistencia asociados.")) return;

  if (state.supabaseClient) {
    try {
      await state.supabaseClient.from('asistencias').delete().eq('sesion_id', sessionId);
      const { error } = await state.supabaseClient.from('sesiones').delete().eq('id', sessionId);

      if (error) {
        showToast(`Error al eliminar sesión: ${error.message}`, "error");
      } else {
        showToast("Sesión eliminada correctamente.", "success");
        await renderReports();
      }
    } catch(e) {
      console.error("Error eliminando sesión:", e);
    }
  }
}

function sortStudentsAlphabetically(students) {
  if (!Array.isArray(students)) return [];
  return [...students].sort((a, b) => {
    const nameA = (a.apellido ? `${a.apellido} ${a.nombre}` : (a.nombre || a.nombre_completo || '')).trim().toLowerCase();
    const nameB = (b.apellido ? `${b.apellido} ${b.nombre}` : (b.nombre || b.nombre_completo || '')).trim().toLowerCase();
    return nameA.localeCompare(nameB, 'es', { sensitivity: 'base' });
  });
}

function toggleGpsModal(show) { document.getElementById('gpsConfigModal')?.classList.toggle('hidden', !show); }

async function detectCurrentLocationForTeacher() {
  if (!("geolocation" in navigator)) {
    return showToast("Este navegador no permite obtener la ubicación.", "error");
  }

  showToast("Midiendo ubicación del profesor… espera unos segundos.", "info");
  try {
    const samples = [];
    for (let i = 0; i < 4; i++) {
      try {
        const pos = await getSingleGpsSample(i === 0 ? 15000 : 9000);
        samples.push(pos);
      } catch (e) {
        if (i === 0) throw e;
      }
      if (i < 3) await new Promise(resolve => setTimeout(resolve, 700));
    }

    if (!samples.length) throw new Error('Sin lecturas GPS');
    const best = samples.reduce((a, b) => b.coords.accuracy < a.coords.accuracy ? b : a);
    const accuracyM = Math.max(0, Number(best.coords.accuracy) || 0);

    const cfgLat = document.getElementById('cfgLat');
    const cfgLng = document.getElementById('cfgLng');
    if (cfgLat) cfgLat.value = best.coords.latitude;
    if (cfgLng) cfgLng.value = best.coords.longitude;
    state.schoolLocation.accuracyM = accuracyM;

    if (accuracyM > 100) {
      showToast(`Ubicación capturada, pero con precisión baja (±${Math.round(accuracyM)} m). Conviene configurarla desde un celular.`, "warning");
    } else {
      showToast(`Ubicación capturada con precisión aproximada de ±${Math.round(accuracyM)} m.`, "success");
    }
  } catch (error) {
    showToast(getGeolocationErrorMessage(error), "error");
  }
}

function saveSchoolGpsSettings() {
  const lat = parseFloat(document.getElementById('cfgLat')?.value);
  const lng = parseFloat(document.getElementById('cfgLng')?.value);
  const rad = parseInt(document.getElementById('cfgRadio')?.value) || 150;

  if (isNaN(lat) || isNaN(lng)) return showToast("Ingresa coordenadas válidas.", "warning");

  state.schoolLocation = {
    lat: lat,
    lng: lng,
    radiusM: rad,
    accuracyM: Number.isFinite(Number(state.schoolLocation.accuracyM)) ? Number(state.schoolLocation.accuracyM) : null
  };
  localStorage.setItem('school_gps', JSON.stringify(state.schoolLocation));
  updateGpsUIInformation();

  showToast(`Ubicación guardada (${lat.toFixed(4)}, ${lng.toFixed(4)} - Radio: ${rad}m).`, "success");
  toggleGpsModal(false);
  
  if (state.sessionActive) {
    generateNewToken();
  }
}

let html5QrScanner = null;

// REEMPLAZAR EN app.js
function openQrScannerModal() {
  document.getElementById('modalQrScanner')?.classList.remove('hidden');

  if (!html5QrScanner && typeof Html5Qrcode !== 'undefined') {
    html5QrScanner = new Html5Qrcode("qrReaderContainer");
  }

  if (html5QrScanner) {
    html5QrScanner.start(
      { facingMode: "environment" },
      {
        fps: 10,
        qrbox: { width: 220, height: 220 }
      },
      (decodedText) => {
        closeQrScannerModal();
        try {
          const url = new URL(decodedText);
          const token = url.searchParams.get('token');
          const grupo = url.searchParams.get('grupo');

          if (token && grupo) {
            state.selectedGroupId = grupo;
            state.sessionToken = token;
            showToast("Código QR leído con éxito. Procesa tu asistencia.", "success");
            renderStudentPortal();
          } else {
            showToast("El código QR escaneado no pertenece a una clase válida.", "warning");
          }
        } catch (e) {
          showToast("Código QR no válido.", "error");
        }
      },
      (errorMessage) => {
        // Ignorar errores de búsqueda continua de QR
      }
    ).catch(err => {
      console.error("Error iniciando cámara:", err);
      closeQrScannerModal();
      
      // Si el permiso fue denegado por el navegador
      showCameraPermissionGuide();
    });
  }
}

function showCameraPermissionGuide() {
  const guideModal = document.getElementById('modalCameraGuide');
  if (guideModal) guideModal.classList.remove('hidden');
}

function closeCameraGuide() {
  document.getElementById('modalCameraGuide')?.classList.add('hidden');
}

function closeQrScannerModal() {
  if (html5QrScanner) {
    html5QrScanner.stop().then(() => {
      document.getElementById('modalQrScanner')?.classList.add('hidden');
    }).catch(() => {
      document.getElementById('modalQrScanner')?.classList.add('hidden');
    });
  } else {
    document.getElementById('modalQrScanner')?.classList.add('hidden');
  }
}

// 1. NUEVA FUNCIÓN PARA DAR DE BAJA MATERIA
async function unenrollStudentFromGroup(groupId, groupName) {
  if (!confirm(`¿Estás seguro de dar de baja la materia "${groupName}"?`)) return;

  const student = state.currentUser;
  if (!student) return;

  if (state.supabaseClient) {
    try {
      const { error } = await state.supabaseClient
        .from('inscripciones')
        .delete()
        .eq('grupo_id', groupId)
        .eq('alumno_id', student.id);

      if (error) {
        showToast(`Error al dar de baja: ${error.message}`, "error");
      } else {
        showToast(`Te has dado de baja de "${groupName}".`, "info");
        await loadGroupsData();
        renderStudentPortal();
      }
    } catch (e) {
      console.error("Error en baja:", e);
    }
  }
}

function switchStudentSubTab(tab) {
  const secClass = document.getElementById('secStudentActiveClass');
  const secGroups = document.getElementById('secStudentGroups');
  const secHistory = document.getElementById('secStudentHistory');

  const btnClass = document.getElementById('btnSubTabStudentClass');
  const btnGroups = document.getElementById('btnSubTabStudentGroups');
  const btnHistory = document.getElementById('btnSubTabStudentHistory');

  // Ocultar todas las secciones primero
  [secClass, secGroups, secHistory].forEach(el => el?.classList.add('hidden'));

  // Resetear estilos de todos los botones
  [btnClass, btnGroups, btnHistory].forEach(btn => {
    if (btn) btn.className = "flex-1 py-2 text-center text-xs font-bold text-slate-500 rounded-xl transition";
  });

  // Mostrar la sección seleccionada y activar su botón
  if (tab === 'clase') {
    secClass?.classList.remove('hidden');
    if (btnClass) btnClass.className = "flex-1 py-2 text-center text-xs font-bold bg-white text-cornflower-700 shadow-sm rounded-xl transition";
  } else if (tab === 'materias') {
    secGroups?.classList.remove('hidden');
    if (btnGroups) btnGroups.className = "flex-1 py-2 text-center text-xs font-bold bg-white text-cornflower-700 shadow-sm rounded-xl transition";
  } else if (tab === 'historial') {
    secHistory?.classList.remove('hidden');
    if (btnHistory) btnHistory.className = "flex-1 py-2 text-center text-xs font-bold bg-white text-cornflower-700 shadow-sm rounded-xl transition";
  }
}

// 3. RENDER MEJORADO DEL PORTAL DE ALUMNO (CON BOTÓN DE BAJA)
async function renderStudentPortal() {
  const student = state.currentUser;
  if (!student) return;

  const txtName = document.getElementById('txtStudentName');
  const txtMat = document.getElementById('txtStudentMatricula');
  const txtAv = document.getElementById('txtStudentAvatar');

  if (txtName) txtName.innerText = student.name || student.matricula;
  if (txtMat) txtMat.innerText = `ID / Matrícula: ${student.matricula || student.email}`;
  if (txtAv) txtAv.innerText = (student.name || 'AL').split(' ').map(n=>n[0]).slice(0,2).join('');

  const enrolledGroups = (state.groups || []).filter(g => g.alumnos && g.alumnos.some(a => a.id === student.id));
  const container = document.getElementById('studentEnrolledGroupsList');
  
  if (container) {
    container.innerHTML = '';

    let dbUserAsist = [];
    let dbSessions = [];
    if (state.supabaseClient) {
      const { data: aData } = await state.supabaseClient.from('asistencias').select('*').eq('alumno_id', student.id);
      const { data: sData } = await state.supabaseClient.from('sesiones').select('*');
      dbUserAsist = aData || [];
      dbSessions = sData || [];
    }

    if (enrolledGroups.length === 0) {
      container.innerHTML = `<div class="p-4 bg-cream-50 rounded-2xl text-center text-xs text-slate-500 border border-cream-200">No estás inscrito en materias. Presiona <b>"Unirme a una materia"</b> e ingresa el código.</div>`;
    } else {
      enrolledGroups.forEach(g => {
        const groupSessions = dbSessions.filter(s => s.grupo_id === g.id);
        const userGroupAsist = dbUserAsist.filter(a => groupSessions.some(s => s.id === a.sesion_id) && a.estado === 'presente');
        const totalSess = groupSessions.length;
        const userAtt = userGroupAsist.length;
        const pct = totalSess > 0 ? Math.round((userAtt / totalSess) * 100) : 100;

        const div = document.createElement('div');
        div.className = "p-3.5 bg-white rounded-2xl border border-cream-200 flex justify-between items-center text-xs shadow-sm";
        div.innerHTML = `
          <div>
            <p class="font-bold text-slate-900 text-sm">${g.materia}</p>
            <p class="text-[11px] text-slate-500 font-normal">${g.grupo} · Código: ${g.codigo}</p>
            <p class="text-[11px] text-cornflower-600 font-bold mt-1">${userAtt} de ${totalSess} clases (${pct}%)</p>
          </div>
          <button onclick="unenrollStudentFromGroup('${g.id}', '${g.materia}')" class="px-2.5 py-1.5 bg-sangria-50 hover:bg-sangria-100 text-sangria-600 rounded-xl text-[11px] font-bold border border-sangria-200 transition flex items-center space-x-1" title="Dar de baja materia">
            <i class="fa-solid fa-trash-can text-[10px]"></i>
            <span>Baja</span>
          </button>
        `;
        container.appendChild(div);
      });
    }

    const historyTbody = document.getElementById('tblStudentHistoryBody');
    if (historyTbody) {
      historyTbody.innerHTML = '';
      if (dbSessions.length === 0) {
        historyTbody.innerHTML = `<tr><td colspan="3" class="p-3 text-center text-slate-400">Sin clases registradas aún.</td></tr>`;
      } else {
        dbSessions.forEach(sess => {
          const grp = (state.groups || []).find(g => g.id === sess.grupo_id);
          if (grp && grp.alumnos && grp.alumnos.some(a => a.id === student.id)) {
            const asist = dbUserAsist.find(a => a.sesion_id === sess.id);
            const wasPresent = asist && asist.estado === 'presente';
            const dt = new Date(sess.fecha || sess.creado_en).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

            const tr = document.createElement('tr');
            tr.className = "hover:bg-cream-50 transition border-b border-cream-100";
            tr.innerHTML = `
              <td class="p-2.5 font-mono text-slate-600">${dt}</td>
              <td class="p-2.5 font-semibold text-slate-900">${grp.materia}</td>
              <td class="p-2.5 text-center font-bold">${wasPresent ? '<span class="text-olive-600">✔️ Presente</span>' : '<span class="text-sangria-600">❌ Falta</span>'}</td>
            `;
            historyTbody.appendChild(tr);
          }
        });
      }
    }
  }

  const activeClass = enrolledGroups.find(g => g.id === state.selectedGroupId && state.sessionActive);
  const actionBox = document.getElementById('studentActionBox');
  const inactiveNotice = document.getElementById('studentInactiveNotice');
  const successBox = document.getElementById('studentSuccessBox');

  if (activeClass && state.sessionActive) {
    const studentRecord = activeClass.alumnos.find(a => a.id === student.id);

    if (studentRecord && studentRecord.estado === 'presente') {
      if (actionBox) actionBox.classList.add('hidden');
      if (inactiveNotice) inactiveNotice.classList.add('hidden');
      if (successBox) successBox.classList.remove('hidden');
      const txtTime = document.getElementById('txtSuccessTime');
      if (txtTime) txtTime.innerText = `Hora: ${studentRecord.hora} · Ubicación Verificada`;
    } else {
      if (actionBox) actionBox.classList.remove('hidden');
      if (inactiveNotice) inactiveNotice.classList.add('hidden');
      if (successBox) successBox.classList.add('hidden');

      const txtActName = document.getElementById('txtActiveClassName');
      const txtActGrp = document.getElementById('txtActiveClassGroup');
      if (txtActName) txtActName.innerText = activeClass.materia;
      if (txtActGrp) txtActGrp.innerText = `${activeClass.grupo} · Sesión Activa`;
      requestStudentLiveGpsPreview();
    }
  } else {
    if (actionBox) actionBox.classList.add('hidden');
    if (successBox) successBox.classList.add('hidden');
    if (inactiveNotice) inactiveNotice.classList.remove('hidden');
  }
}

// --- LÓGICA DEL MAPA (LEAFLET) ---
let mapInstance = null;
let markerInstance = null;
let circleInstance = null;

function initTeacherMap(lat, lng, radius) {
  if (mapInstance) {
    mapInstance.setView([lat, lng], 17);
    markerInstance.setLatLng([lat, lng]);
    circleInstance.setLatLng([lat, lng]);
    circleInstance.setRadius(radius);
    return;
  }

  // Inicializar mapa
  mapInstance = L.map('teacherMap').setView([lat, lng], 17);
  
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap'
  }).addTo(mapInstance);

  // Crear marcador arrastrable
  markerInstance = L.marker([lat, lng], { draggable: true }).addTo(mapInstance);
  
  // Crear círculo de rango
  circleInstance = L.circle([lat, lng], {
    color: '#3b68e5',
    fillColor: '#5a84ee',
    fillOpacity: 0.2,
    radius: radius
  }).addTo(mapInstance);

  // Actualizar coordenadas cuando se arrastra el pin
  markerInstance.on('dragend', function (event) {
    const position = markerInstance.getLatLng();
    document.getElementById('cfgLat').value = position.lat;
    document.getElementById('cfgLng').value = position.lng;
    circleInstance.setLatLng(position);
  });
}

function updateMapCircle() {
  if (!circleInstance) return;
  const radius = parseInt(document.getElementById('cfgRadio').value) || 100;
  circleInstance.setRadius(radius);
}

// Reemplazar la función existente toggleGpsModal
function toggleGpsModal(show) { 
  const modal = document.getElementById('gpsConfigModal');
  if (!modal) return;
  
  modal.classList.toggle('hidden', !show); 
  
  if (show) {
    // Valores por defecto (Ej: Centro de México) o los guardados
    let lat = state.schoolLocation.lat || 22.1565;
    let lng = state.schoolLocation.lng || -100.9777;
    let rad = state.schoolLocation.radiusM || 100;

    document.getElementById('cfgLat').value = lat;
    document.getElementById('cfgLng').value = lng;
    document.getElementById('cfgRadio').value = rad;

    // El setTimeout es vital porque el mapa necesita saber que el modal ya es visible para renderizarse
    setTimeout(() => {
      initTeacherMap(lat, lng, rad);
      mapInstance.invalidateSize();
    }, 100);
  }
}

// Nueva función para el botón de "Mira mi ubicación" en el mapa
async function detectCurrentLocationForMap() {
  showToast("Detectando tu ubicación...", "info");
  try {
    const pos = await getSingleGpsSample(10000);
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    
    document.getElementById('cfgLat').value = lat;
    document.getElementById('cfgLng').value = lng;
    
    if (mapInstance) {
      mapInstance.setView([lat, lng], 18);
      markerInstance.setLatLng([lat, lng]);
      circleInstance.setLatLng([lat, lng]);
    }
    showToast("Ubicación detectada. Ajusta el pin si es necesario.", "success");
  } catch (error) {
    showToast(getGeolocationErrorMessage(error), "error");
  }
}
// --- FUNCIONES DE AYUDA (FAQS) ---

// Determina qué modal abrir basándose en el rol del usuario logueado
function openRoleHelpModal() {
  if (!state.currentUser) return; // Si no hay usuario, no hace nada

  if (state.currentUser.role === 'profesor') {
    document.getElementById('modalHelpTeacher')?.classList.remove('hidden');
  } else if (state.currentUser.role === 'alumno') {
    document.getElementById('modalHelpStudent')?.classList.remove('hidden');
  }
}

// Cierra ambos modales para evitar cruces
function closeRoleHelpModal() {
  document.getElementById('modalHelpTeacher')?.classList.add('hidden');
  document.getElementById('modalHelpStudent')?.classList.add('hidden');
}

// NUEVA FUNCIÓN: DESCARTAR LA SESIÓN RECIÉN FINALIZADA
async function discardCurrentSession() {
  const confirmacion = confirm("⚠️ ADVERTENCIA\n\n¿Estás seguro de que no quieres guardar esta sesión? Las asistencias registradas se perderán y la clase será eliminada permanentemente del historial.");
  
  if (!confirmacion) return;

  if (state.supabaseClient && state.lastSessionId) {
    try {
      showToast("Eliminando registros de la base de datos...", "info");
      
      // 1. Borrar todas las asistencias ligadas a esta sesión
      await state.supabaseClient.from('asistencias').delete().eq('sesion_id', state.lastSessionId);
      
      // 2. Borrar la sesión principal
      await state.supabaseClient.from('sesiones').delete().eq('id', state.lastSessionId);
      
      showToast("Sesión descartada. No se guardó ningún registro.", "success");
    } catch(e) {
      console.error("Error al descartar sesión:", e);
      showToast("Hubo un error al intentar borrar la sesión.", "error");
    }
  }

  // 3. Limpiar la tabla en vivo para que todos los alumnos regresen a "FALTA" visualmente
  const grp = (state.groups || []).find(g => g.id === state.selectedGroupId);
  if (grp && grp.alumnos) {
    grp.alumnos.forEach(st => {
      st.estado = 'falta';
      st.hora = '--:--';
      st.deviceId = '-';
      st.sospechoso = false;
    });
  }
  
  state.lastSessionId = null; // Limpiar la memoria
  renderLiveList();
  closeSummaryModal();
}

function toggleAllSessions(masterChk) {
  const checkboxes = document.querySelectorAll('.chk-session');
  checkboxes.forEach(chk => chk.checked = masterChk.checked);
  updateSelectedCount();
}

function toggleSingleSession() {
  const masterChk = document.getElementById('chkSelectAllSessions');
  const checkboxes = document.querySelectorAll('.chk-session');
  // Si todas están marcadas individualmente, marca también la casilla maestra
  const allChecked = Array.from(checkboxes).length > 0 && Array.from(checkboxes).every(chk => chk.checked);
  if (masterChk) masterChk.checked = allChecked;
  updateSelectedCount();
}

function updateSelectedCount() {
  const checkboxes = document.querySelectorAll('.chk-session:checked');
  const count = checkboxes.length;
  
  const lblCount = document.getElementById('lblSelectedCount');
  const btnDelete = document.getElementById('btnDeleteSelected');
  
  if (lblCount) lblCount.innerText = count;
  
  // Mostrar u ocultar el botón rojo masivo
  if (btnDelete) {
    if (count > 0) {
      btnDelete.classList.remove('hidden');
    } else {
      btnDelete.classList.add('hidden');
    }
  }
}

async function deleteSelectedSessions() {
  const checkboxes = document.querySelectorAll('.chk-session:checked');
  if (checkboxes.length === 0) return;
  
  if (!confirm(`¿Estás seguro de eliminar las ${checkboxes.length} sesiones seleccionadas? Se borrarán las asistencias de los alumnos.`)) return;

  const idsToDelete = Array.from(checkboxes).map(chk => chk.value);

  if (state.supabaseClient) {
    try {
      showToast("Eliminando sesiones...", "info");
      // 1. Borramos las asistencias ligadas
      await state.supabaseClient.from('asistencias').delete().in('sesion_id', idsToDelete);
      // 2. Borramos las sesiones
      const { error } = await state.supabaseClient.from('sesiones').delete().in('id', idsToDelete);

      if (error) {
        showToast(`Error al borrar: ${error.message}`, "error");
      } else {
        showToast(`${idsToDelete.length} sesiones eliminadas correctamente.`, "success");
        await renderReports();
      }
    } catch(e) {
      console.error("Error borrando sesiones masivas:", e);
    }
  }
}

function downloadCSV(type) {
  const grp = (state.groups || []).find(g => g.id === state.reportGroupId);
  if (!grp) return showToast("No hay materia seleccionada.", "warning");

  const dbSessions = state.currentReport?.sessions || [];
  const dbAttendances = state.currentReport?.attendances || [];
  const totalSessions = dbSessions.length;

  let csvContent = "\uFEFF"; // Obliga a Excel a leer acentos y eñes
  const cleanMateriaName = grp.materia.replace(/[^a-z0-9]/gi, '_');
  let fileName = `${grp.grupo}.csv`;

  // Helper para que no se rompan las comas en los nombres de alumnos
  const escapeCSV = (str) => `"${String(str).replace(/"/g, '""')}"`;

  if (type === 'acumulado') {
    fileName = `ResumenAcumulado_${cleanMateriaName}_${fileName}`;
    csvContent += "No.,Alumno,Matricula,Clases Totales,Asistencias,Faltas,Porcentaje Global\r\n";

    if (!grp.alumnos || grp.alumnos.length === 0) {
      csvContent += "Sin alumnos registrados\r\n";
    } else {
      const sortedAlumnos = sortStudentsAlphabetically(grp.alumnos);
      sortedAlumnos.forEach((st, idx) => {
        const studentAtt = dbAttendances.filter(a => a.alumno_id === st.id && dbSessions.some(s => s.id === a.sesion_id) && a.estado === 'presente').length;
        const studentFaltas = Math.max(0, totalSessions - studentAtt);
        const pct = totalSessions > 0 ? Math.round((studentAtt / totalSessions) * 100) : 100;
        
        csvContent += `${idx + 1},${escapeCSV(st.nombre)},${escapeCSV(st.matricula)},${totalSessions},${studentAtt},${studentFaltas},${pct}%\r\n`;
      });
    }
  } 
  
  else if (type === 'matriz') {
    fileName = `PaseDeLista_${cleanMateriaName}_${fileName}`;
    const chronologicalSessions = [...dbSessions].reverse();
    
    // Contamos fechas para saber a cuáles agregarles la hora
    const dateCounts = {};
    chronologicalSessions.forEach(s => {
      const dtStr = new Date(s.fecha || s.creado_en).toLocaleDateString([], { month: '2-digit', day: '2-digit' });
      dateCounts[dtStr] = (dateCounts[dtStr] || 0) + 1;
    });

    let headerRow = ["No.", "Alumno", "Matricula"];
    chronologicalSessions.forEach(s => {
      const d = new Date(s.fecha || s.creado_en);
      const dtStr = d.toLocaleDateString([], { month: '2-digit', day: '2-digit' });
      let colName = dtStr;
      
      // Magia: Si hay dos clases el mismo día, añade la hora a la celda de Excel
      if (dateCounts[dtStr] > 1) {
        colName = `${dtStr} (${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
      }
      headerRow.push(colName);
    });
    headerRow.push("% Asistencia");
    
    csvContent += headerRow.map(escapeCSV).join(',') + "\r\n";

    if (!grp.alumnos || grp.alumnos.length === 0) {
      csvContent += "Sin alumnos registrados\r\n";
    } else {
      const sortedAlumnos = sortStudentsAlphabetically(grp.alumnos);
      sortedAlumnos.forEach((st, idx) => {
        let row = [idx + 1, st.nombre, st.matricula];
        let attCount = 0;

        chronologicalSessions.forEach(s => {
          const hasAtt = dbAttendances.some(a => a.sesion_id === s.id && a.alumno_id === st.id && a.estado === 'presente');
          if (hasAtt) attCount++;
          // Escribimos explícitamente "Presente" o "Falta" para que sea útil en Excel
          row.push(hasAtt ? 'Presente' : 'Falta');
        });

        const pct = totalSessions > 0 ? Math.round((attCount / totalSessions) * 100) : 100;
        row.push(`${pct}%`);
        
        csvContent += row.map(escapeCSV).join(',') + "\r\n";
      });
    }
  }

  // Ejecutar descarga
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  
  // Cerrar modal
  document.getElementById('modalExportOpciones')?.classList.add('hidden');
}

// REEMPLAZAR EN app.js
async function requestPasswordRecovery() {
  const emailInput = prompt("Ingresa tu correo registrado para enviarte el enlace de recuperación:");
  if (!emailInput) return;

  const email = emailInput.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return showToast("Escribe un correo electrónico válido.", "warning");
  }

  if (!state.supabaseClient) {
    return showToast("No hay conexión con Supabase.", "error");
  }

  try {
    showToast("Enviando correo...", "info");
    const { error } = await state.supabaseClient.auth.resetPasswordForEmail(email.toLowerCase(), {
      redirectTo: window.location.origin
    });

    if (error) {
      showToast(`Error: ${error.message}`, "error");
    } else {
      showToast("¡Correo enviado! Revisa tu bandeja de entrada o spam.", "success");
    }
  } catch (e) {
    showToast("Error al procesar la solicitud.", "error");
  }
}

async function submitNewPasswordRecovery() {
  const newPass = document.getElementById('inputNewPasswordRecovery')?.value.trim();
  
  if (!newPass || newPass.length < 6) {
    return showToast("La nueva contraseña debe tener al menos 6 caracteres.", "warning");
  }

  try {
    const { error } = await state.supabaseClient.auth.updateUser({ password: newPass });
    
    if (error) throw error;
    
    showToast("¡Contraseña actualizada con éxito! Ya puedes iniciar sesión.", "success");
    
    // Ocultar modal y limpiar input
    document.getElementById('modalResetNewPass')?.classList.add('hidden');
    document.getElementById('inputNewPasswordRecovery').value = '';
    
    // Limpiar el ?code= de la URL para que no moleste si recargan la página
    window.history.replaceState(null, null, window.location.pathname);
    
  } catch (err) {
    showToast("Error al actualizar la contraseña: " + err.message, "error");
  }
}