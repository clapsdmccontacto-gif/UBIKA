/* UBIKA escritorio: límites del plan y copia de todo lo registrado en las carpetas de Documentos.
   Se carga después de la app; no cambia cómo se usa UBIKA. */
(function () {
  'use strict';
  var D = window.ubikaDesk;
  if (!D) return;
  var P = D.plan || {};

  /* ---------- límites del plan ---------- */
  var BLOCK = new Set(P.block || []);
  function addCSS(css) { var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st); }
  if (BLOCK.size) {
    var _can = can;
    can = function (p) { return BLOCK.has(p) ? false : _can(p); };
    var _goto = goto;
    goto = function (id, opts) {
      var v = VIEWS[id];
      if (v && BLOCK.has(v.perm || id)) { fail(v.label + ' no está incluido en ' + P.product + '. Está desde el plan ' + (P.upgrade || 'superior') + '.'); return; }
      return _goto(id, opts);
    };
  }
  if (P.noVendedor) {
    try { delete ROLES.vendedor; } catch (e) {}
    try { if (ROLE_PERMS.supervisor) ROLE_PERMS.supervisor = ROLE_PERMS.supervisor.filter(function (x) { return x !== 'ventas'; }); } catch (e) {}
  }
  if (P.hideHeat) addCSS('[data-lyc="calor"]{display:none!important}');
  /* sin ventas: no se muestran facturas ni boletas en Documentos */
  if (BLOCK.has('ventas')) addCSS('#view-guias [data-gkind="factura"],#view-guias [data-gkind="boleta"]{display:none!important}');
  /* las áreas sin módulos del plan no se muestran en la barra */
  try {
    for (var gi = NAV_GROUPS.length - 1; gi >= 0; gi--) {
      var gr = NAV_GROUPS[gi];
      gr.views = gr.views.filter(function (v) { var w = VIEWS[v]; return !(w && BLOCK.has(w.perm || v)); });
      if (!gr.views.length) NAV_GROUPS.splice(gi, 1);
    }
    if (typeof buildNav === 'function' && document.getElementById('nav') && currentUser) buildNav();
  } catch (e) {}
  if (BLOCK.has('ventas')) new MutationObserver(function () {
    var vg = document.getElementById('view-guias'); if (!vg) return;
    Array.prototype.forEach.call(vg.querySelectorAll('.psub, p'), function (el) {
      if (/facturas y boletas, cada uno/.test(el.innerHTML)) el.innerHTML = 'Guías de despacho (GI) y guías de entrada (GE), cada una con su propio correlativo.<br class="dsp-br"> Búsquelas y reimprímalas cuando lo necesite.';
    });
  }).observe(document.body, { childList: true, subtree: true });

  /* ---------- pedidos sin ventas: nuevo pedido a mano o importado desde planilla ---------- */
  function nextOrderId() {
    var n = 1000; Object.keys(S.orders || {}).forEach(function (k) { var v = parseInt(String(k).replace(/\D/g, ''), 10); if (/^\d+$/.test(String(k)) && v > n) n = v; });
    return String(n + 1);
  }
  function pedidoNuevo() {
    var body = sheet('ubkOrderModal', { title: 'Nuevo pedido', icon: 'plus', wide: true });
    var opts = Object.values(S.products || {}).map(function (p) { return '<option value="' + esc(p.code) + '">' + esc(p.desc || '') + '</option>'; }).join('');
    body.innerHTML = '<datalist id="ubkProds">' + opts + '</datalist>' +
      '<div class="grid2" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px">' +
      '<label class="fld"><span>Cliente o destinatario</span><input id="ubkCli" class="input" placeholder="Ej.: Constructora Los Andes"></label>' +
      '<label class="fld"><span>Destino o dirección</span><input id="ubkDest" class="input" placeholder="Ej.: Av. Alemania 1234, Temuco"></label>' +
      '<label class="fld"><span>Camión o patente (opcional)</span><input id="ubkTruck" class="input" placeholder="Ej.: HJKL-23"></label></div>' +
      '<p class="hint" style="margin:16px 0 8px">Productos del pedido: escriba el código o elíjalo de la lista.</p>' +
      '<div id="ubkLines"></div><button class="btn" type="button" id="ubkAdd" style="margin-top:8px">' + ic('plus') + 'Agregar producto</button>' +
      '<div class="row" style="margin-top:18px;justify-content:flex-end;gap:8px;display:flex"><button class="btn" type="button" id="ubkCancel">Cancelar</button><button class="btn primary big" type="button" id="ubkSave">' + ic('check') + 'Crear pedido</button></div>';
    var lines = body.querySelector('#ubkLines');
    function addLine() {
      var r = document.createElement('div'); r.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) 120px 44px;gap:8px;margin-top:6px';
      r.innerHTML = '<input class="input" list="ubkProds" placeholder="Código del producto"><input class="input" type="number" min="0" step="any" placeholder="Cantidad"><button class="btn" type="button" aria-label="Quitar">' + ic('x') + '</button>';
      r.lastChild.onclick = function () { r.remove(); }; lines.appendChild(r); r.firstChild.focus();
    }
    addLine();
    body.querySelector('#ubkAdd').onclick = addLine;
    body.querySelector('#ubkCancel').onclick = function () { closeModal('ubkOrderModal'); };
    body.querySelector('#ubkSave').onclick = function () {
      var cli = body.querySelector('#ubkCli').value.trim(), out = [], bad = '';
      Array.prototype.forEach.call(lines.children, function (r) {
        var code = norm(r.children[0].value).trim(), qty = +String(r.children[1].value).replace(',', '.');
        if (!code && !qty) return;
        if (!S.products[code]) { bad = bad || 'El producto ' + (code || '(vacío)') + ' no existe'; return; }
        if (!(qty > 0)) { bad = bad || 'Ingrese la cantidad de ' + code; return; }
        out.push({ code: code, desc: (S.products[code] || {}).desc || '', qty: round3(qty) });
      });
      if (!cli) return fail('Ingrese el cliente o destinatario');
      if (bad) return fail(bad);
      if (!out.length) return fail('Agregue al menos un producto');
      var id = nextOrderId();
      commit(['ORDER_IMPORT', { orders: [{ id: id, type: 'Pedido', date: new Date().toISOString(), client: cli, dest: body.querySelector('#ubkDest').value.trim(), truck: body.querySelector('#ubkTruck').value.trim(), lines: out }] }]);
      closeModal('ubkOrderModal'); ok('Pedido ' + id + ' creado');
    };
    openModal('ubkOrderModal');
  }
  if (BLOCK.has('ventas') && !BLOCK.has('pedidos')) {
    new MutationObserver(function () {
      var ref = document.getElementById('openBoardBtn');
      if (ref && !document.getElementById('ubkNewOrder')) {
        ref.insertAdjacentHTML('beforebegin', '<button class="btn primary" type="button" id="ubkNewOrder">' + ic('plus') + 'Nuevo pedido</button><label class="btn" id="importOrdersLabel" title="Planilla CSV con: N° pedido, cliente, destino, código y cantidad">' + ic('upload') + 'Importar pedidos<input type="file" accept=".csv,.txt" hidden id="ubkImpFile"></label>');
        document.getElementById('ubkNewOrder').onclick = pedidoNuevo;
        document.getElementById('ubkImpFile').onchange = function (e) { var f = e.target.files[0]; e.target.value = ''; if (f) importOrdersFile(f); };
      }
      var vp = document.getElementById('view-pedidos');
      if (vp) Array.prototype.forEach.call(vp.querySelectorAll('.psub, p, .empty p, td p'), function (el) {
        if (/^Los pedidos llegan desde/.test(el.textContent)) el.innerHTML = 'Cree un pedido o impórtelo desde una planilla CSV. Genere la lista de picking por recorrido y asígnela a un operario. Estados: Pendiente → En picking → Completo → Cargado → Despachado (o Incompleto, con su motivo).';
        else if (/Cada venta confirmada en/.test(el.textContent)) el.textContent = 'Cree un pedido con «Nuevo pedido» o impórtelos desde una planilla CSV para generar el picking.';
      });
    }).observe(document.body, { childList: true, subtree: true });
  }
  var _commit = commit;
  commit = function () {
    var items = Array.prototype.slice.call(arguments);
    if (P.users) {
      for (var i = 0; i < items.length; i++) {
        var x = items[i], t = Array.isArray(x) ? x[0] : x && x.t, d = Array.isArray(x) ? x[1] : x && x.d;
        if (t === 'USER_UPSERT' && d && d.user && !S.users.some(function (u) { return u.user === d.user.user; }) && S.users.length >= P.users) {
          fail(P.product + ' permite hasta ' + P.users + ' usuarios. Para más usuarios, use el plan ' + (P.upgrade || 'superior') + '.');
          return [];
        }
      }
    }
    return _commit.apply(this, items);
  };

  /* ---------- utilidades ---------- */
  var pad2 = function (n) { return String(n).padStart(2, '0'); };
  function ym(v) { var d = new Date(v || Date.now()); if (isNaN(d)) d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
  function ymd(v) { var d = new Date(v || Date.now()); if (isNaN(d)) d = new Date(); return ym(d) + '-' + pad2(d.getDate()); }
  function fname(s) { return String(s == null ? '' : s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 90) || 'sin-numero'; }
  function hash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + ':' + str.length; }
  function num(n) { return n == null || n === '' ? '' : String(n).replace('.', ','); }
  function cell(v) { v = v == null ? '' : String(v); return /[";\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function row(a) { return a.map(cell).join(';') + '\r\n'; }
  function desc(code) { try { return (S.products[code] || {}).desc || ''; } catch (e) { return ''; } }
  function has(dir) { return (P.folders || []).indexOf(dir) >= 0; }
  var plain = function (o) { return JSON.stringify(o, null, 2); };

  /* ---------- registro de eventos y movimientos ---------- */
  var TX_DIR = { RECEPCION: 'Recepciones', MOVIMIENTO: 'Ubicaciones', PICKING: 'Picking', DESPACHO: 'Despachos', AJUSTE: 'Ajustes de inventario', PALLET: 'Pallets' };
  var TX_HEAD = row(['Fecha', 'Hora', 'Tipo', 'Código', 'Producto', 'Cantidad', 'Desde', 'Hacia', 'LPN', 'Documento', 'Pedido', 'Motivo', 'Usuario']);
  function txRow(t) {
    var d = new Date(t.date || Date.now());
    return row([ymd(d), pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()), t.type, t.code, desc(t.code), num(t.qty), t.from || '', t.to || '', t.lpn || '', t.doc || t.guide || t.gin || '', t.order || '', t.reason || t.note || '', t.by || t.user || '']);
  }
  var cola = Promise.resolve();
  function enCola(fn) { cola = cola.then(fn).catch(function (e) { console.warn('UBIKA escritorio', e); }); return cola; }
  function logEvents(evs) {
    if (!evs || !evs.length) return;
    var ids = new Set(evs.map(function (e) { return e.id; }));
    var lines = evs.map(function (e) {
      var c = JSON.parse(JSON.stringify(e));
      if (c.d && c.d.user && c.d.user.hash) delete c.d.user.hash;
      return JSON.stringify(c) + '\n';
    }).join('');
    var txs = (S.transactions || []).filter(function (t) { var id = String(t.id), i = id.indexOf(':'); return i > 0 && ids.has(id.slice(0, i)); }).reverse();
    enCola(function () {
      var jobs = [D.append('Registro de eventos/eventos ' + ym() + '.jsonl', lines)];
      if (txs.length) {
        var all = txs.map(txRow).join('');
        jobs.push(D.append('Movimientos/movimientos ' + ym() + '.csv', all, TX_HEAD));
        var by = {};
        txs.forEach(function (t) { var dir = TX_DIR[t.type]; if (dir && has(dir)) (by[dir] = by[dir] || []).push(t); });
        Object.keys(by).forEach(function (dir) { jobs.push(D.append(dir + '/' + dir.toLowerCase() + ' ' + ym() + '.csv', by[dir].map(txRow).join(''), TX_HEAD)); });
      }
      return Promise.all(jobs);
    });
  }

  /* ---------- documentos ---------- */
  function rendered(fn, x) {
    try {
      var box = document.createElement('div'); box.innerHTML = fn(x);
      try { if (typeof drawBarcodes === 'function') drawBarcodes(box); } catch (e) {}
      return box.innerHTML;
    } catch (e) { return ''; }
  }
  var DOCS = [
    { dir: 'Guías de entrada', list: function () { return S.inGuides || []; }, name: function (g) { return 'GE ' + g.number; }, title: function (g) { return 'Guía de entrada ' + g.number; }, html: function (g) { return rendered(ginDocHTML, g); }, pdf: true },
    { dir: 'Guías de despacho', list: function () { return S.guides || []; }, name: function (g) { return 'GD ' + g.number; }, title: function (g) { return 'Guía de despacho ' + g.number; }, html: function (g) { return rendered(guideHTML, g); }, pdf: true },
    { dir: 'Facturas', list: function () { return (S.docs || []).filter(function (d) { return d.kind === 'factura'; }); }, name: function (d) { return 'Factura ' + d.number; }, title: function (d) { return 'Factura ' + d.number; }, html: function (d) { return rendered(taxDocHTML, d); }, pdf: true },
    { dir: 'Boletas', list: function () { return (S.docs || []).filter(function (d) { return d.kind !== 'factura'; }); }, name: function (d) { return 'Boleta ' + d.number; }, title: function (d) { return 'Boleta ' + d.number; }, html: function (d) { return rendered(taxDocHTML, d); }, pdf: true },
    { dir: 'Notas de venta', list: function () { return S.sales || []; }, name: function (v) { return v.id; }, title: function (v) { return 'Nota de venta ' + v.id; }, html: function (v) { return rendered(saleNoteHTML, v); }, pdf: true },
    { dir: 'Órdenes de compra', list: function () { return S.pos || []; }, name: function (p) { return 'OC ' + p.id; }, title: function (p) { return 'Orden de compra ' + p.id; }, html: function (p) { return rendered(poDocHTML, p); }, pdf: true },
    { dir: 'Pedidos', list: function () { return Object.values(S.orders || {}); }, name: function (o) { return 'Pedido ' + o.id; }, title: function (o) { return 'Pedido ' + o.id + ' · ' + (o.status || ''); }, html: function (o) { return typeof pickSheetHTML === 'function' ? rendered(pickSheetHTML, o) : ''; }, pdf: false },
    { dir: 'Conteos', list: function () { return S.counts || []; }, name: function (c) { return 'Conteo ' + c.id; }, title: function (c) { return 'Conteo ' + c.id; }, html: null, pdf: false }
  ];
  var indice = {}, indiceListo = false, cssListo = false;
  function dateOf(x) { return x.date || x.createdAt || x.at || x.emitted || Date.now(); }
  function snapshots() {
    var out = [];
    var prods = Object.values(S.products || {});
    out.push(['Productos/productos.csv', function () {
      return '﻿' + row(['Código', 'Descripción', 'Familia', 'Unidad', 'Rotación', 'Precio', 'Códigos de barra', 'Stock']) + prods.map(function (p) {
        var st = 0; try { Object.keys(S.locations || {}).forEach(function (loc) { st += +qtyAt(S, loc, p.code) || 0; }); } catch (e) {}
        return row([p.code, p.desc, p.family, p.unit, p.rotation, p.price || '', (p.barcodes || []).join(' '), num(st)]);
      }).join('');
    }, prods]);
    if (has('Clientes')) { var cs = Object.values(S.customers || {}); out.push(['Clientes/clientes.csv', function () { return '﻿' + row(['RUT', 'Nombre', 'Giro', 'Dirección', 'Comuna', 'Teléfono', 'Correo', 'Última venta']) + cs.map(function (c) { return row([c.rut, c.name, c.giro, c.address, c.comuna, c.phone, c.email, c.lastSale]); }).join(''); }, cs]); }
    var sp = Object.values(S.suppliers || {});
    out.push(['Proveedores/proveedores.csv', function () { return '﻿' + row(['RUT', 'Nombre', 'Contacto', 'Teléfono', 'Correo', 'Dirección']) + sp.map(function (p) { return row([p.rut, p.name, p.contact, p.phone, p.email, p.address]); }).join(''); }, sp]);
    var lp = Object.entries(S.lpns || {});
    out.push(['Etiquetas LPN/lpn.csv', function () {
      return '﻿' + row(['LPN', 'Ubicación', 'Código', 'Producto', 'Cantidad', 'Recibido', 'Proveedor', 'Documento']) + lp.map(function (e) {
        var l = e[1] || {}; var items = l.items || (l.code ? [{ code: l.code, qty: l.qty }] : [{}]);
        return items.map(function (it) { return row([e[0], l.loc || '', it.code || '', desc(it.code), num(it.qty), l.date || l.created || '', l.supplier || '', l.doc || '']); }).join('');
      }).join('');
    }, lp]);
    return out;
  }
  var docsT = null;
  function docsSoon() { clearTimeout(docsT); docsT = setTimeout(syncDocs, 1500); }
  function syncDocs() {
    if (!indiceListo || typeof S === 'undefined' || !S) return;
    enCola(function () {
      var jobs = [];
      if (!cssListo) { cssListo = true; jobs.push(D.css(Array.prototype.map.call(document.querySelectorAll('style'), function (s) { return s.textContent; }).join('\n'))); }
      DOCS.forEach(function (def) {
        if (!has(def.dir)) return;
        var list = []; try { list = def.list() || []; } catch (e) {}
        list.forEach(function (x) {
          if (!x) return;
          var name = fname(def.name(x)), key = def.dir + '|' + name, json = plain(x), h = hash(json);
          if (indice[key] === h) return;
          indice[key] = h;
          var base = def.dir + '/' + ym(dateOf(x)) + '/' + name;
          jobs.push(D.write(base + '.json', json));
          if (def.html) { var html = def.html(x); if (html) jobs.push(D.doc(base, def.title(x), html, def.pdf)); }
          if (def.dir === 'Conteos') jobs.push(D.write(base + '.csv', '﻿' + row(['Ubicación', 'Código', 'Producto', 'Sistema', 'Contado', 'Diferencia']) + Object.entries(x.results || {}).map(function (e) { var r = e[1] || {}; return (r.lines || []).map(function (l) { return row([e[0], l.code || '', desc(l.code), num(l.system), num(l.counted), num((+l.counted || 0) - (+l.system || 0))]); }).join(''); }).join('')));
        });
      });
      snapshots().forEach(function (s) { var h = hash(JSON.stringify(s[2])); if (indice['snap|' + s[0]] === h) return; indice['snap|' + s[0]] = h; jobs.push(D.write(s[0], s[1]())); });
      jobs.push(D.write('_sistema/indice.json', JSON.stringify(indice)));
      return Promise.all(jobs);
    });
  }

  /* ---------- respaldos ---------- */
  var ultimoRespaldo = -1;
  function respaldo(motivo) {
    if (typeof S === 'undefined' || !S) return Promise.resolve();
    var txt = JSON.stringify(S);
    ultimoRespaldo = typeof STATE_VER !== 'undefined' ? STATE_VER : 0;
    var meta = JSON.stringify({ producto: P.product, bodega: P.bodegaNombre, fecha: new Date().toISOString(), motivo: motivo || 'automático', productos: Object.keys(S.products || {}).length, movimientos: (S.transactions || []).length });
    return enCola(function () { return Promise.all([D.write('Respaldos/respaldo ' + ymd() + '.json', txt), D.write('Respaldos/ultimo.json', txt), D.write('Respaldos/ultimo-info.json', meta)]); });
  }
  D.onBackupRequest(function (motivo) { syncDocs(); respaldo(motivo).then(function () { return cola; }).then(function () { D.backupDone(); }, function () { D.backupDone(); }); });
  function restaurarTexto(txt) {
    try {
      var o = JSON.parse(txt); if (o && o.state && o.state.products) o = o.state;
      if (!o || typeof o !== 'object' || !o.products) { fail('El archivo no es un respaldo de UBIKA.'); return; }
      localStorage.setItem(STORE_PREFIX + 'bodega_v1', JSON.stringify(o));
      window.__ubikaRestaurando = true; location.reload();
    } catch (e) { fail('No se pudo leer el respaldo.'); }
  }
  D.onRestore(restaurarTexto);

  /* ---------- enganche con la app ---------- */
  var _arch = archiveAfter;
  archiveAfter = function (evs, s) {
    try { _arch.apply(this, arguments); } catch (e) { console.warn(e); }
    try { logEvents(evs); docsSoon(); } catch (e) { console.warn('UBIKA escritorio', e); }
  };
  var arranque = setInterval(function () {
    if (!window.__ubikaReady || typeof S === 'undefined' || !S) return;
    clearInterval(arranque);
    D.read('_sistema/indice.json').then(function (t) {
      try { indice = t ? JSON.parse(t) || {} : {}; } catch (e) { indice = {}; }
      indiceListo = true; syncDocs();
    });
    var vacio = !Object.keys(S.products || {}).length && !(S.transactions || []).length && !(S.guides || []).length;
    if (vacio) {
      D.read('Respaldos/ultimo.json').then(function (t) {
        if (!t) { respaldo('inicio'); return; }
        var info = {}; try { var o = JSON.parse(t); info = { p: Object.keys(o.products || {}).length, m: (o.transactions || []).length }; } catch (e) { return; }
        if (!info.p && !info.m) return;
        Promise.resolve(ask({ title: 'Respaldo encontrado', msg: 'Esta bodega está vacía, pero en Documentos hay un respaldo con ' + info.p + ' productos y ' + info.m + ' movimientos. ¿Restaurarlo ahora?', okText: 'Restaurar' })).then(function (ok) { if (ok) restaurarTexto(t); });
      });
    } else respaldo('inicio');
    setInterval(function () { if (typeof STATE_VER === 'undefined' || STATE_VER !== ultimoRespaldo) respaldo('automático'); }, 10 * 60 * 1000);
  }, 300);
})();
