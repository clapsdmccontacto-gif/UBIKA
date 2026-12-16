/* UBIKA en línea: conecta la app con la base de datos de la empresa (Supabase).
   La usan el programa de Windows (modo 'pc') y la app del celular (modo 'celular').
   - Sesión: el computador entra con la cuenta de su equipo (la crea la activación con la clave de licencia);
     en el celular entra cada persona con código de empresa, usuario y contraseña.
   - Movimientos: usa la cola sin conexión de la app (Cloud) contra la tabla «eventos» de su empresa.
   - Usuarios: lo que el administrador crea o cambia en Usuarios se lleva también a la base de datos,
     para que esas personas puedan entrar desde el celular.
   Se carga después de la app (y de ubika-desktop.js en el computador). */
(function () {
  'use strict';
  var D = window.ubikaDesk || null;
  var CFG = window.UBIKA_NUBE_CFG || (D && D.plan && D.plan.nube) || null;
  if (!CFG || !CFG.url || !CFG.key) return;                    // versión sin servidor configurado: todo sigue local
  var MODO = CFG.modo || 'pc';
  var BASE = String(CFG.url).replace(/\/+$/, '');
  var LS = { ses: STORE_PREFIX + 'nube_sesion', info: STORE_PREFIX + 'nube_info', huella: STORE_PREFIX + 'nube_huella', plan: STORE_PREFIX + 'nube_plan' };
  var ses = load(LS.ses, null);

  function limpiar(m) { return String(m || '').replace(/^[A-Z]+:\s*/, ''); }
  function aviso(msg) { try { toast(msg, true); } catch (e) {} }
  function huella() {
    var h = load(LS.huella, null);
    if (MODO === 'pc' && CFG.huella) h = CFG.huella;
    if (!h) { h = (MODO === 'pc' ? 'pc-' : 'cel-') + uid(); }
    store(LS.huella, h); return h;
  }
  /* número de terminal (1 a 9) para que dos equipos sin conexión no repitan correlativos */
  function terminalDe(h) { var n = 0; for (var i = 0; i < h.length; i++) n = (n * 31 + h.charCodeAt(i)) >>> 0; return n % 9 + 1; }

  /* ---------- sesión ---------- */
  function guardarSes(j) { ses = { at: j.access_token, rt: j.refresh_token, exp: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600) }; store(LS.ses, ses); }
  function borrarSes() { ses = null; store(LS.ses, undefined); }
  async function auth(grant, body) {
    var r = await fetch(BASE + '/auth/v1/token?grant_type=' + grant, { method: 'POST', headers: { apikey: CFG.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) { var e = new Error(j.error_description || j.msg || j.message || j.error || ('HTTP ' + r.status)); e.http = r.status; throw e; }
    return j;
  }
  var renovando = null;
  function token(forzar) {
    if (ses && ses.at && !forzar && ses.exp - 60 > Date.now() / 1000) return Promise.resolve(ses.at);
    if (renovando) return renovando;
    renovando = (async function () {
      try {
        if (ses && ses.rt) {
          try { guardarSes(await auth('refresh_token', { refresh_token: ses.rt })); return ses.at; }
          catch (e) { if (!e.http) throw e; }                    // sin internet: se reintenta después
        }
        if (MODO === 'pc' && D && D.nubeCredenciales) {
          var c = await D.nubeCredenciales();
          if (c && c.correo) { guardarSes(await auth('password', { email: c.correo, password: c.clave })); return ses.at; }
        }
        borrarSes();
        var e2 = new Error('La sesión terminó: vuelva a entrar'); e2.http = 401; throw e2;
      } finally { renovando = null; }
    })();
    return renovando;
  }
  async function llamar(url, opt) {
    opt = opt || {};
    for (var intento = 0; intento < 2; intento++) {
      var t = await token(intento > 0);
      var ctl = new AbortController(), tm = setTimeout(function () { ctl.abort(); }, 20000), r;
      try { r = await fetch(url, Object.assign({}, opt, { signal: ctl.signal, headers: Object.assign({ apikey: CFG.key, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, opt.headers || {}) })); }
      finally { clearTimeout(tm); }
      if (r.status === 401 && intento === 0) continue;
      if (!r.ok) {
        var txt = await r.text().catch(function () { return ''; }), msg = txt;
        try { var j = JSON.parse(txt); msg = j.error || j.message || j.msg || txt; } catch (e) {}
        var err = new Error(limpiar(msg) || ('HTTP ' + r.status)); err.http = r.status; throw err;
      }
      return r;
    }
  }
  function rest(path, opt) { return llamar(BASE + '/rest/v1/' + path, opt); }
  async function rpc(nombre, args) { var r = await rest('rpc/' + nombre, { method: 'POST', body: JSON.stringify(args || {}) }); var t = await r.text(); return t ? JSON.parse(t) : null; }
  async function funcion(nombre, body) { var r = await llamar(BASE + '/functions/v1/' + nombre, { method: 'POST', body: JSON.stringify(body || {}) }); return r.json(); }

  /* ---------- movimientos: la cola de la app contra la tabla «eventos» ---------- */
  function bodega() { return Math.max(1, parseInt((DEVICE.cloud || {}).warehouse, 10) || 1); }
  Cloud.request = function (path, opt) { return rest(path, opt); };
  Cloud.push = async function () {
    var batch = this.queue.slice(0, 200);
    if (!batch.length) return 0;
    var b = bodega();
    await rest('eventos?on_conflict=empresa_id,id', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(batch.map(function (e) { return { id: e.id, bodega: b, type: e.t, payload: e, user_name: e.by && e.by.n, device: e.dev, client_ts: e.at }; }))
    });
    return batch.length;
  };
  Cloud.pull = async function () {
    var got = 0, pulled = [], b = bodega();
    for (;;) {
      var r = await rest('eventos?select=seq,payload&bodega=eq.' + b + '&seq=gt.' + this.seq + '&order=seq.asc&limit=1000');
      var rows = await r.json();
      for (var k = 0; k < rows.length; k++) {
        var row = rows[k];
        applyEvent(this.base, row.payload); pulled.push(row.payload);
        this.seq = Math.max(this.seq, +row.seq);
        var i = this.queue.findIndex(function (e) { return e.id === row.payload.id; });
        if (i >= 0) this.queue.splice(i, 1);
      }
      got += rows.length;
      if (rows.length < 1000) break;
    }
    try { archiveAfter(pulled, this.base); } catch (e) { console.warn('Archivo', e); }
    return got;
  };
  Cloud.test = async function (cfg) {
    try {
      var r = await rest('eventos?select=seq&bodega=eq.' + (parseInt(cfg.warehouse, 10) || 1) + '&order=seq.desc&limit=1');
      var rows = await r.json();
      return { ok: true, count: rows.length ? +rows[0].seq : 0, empty: !rows.length };
    } catch (e) { return { ok: false, error: e.message || String(e) }; }
  };
  document.addEventListener('visibilitychange', function () { if (!document.hidden && DEVICE.dataMode === 'cloud') Cloud.sync(); });

  /* ---------- usuarios: lo que se crea o cambia en la app va también a la base de datos ---------- */
  var claves = new Map();
  var _hashPass = hashPass;
  hashPass = async function (p, salt) {
    if (salt) { claves.set(salt, p); if (claves.size > 8) claves.delete(claves.keys().next().value); }
    return _hashPass.apply(this, arguments);
  };
  function rolNube(r) { return r === 'admin' || r === 'supervisor' ? r : 'operario'; }
  function subirUsuario(du) {
    var u = (S.users || []).find(function (x) { return x.user === du.user; });
    if (!u || !currentUser) return;
    var clave = du.salt ? claves.get(du.salt) : undefined;
    if (du.salt) claves.delete(du.salt);
    var propio = u.user === currentUser.user;
    var body = { accion: 'guardar', usuario: u.user };
    if (currentUser.role === 'admin') { body.nombre = u.name || u.user; body.rol = rolNube(u.role); }
    else if (!propio || !clave) return;
    if (clave) {
      if (clave.length < 6) { aviso('La contraseña de ' + u.user + ' sirve en este equipo; para entrar desde el celular necesita al menos 6 caracteres.'); delete body.clave; }
      else body.clave = clave;
    }
    funcion('usuarios', body).catch(function (e) {
      if (/Falta la clave/.test(e.message)) aviso(u.user + ' aún no entra desde el celular: asígnele una contraseña con el botón «Clave».');
      else if (e.http) aviso('Usuario ' + u.user + ': ' + e.message);
      else aviso('Sin internet: ' + u.user + ' quedó en este equipo. Vuelva a guardar su contraseña con internet para usarla en el celular.');
    });
  }
  var _commit = commit;
  commit = function () {
    var items = Array.prototype.slice.call(arguments);
    var r = _commit.apply(this, arguments);
    if (DEVICE.dataMode === 'cloud' && r) items.forEach(function (it) {
      if (!Array.isArray(it) || !it[1]) return;
      if (it[0] === 'USER_UPSERT' && it[1].user) subirUsuario(it[1].user);
      else if (it[0] === 'USER_DELETE' && currentUser && currentUser.role === 'admin') funcion('usuarios', { accion: 'eliminar', usuario: it[1].user }).catch(function (e) { aviso('No se pudo quitar ' + it[1].user + ' de la base de datos: ' + e.message); });
    });
    return r;
  };

  /* ---------- panel «UBIKA en línea» (estado, código de empresa y equipos) ---------- */
  var CSS = '.nb-kv{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin:0 0 14px}.nb-kv dt{color:var(--muted)}.nb-kv dd{margin:0;font-weight:600}' +
    '.nb-cod{font:700 22px ui-monospace,Menlo,monospace;letter-spacing:.08em}.nb-eq{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line)}' +
    '.nb-eq b{display:block}.nb-eq small{color:var(--muted)}.nb-eq .btn{margin-left:auto}.nb-off{opacity:.5}';
  var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  try {
    if (!ICONS.monitor) ICONS.monitor = '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>';
    if (!ICONS.phone) ICONS.phone = '<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>';
  } catch (e) {}
  /* la configuración manual de Supabase de la app queda oculta: UBIKA se conecta sola */
  var st2 = document.createElement('style'); st2.textContent = '#cfgTabs [data-cfg="datos"]{display:none!important}'; document.head.appendChild(st2);
  function fecha(s) { try { return new Date(s).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return s; } }
  var NPLAN = { BOD: 'Bodega', OPE: 'Operación', EMP: 'Empresa' };
  async function panel() {
    var info = load(LS.info, null), conectado = DEVICE.dataMode === 'cloud' && info;
    var body = sheet('nubeModal', { title: 'UBIKA en línea', icon: 'cloud', wide: false });
    if (!conectado) {
      body.innerHTML = '<p>Conecte esta bodega con la base de datos de su empresa: los demás computadores y los celulares verán el mismo stock al día. Sin internet, UBIKA sigue trabajando y sube lo pendiente al volver la conexión.</p>' +
        '<div class="row end" style="margin-top:18px"><button class="btn big primary" type="button" id="nbCon">' + ic('cloud') + 'Conectar en línea</button></div>';
      body.querySelector('#nbCon').onclick = function () { closeModal('nubeModal'); conectar(); };
      return openModal('nubeModal');
    }
    var n = Cloud.queue.length;
    var estado = Cloud.status === 'ok' ? 'Al día' + (Cloud.lastSync ? ' · ' + fecha(Cloud.lastSync) : '') : Cloud.status === 'offline' ? 'Sin internet' + (n ? ' · ' + n + ' pendiente(s)' : '') : Cloud.status === 'error' ? 'Error: ' + (Cloud.error || '') : 'Sincronizando…';
    body.innerHTML = '<dl class="nb-kv"><dt>Empresa</dt><dd>' + esc(info.nombre || '') + '</dd><dt>Código de empresa</dt><dd class="nb-cod">' + esc(info.codigo || '') + '</dd>' +
      '<dt>Plan</dt><dd>' + esc(NPLAN[info.plan] || info.plan || '') + (info.bodegas > 1 ? ' · bodega ' + bodega() : '') + '</dd><dt>Estado</dt><dd>' + esc(estado) + '</dd></dl>' +
      '<p class="hint">Para entrar desde el celular: abrir la app de UBIKA en el navegador y escribir el código de empresa, el usuario y su contraseña.</p>' +
      '<div id="nbEquipos"></div><div class="row end" style="margin-top:18px;gap:8px">' +
      (MODO === 'pc' ? '<button class="btn" type="button" id="nbOff">Dejar de trabajar en línea</button>' : '<button class="btn" type="button" id="nbSalir">' + ic('logout') + 'Cerrar sesión</button>') +
      '<button class="btn primary" type="button" id="nbSync">' + ic('refresh') + 'Sincronizar ahora</button></div>';
    body.querySelector('#nbSync').onclick = function () { Cloud.sync(true).then(function () { panel(); }); };
    var off = body.querySelector('#nbOff'); if (off) off.onclick = function () { closeModal('nubeModal'); setLocalMode(); };
    var sal = body.querySelector('#nbSalir'); if (sal) sal.onclick = function () { closeModal('nubeModal'); logout(); };
    openModal('nubeModal');
    if (!currentUser || currentUser.role !== 'admin') return;
    try {
      var eq = await (await rest('dispositivos?select=id,tipo,nombre,activo,ultimo_uso&order=tipo.desc,creado.asc')).json();
      var box = body.querySelector('#nbEquipos'); if (!box) return;
      box.innerHTML = '<h3 style="margin:8px 0 4px">Equipos conectados</h3>' + eq.map(function (d) {
        return '<div class="nb-eq' + (d.activo ? '' : ' nb-off') + '">' + ic(d.tipo === 'pc' ? 'monitor' : 'phone') + '<span><b>' + esc(d.nombre || (d.tipo === 'pc' ? 'Computador' : 'Celular')) + '</b><small>' + (d.activo ? 'Último uso ' + fecha(d.ultimo_uso) : 'Liberado') + '</small></span>' +
          (d.activo ? '<button class="btn small" type="button" data-lib="' + esc(d.id) + '">Liberar</button>' : '') + '</div>';
      }).join('') + '<p class="hint">Libere un equipo perdido o que ya no se usa para que entre otro en su lugar.</p>';
      box.onclick = async function (e) {
        var b = e.target.closest('[data-lib]'); if (!b) return;
        if (!await ask({ title: 'Liberar equipo', msg: 'Ese equipo dejará de ver y registrar movimientos hasta que vuelva a entrar.', okText: 'Liberar', danger: true })) return;
        try { await rpc('liberar_equipo', { p_id: b.dataset.lib }); ok('Equipo liberado'); panel(); } catch (err) { fail(err.message); }
      };
    } catch (e) {}
  }
  window.UBIKA_NUBE = { panel: panel, sync: function () { return Cloud.sync(true); } };
  /* acceso desde «Mi cuenta» */
  new MutationObserver(function () {
    var m = document.getElementById('accountModal'); if (!m || !m.classList.contains('on')) return;
    var b = m.querySelector('.modalbody'); if (!b || b.querySelector('#nbAcc')) return;
    b.insertAdjacentHTML('afterbegin', '<button class="btn" type="button" id="nbAcc" style="margin-bottom:12px">' + ic('cloud') + 'UBIKA en línea</button>');
    b.querySelector('#nbAcc').onclick = function () { closeModal('accountModal'); panel(); };
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  /* ======================= computador ======================= */
  async function conectar() {
    if (!currentUser || currentUser.role !== 'admin') return fail('Solo el administrador puede conectar UBIKA en línea');
    if (DEVICE.dataMode === 'cloud') return panel();
    if (!navigator.onLine) return fail('Para conectar por primera vez se necesita internet');
    var p = await askText({ title: 'Trabajar en línea', msg: 'Confirme su contraseña de administrador. Con ella también entrará desde el celular.', label: 'Contraseña', type: 'password' });
    if (!p) return;
    var u = (S.users || []).find(function (x) { return x.user === currentUser.user; });
    if (!u || await _hashPass(p, u.salt) !== u.hash) return fail('Contraseña incorrecta');
    toast('Conectando con la base de datos…');
    var a;
    try { a = await D.nubeActivar(); } catch (e) { a = { error: e.message }; }
    if (!a || a.error) return fail(a && a.error ? a.error : 'No se pudo activar este computador');
    borrarSes();
    try { await token(true); } catch (e) { return fail('No se pudo entrar: ' + e.message); }
    store(LS.info, Object.assign({}, a.empresa, { usuario: u.user }));
    DEVICE.terminal = terminalDe(huella()); saveDevice();
    await setCloudMode({ url: CFG.url, key: CFG.key, warehouse: String((D.plan && D.plan.bodega) || 1) });
    if (DEVICE.dataMode !== 'cloud') return;
    var u2 = (S.users || []).find(function (x) { return x.user === currentUser.user; }) || u;
    if (p.length >= 6) {
      try { await funcion('usuarios', { accion: 'guardar', usuario: u2.user, nombre: u2.name || u2.user, rol: 'admin', clave: p }); }
      catch (e) { aviso('No se pudo crear su acceso al celular: ' + e.message); }
    } else aviso('Su contraseña tiene menos de 6 caracteres: cámbiela en «Mi cuenta» para poder entrar desde el celular.');
    var bx = sheet('nubeListoModal', { title: 'UBIKA en línea', icon: 'check', cls: 'narrow' });
    bx.innerHTML = '<p class="askmsg">Esta bodega quedó conectada. Para entrar desde el celular se usa este código de empresa:</p><p class="nb-cod" style="text-align:center;margin:12px 0">' + esc(a.empresa.codigo) + '</p>' +
      '<p class="hint">Los demás usuarios entran al celular cuando les asigne una contraseña en Usuarios (botón «Clave»).</p><div class="row end" style="margin-top:18px"><button class="btn big primary" type="button" id="nbListo">Entendido</button></div>';
    bx.querySelector('#nbListo').onclick = function () { closeModal('nubeListoModal'); };
    openModal('nubeListoModal');
  }
  if (MODO === 'pc') {
    window.UBIKA_NUBE.conectar = conectar;
    if (D && D.onNube) D.onNube(function (acc) { if (acc === 'conectar') conectar(); else panel(); });
    return;
  }

  /* ======================= celular ======================= */
  var LOGIN_CSS = '#nbLogin{position:fixed;inset:0;z-index:90;display:grid;place-items:center;padding:24px;background:var(--bg,#fff);overflow:auto}' +
    '#nbLogin .nbl{width:100%;max-width:380px}#nbLogin h1{font-size:28px;letter-spacing:-.03em;margin:18px 0 4px}#nbLogin p{color:var(--muted);margin:0 0 22px}' +
    '#nbLogin .field{margin-top:16px}#nbLogin .field input,#nbLogin .field select{font-size:17px}' +
    '#nbLogin #nbCod{text-transform:uppercase;letter-spacing:.08em;font-family:ui-monospace,Menlo,monospace}#nbLogin .btn{width:100%;height:52px;margin-top:24px;justify-content:center}' +
    '#nbLogin .nberr{color:#c0392b;font-weight:600;min-height:22px;margin-top:12px}#nbLogin .nblogo{width:44px;height:44px}';
  var st3 = document.createElement('style'); st3.textContent = LOGIN_CSS; document.head.appendChild(st3);

  function mostrarLogin(msg) {
    var ls = document.getElementById('loginScreen'); if (ls) ls.classList.add('hide');
    var shell = document.getElementById('appShell'); if (shell) shell.classList.add('hide');
    var el = document.getElementById('nbLogin');
    if (!el) { el = document.createElement('div'); el.id = 'nbLogin'; document.body.appendChild(el); }
    var info = load(LS.info, null) || {};
    el.innerHTML = '<form class="nbl" autocomplete="on"><img class="nblogo" alt="" src="icono-192.png"><h1>Entrar a UBIKA</h1><p>Use el código de su empresa y su usuario.</p>' +
      '<div class="field"><label for="nbCod">Código de empresa</label><input id="nbCod" autocapitalize="characters" autocomplete="organization" maxlength="12" required value="' + esc(info.codigo || '') + '"></div>' +
      '<div class="field"><label for="nbUsr">Usuario</label><input id="nbUsr" autocapitalize="none" autocorrect="off" autocomplete="username" required value="' + esc(info.usuario || '') + '"></div>' +
      '<div class="field"><label for="nbPwd">Contraseña</label><input id="nbPwd" type="password" autocomplete="current-password" required></div>' +
      '<div id="nbBod"></div><button class="btn primary big" type="submit" id="nbGo">Entrar</button><div class="nberr" role="alert">' + esc(msg || '') + '</div></form>';
    el.classList.remove('hide');
    var f = el.querySelector('form');
    setTimeout(function () { (info.codigo ? (info.usuario ? f.querySelector('#nbPwd') : f.querySelector('#nbUsr')) : f.querySelector('#nbCod')).focus(); }, 50);
    f.onsubmit = async function (ev) {
      ev.preventDefault();
      var err = f.querySelector('.nberr'), go = f.querySelector('#nbGo');
      var cod = f.querySelector('#nbCod').value.trim().toUpperCase(), usr = f.querySelector('#nbUsr').value.trim().toLowerCase(), pwd = f.querySelector('#nbPwd').value;
      err.textContent = ''; go.disabled = true; go.textContent = 'Entrando…';
      try {
        borrarSes();
        try { guardarSes(await auth('password', { email: usr + '@' + cod.toLowerCase() + '.usuarios.ubika.app', password: pwd })); }
        catch (e) { if (e.http) throw new Error(/banned/i.test(e.message) ? 'Este usuario está desactivado' : 'Código de empresa, usuario o contraseña incorrectos'); throw new Error('Sin conexión a internet'); }
        var yo = (await (await rest('miembros?select=usuario,nombre,rol&usuario=eq.' + encodeURIComponent(usr))).json())[0];
        var emp = (await (await rest('empresas?select=codigo,nombre,plan,max_bodegas')).json())[0];
        if (!yo || !emp) throw new Error('Este usuario no tiene acceso a la empresa');
        var b = 1, sel = f.querySelector('#nbBodSel');
        if (emp.max_bodegas > 1) {
          if (!sel) { f.querySelector('#nbBod').innerHTML = '<div class="field"><label for="nbBodSel">Bodega</label><select id="nbBodSel">' + Array.from({ length: emp.max_bodegas }, function (_, i) { return '<option value="' + (i + 1) + '">Bodega ' + (i + 1) + '</option>'; }).join('') + '</select></div>'; go.disabled = false; go.textContent = 'Entrar'; return; }
          b = +sel.value || 1;
        }
        var anterior = load(LS.info, null);
        store(LS.info, { codigo: emp.codigo, nombre: emp.nombre, plan: emp.plan, bodegas: emp.max_bodegas, bodega: b, usuario: yo.usuario, nombreUsuario: yo.nombre, rol: yo.rol });
        if (anterior && (anterior.codigo !== emp.codigo || (anterior.bodega || 1) !== b)) reiniciarDatos();
        await entrar();
      } catch (e2) { err.textContent = e2.message; go.disabled = false; go.textContent = 'Entrar'; }
    };
  }
  function reiniciarDatos() {
    store(K.cloudBase, undefined); store(K.cloudSeq, '0'); store(K.cloudQueue, []);
    if (DEVICE.dataMode === 'cloud') { Cloud.base = initialState(); Cloud.seq = 0; Cloud.queue = []; Cloud.rebuild(); Cloud.persist(); }
  }
  async function entrar() {
    var info = load(LS.info, null);
    if (!info) return mostrarLogin();
    try { await rpc('registrar_equipo', { p_tipo: 'celular', p_huella: huella(), p_nombre: nombreEquipo() }); }
    catch (e) {
      if (e.http === 401) { borrarSes(); return mostrarLogin('La sesión terminó: vuelva a entrar'); }
      if (e.http) { borrarSes(); return mostrarLogin(e.message); }       // sin cupo de celulares u otro rechazo
      /* sin internet: se entra con los datos guardados; se sincroniza al volver la señal */
    }
    if ((load(LS.plan, null) || '') !== info.plan) { store(LS.plan, info.plan); location.reload(); return; }
    DEVICE.cloud = { url: CFG.url, key: CFG.key, warehouse: String(info.bodega || 1) };
    DEVICE.terminal = terminalDe(huella());
    if (DEVICE.dataMode !== 'cloud') { DEVICE.dataMode = 'cloud'; saveDevice(); Cloud.init(); } else saveDevice();
    await Cloud.sync(true);
    var el = document.getElementById('nbLogin'); if (el) el.classList.add('hide');
    var u = (S.users || []).find(function (x) { return x.user === info.usuario; });
    if (u) return loginAs(u.user);
    currentUser = { user: info.usuario, name: info.nombreUsuario || info.usuario, role: info.rol === 'admin' || info.rol === 'supervisor' ? info.rol : 'operario' };
    store(K.session, info.usuario);
    document.getElementById('appShell').classList.remove('hide');
    document.getElementById('avatarBtn').textContent = currentUser.name.split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase();
    buildNav(); renderChrome(); goto(defaultView());
  }
  function nombreEquipo() {
    var ua = navigator.userAgent || '';
    var m = /Android[^;)]*;\s*([^;)]+)\)/.exec(ua);
    return 'Celular' + (m ? ' ' + m[1].trim() : /iPhone/.test(ua) ? ' iPhone' : /iPad/.test(ua) ? ' iPad' : '');
  }
  logout = function () {
    currentUser = null; store(K.session, undefined);
    try { closeBoard && closeBoard(); } catch (e) {}
    borrarSes();
    var info = load(LS.info, null); if (info) store(LS.info, { codigo: info.codigo, usuario: info.usuario, bodega: info.bodega, plan: info.plan });
    mostrarLogin();
  };
  window.UBIKA_CELULAR_ARRANCAR = function () {
    var ls = document.getElementById('loginScreen'); if (ls) ls.classList.add('hide');
    var info = load(LS.info, null);
    if (ses && info && info.rol) entrar(); else mostrarLogin();
  };
})();
