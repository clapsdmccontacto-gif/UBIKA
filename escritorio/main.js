'use strict';
/* UBIKA escritorio: licencia, ventana principal, carpetas de documentos y respaldos. */
const { app, BrowserWindow, ipcMain, Menu, shell, dialog, session, safeStorage, net } = require('electron');
const path = require('path');
const fs = require('fs');
const lic = require('./lic');
const PLAN = require('./plan.json');
const SECRET = require('./secret');

app.setName(PLAN.product);
app.setPath('userData', path.join(app.getPath('appData'), PLAN.product));
if (process.platform === 'win32') app.setAppUserModelId(PLAN.appId);
/* identificación de las conexiones solo con letras simples: el servidor rechaza tildes en las cabeceras */
app.userAgentFallback = app.userAgentFallback.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '');
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

const USER = app.getPath('userData');
const LIC_FILE = path.join(USER, 'licencia.json');
const CFG_FILE = path.join(USER, 'escritorio.json');
/* UBIKA en línea: dirección y llave pública del servidor (nube.json, la pone construir.js) y cuenta de este equipo */
const NUBE = (() => { const n = readJSON(path.join(__dirname, 'nube.json'), null); return n && n.url && n.key ? n : null; })();
const NUBE_CRED = path.join(USER, 'nube-equipo.dat');
const EQUIPO_FILE = path.join(USER, 'equipo.json');
const DOCS = process.env.UBIKA_DOCS_DIR || app.getPath('documents');
const ROOT = path.join(DOCS, PLAN.product);

let win = null, licWin = null, pdfWin = null, quitting = false;
let cfg = readJSON(CFG_FILE, {}) || {};
if (!cfg.bodega || cfg.bodega > PLAN.bodegas) cfg.bodega = 1;
cfg.nombres = cfg.nombres || {};

function readJSON(f, def) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; } }
function writeJSON(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2), 'utf8'); }
function saveCfg() { try { writeJSON(CFG_FILE, cfg); } catch (e) {} }

/* ---------- carpetas ---------- */
function bodegaDir(n = cfg.bodega) { return PLAN.bodegas > 1 ? path.join(ROOT, `Bodega ${n}`) : ROOT; }
function bodegaNombre(n = cfg.bodega) { return cfg.nombres[n] || (PLAN.bodegas > 1 ? `Bodega ${n}` : 'Bodega'); }
function ensureFolders(n = cfg.bodega) {
  const base = bodegaDir(n);
  for (const f of PLAN.folders) fs.mkdirSync(path.join(base, f), { recursive: true });
  fs.mkdirSync(path.join(base, '_sistema'), { recursive: true });
  const leeme = path.join(base, 'LEEME.txt');
  if (!fs.existsSync(leeme)) {
    fs.writeFileSync(leeme, [
      `${PLAN.product} · ${bodegaNombre(n)}`,
      '',
      'Aquí UBIKA guarda una copia de todo lo que se registra, para no perder información:',
      ...PLAN.folders.map(f => `  - ${f}`),
      '',
      'Los documentos se guardan en PDF y en JSON (datos completos). Los movimientos se guardan por mes en planillas CSV que se abren con Excel.',
      'En "Registro de eventos" queda cada acción con fecha, hora y usuario; con ese registro y los respaldos se puede reconstruir la bodega.',
      'No borre esta carpeta. Para cambiar de computador, copie la carpeta completa y restaure el último respaldo.',
      ''
    ].join('\r\n'), 'utf8');
  }
  return base;
}
/* Solo rutas dentro de la carpeta de la bodega activa */
function safePath(rel) {
  const base = bodegaDir();
  const p = path.resolve(base, String(rel || ''));
  if (p !== base && !p.startsWith(base + path.sep)) throw new Error('Ruta fuera de la carpeta de UBIKA');
  return p;
}

/* ---------- licencia ---------- */
function licenciaValida() {
  const l = readJSON(LIC_FILE, null);
  if (!l || !l.key) return null;
  const v = lic.verify(SECRET(), l.key, PLAN.code);
  return v.ok ? Object.assign({}, l, v) : null;
}
function abrirLicencia() {
  licWin = new BrowserWindow({
    width: 560, height: 640, resizable: false, maximizable: false, minimizable: false, title: `${PLAN.product} · Activar licencia`,
    icon: path.join(__dirname, 'icono.png'), backgroundColor: '#ffffff', autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  licWin.setMenu(null);
  licWin.loadFile(path.join(__dirname, 'app', 'licencia.html'));
  licWin.once('ready-to-show', () => licWin.show());
  licWin.on('closed', () => { licWin = null; if (!win) app.quit(); });
}
ipcMain.handle('lic:activar', (e, key) => {
  const v = lic.verify(SECRET(), key, PLAN.code);
  if (!v.ok) {
    const msg = v.why === 'plan' ? `Esta clave es de otro plan (${({ BOD: 'Bodega', OPE: 'Operación', EMP: 'Empresa' })[v.plan] || v.plan}). Use la clave de ${PLAN.product}.`
      : v.why === 'formato' ? 'La clave no tiene el formato UBK-XXX-XXXXX-XXXXX-XXXXX-XXXXX.' : 'La clave no es válida. Revise que esté bien escrita.';
    return { ok: false, msg };
  }
  writeJSON(LIC_FILE, { key: v.key, plan: PLAN.code, activada: new Date().toISOString(), equipo: require('os').hostname() });
  setTimeout(() => { abrirPrincipal(); if (licWin) { const w = licWin; licWin = null; w.close(); } }, 900);
  return { ok: true };
});

/* ---------- UBIKA en línea ---------- */
function huellaEquipo() {
  let e = readJSON(EQUIPO_FILE, null);
  if (!e || !e.huella) { e = { huella: 'pc-' + require('crypto').randomUUID(), creado: new Date().toISOString() }; writeJSON(EQUIPO_FILE, e); }
  return e.huella;
}
function guardarCred(c) {
  const txt = JSON.stringify(c);
  const data = safeStorage.isEncryptionAvailable() ? Buffer.concat([Buffer.from('ENC1'), safeStorage.encryptString(txt)]) : Buffer.from('TXT1' + txt);
  fs.mkdirSync(USER, { recursive: true }); fs.writeFileSync(NUBE_CRED, data);
}
function leerCred() {
  try {
    const b = fs.readFileSync(NUBE_CRED), tag = b.slice(0, 4).toString();
    return JSON.parse(tag === 'ENC1' ? safeStorage.decryptString(b.slice(4)) : b.slice(4).toString('utf8'));
  } catch (e) { return null; }
}
ipcMain.handle('nube:activar', async () => {
  if (!NUBE) return { error: 'Esta versión no tiene servidor configurado' };
  const l = licenciaValida(); if (!l) return { error: 'Licencia no válida' };
  try {
    /* net.fetch usa la red de Chromium: respeta el proxy configurado en Windows */
    const r = await net.fetch(NUBE.url.replace(/\/+$/, '') + '/functions/v1/activar', {
      method: 'POST', headers: { apikey: NUBE.key, Authorization: 'Bearer ' + NUBE.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ clave: l.key, huella: huellaEquipo(), nombre: require('os').hostname() })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { error: j.error || ('Error ' + r.status) };
    guardarCred({ correo: j.correo, clave: j.clave, empresa: j.empresa });
    return { ok: true, empresa: j.empresa };
  } catch (e) { return { error: 'Sin conexión con el servidor de UBIKA' }; }
});
ipcMain.handle('nube:credenciales', () => { const c = leerCred(); return c ? { correo: c.correo, clave: c.clave } : null; });
function avisarNube(acc) { if (win && !win.isDestroyed()) win.webContents.send('nube:abrir', acc); }

/* ---------- ventana principal ---------- */
function tituloVentana() { return PLAN.bodegas > 1 ? `${PLAN.product} · ${bodegaNombre()}` : PLAN.product; }
function abrirPrincipal() {
  ensureFolders();
  const part = `persist:ubika-b${cfg.bodega}`;
  const ses = session.fromPartition(part);
  ses.setPermissionRequestHandler((wc, perm, cb) => cb(['media', 'clipboard-sanitized-write', 'fullscreen'].includes(perm)));
  ses.on('will-download', (e, item) => {
    const dir = path.join(bodegaDir(), 'Exportaciones'); fs.mkdirSync(dir, { recursive: true });
    item.setSaveDialogOptions({ defaultPath: path.join(dir, item.getFilename()) });
  });
  const prev = win;
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 380, minHeight: 600, title: tituloVentana(), show: false, backgroundColor: '#f4f4f4',
    icon: path.join(__dirname, 'icono.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, partition: part, spellcheck: false }
  });
  if (cfg.maximizada !== false) win.maximize();
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('page-title-updated', e => { e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: path.join(__dirname, 'icono.png') } };
  });
  win.webContents.on('will-navigate', (e, url) => { if (/^https?:/i.test(url)) { e.preventDefault(); shell.openExternal(url); } });
  const w = win;
  w.on('close', async e => {
    if (quitting || w._listo) return;
    e.preventDefault();
    cfg.maximizada = w.isMaximized(); saveCfg();
    try { await pedirRespaldo(w, 'cierre'); } catch (err) {}
    w._listo = true; w.close();
  });
  win.on('closed', () => {
    const vivas = BrowserWindow.getAllWindows().filter(w => w !== pdfWin && !w.isDestroyed());
    if (!vivas.length) { if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy(); app.quit(); }
  });
  if (prev && !prev.isDestroyed()) { prev._listo = true; prev.close(); }
  armarMenu();
}
function pedirRespaldo(w, motivo) {
  return new Promise(res => {
    if (!w || w.isDestroyed()) return res();
    const t = setTimeout(res, 2500);
    ipcMain.once('respaldo:hecho', () => { clearTimeout(t); res(); });
    w.webContents.send('respaldo:pedir', motivo);
  });
}

/* ---------- escritura de archivos desde la app ---------- */
ipcMain.on('ubika:plan', e => { e.returnValue = Object.assign({}, PLAN, { bodega: cfg.bodega, bodegaNombre: bodegaNombre(), carpeta: bodegaDir(), licencia: (licenciaValida() || {}).key || '', nube: NUBE ? { modo: 'pc', url: NUBE.url, key: NUBE.key, huella: huellaEquipo() } : null }); });
ipcMain.handle('fs:write', (e, rel, data) => { const p = safePath(rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data, 'utf8'); return true; });
ipcMain.handle('fs:append', (e, rel, data, header) => {
  const p = safePath(rel); fs.mkdirSync(path.dirname(p), { recursive: true });
  if (header && !fs.existsSync(p)) fs.writeFileSync(p, '﻿' + header, 'utf8');
  fs.appendFileSync(p, data, 'utf8'); return true;
});
ipcMain.handle('fs:read', (e, rel) => { try { return fs.readFileSync(safePath(rel), 'utf8'); } catch (err) { return null; } });
ipcMain.handle('fs:exists', (e, rel) => { try { return fs.existsSync(safePath(rel)); } catch (err) { return false; } });
ipcMain.handle('fs:open', (e, rel) => shell.openPath(safePath(rel || '.')));

/* Documento: HTML legible + PDF, con la hoja de estilos de la app guardada una sola vez */
let pdfCola = Promise.resolve();
ipcMain.handle('doc:css', (e, css) => { const p = safePath('_sistema/ubika-documentos.css'); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, css, 'utf8'); return true; });
ipcMain.handle('doc:save', (e, rel, title, html, pdf) => {
  const htmlPath = safePath(rel + '.html');
  const depth = path.relative(bodegaDir(), path.dirname(htmlPath)).split(path.sep).filter(Boolean).length;
  const css = '../'.repeat(depth) + '_sistema/ubika-documentos.css';
  const doc = `<!DOCTYPE html><html lang="es-CL"><head><meta charset="utf-8"><title>${String(title).replace(/[<&]/g, '')}</title><link rel="stylesheet" href="${css}"><style>body{background:#fff;margin:24px}#printRoot{display:block!important}@page{size:A4;margin:12mm}</style></head><body><div id="printRoot">${html}</div></body></html>`;
  fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
  fs.writeFileSync(htmlPath, doc, 'utf8');
  if (!pdf) return true;
  pdfCola = pdfCola.then(() => hacerPDF(htmlPath, safePath(rel + '.pdf'))).catch(() => {});
  return pdfCola.then(() => true);
});
async function hacerPDF(htmlPath, pdfPath) {
  if (!pdfWin || pdfWin.isDestroyed()) pdfWin = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { sandbox: true, javascript: false } });
  await pdfWin.loadFile(htmlPath);
  const buf = await pdfWin.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'custom', top: .45, bottom: .45, left: .45, right: .45 } });
  fs.writeFileSync(pdfPath, buf);
}

/* ---------- menú ---------- */
function armarMenu() {
  const bodegas = [];
  if (PLAN.bodegas > 1) {
    for (let n = 1; n <= PLAN.bodegas; n++) bodegas.push({ label: bodegaNombre(n), type: 'radio', checked: cfg.bodega === n, click: () => cambiarBodega(n) });
    bodegas.push({ type: 'separator' }, { label: 'Cambiar nombre de esta bodega…', click: renombrarBodega });
  }
  const tpl = [
    { label: 'Archivo', submenu: [
      { label: 'Abrir carpeta de documentos', accelerator: 'CmdOrCtrl+Shift+D', click: () => shell.openPath(ensureFolders()) },
      { label: 'Guardar respaldo ahora', accelerator: 'CmdOrCtrl+Shift+S', click: async () => { await pedirRespaldo(win, 'manual'); dialog.showMessageBox(win, { type: 'info', title: 'Respaldo', message: 'Respaldo guardado', detail: path.join(bodegaDir(), 'Respaldos') }); } },
      { label: 'Restaurar un respaldo…', click: restaurar },
      { type: 'separator' },
      { label: 'Imprimir', accelerator: 'CmdOrCtrl+P', click: () => win && win.webContents.print() },
      { type: 'separator' },
      { role: 'quit', label: 'Salir' }
    ] },
    ...(bodegas.length ? [{ label: 'Bodegas', submenu: bodegas }] : []),
    ...(NUBE ? [{ label: 'En línea', submenu: [
      { label: 'Conectar esta bodega en línea…', click: () => avisarNube('conectar') },
      { label: 'Estado, código de empresa y equipos', click: () => avisarNube('panel') }
    ] }] : []),
    { label: 'Editar', submenu: [{ role: 'undo', label: 'Deshacer' }, { role: 'redo', label: 'Rehacer' }, { type: 'separator' }, { role: 'cut', label: 'Cortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Pegar' }, { role: 'selectAll', label: 'Seleccionar todo' }] },
    { label: 'Ver', submenu: [{ role: 'reload', label: 'Recargar' }, { role: 'togglefullscreen', label: 'Pantalla completa' }, { type: 'separator' }, { role: 'zoomIn', label: 'Acercar' }, { role: 'zoomOut', label: 'Alejar' }, { role: 'resetZoom', label: 'Tamaño normal' }, { type: 'separator' }, { role: 'toggleDevTools', label: 'Herramientas de desarrollo', visible: false }] },
    { label: 'Ayuda', submenu: [
      { label: 'Licencia', click: () => { const l = licenciaValida() || {}; dialog.showMessageBox(win, { type: 'info', title: 'Licencia', message: `${PLAN.product}`, detail: `Clave: ${l.key || '—'}\nActivada: ${l.activada ? new Date(l.activada).toLocaleString('es-CL') : '—'}\nUsuarios: ${PLAN.users ? 'hasta ' + PLAN.users : 'sin límite'} · Computadores: ${PLAN.pcs} · Celulares: ${PLAN.phones || 'sin límite'} · Bodegas: ${PLAN.bodegas}\nDocumentos: ${ROOT}` }); } },
      { label: `Acerca de ${PLAN.product}`, click: () => dialog.showMessageBox(win, { type: 'info', title: PLAN.product, message: `${PLAN.product} ${app.getVersion()}`, detail: 'UBIKA · Cada producto en su lugar.' }) }
    ] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}
async function cambiarBodega(n) {
  if (n === cfg.bodega) return;
  await pedirRespaldo(win, 'cambio de bodega');
  cfg.bodega = n; saveCfg(); abrirPrincipal();
}
async function renombrarBodega() {
  const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Cancelar', 'Usar el nombre de la app'], defaultId: 1, title: 'Nombre de la bodega', message: '¿Usar el nombre configurado en Ajustes de UBIKA para esta bodega en el menú?' });
  if (r.response !== 1) return;
  const nombre = await win.webContents.executeJavaScript('(window.S && S.config && S.config.warehouse) || ""');
  if (nombre) { cfg.nombres[cfg.bodega] = String(nombre).slice(0, 40); saveCfg(); armarMenu(); win.setTitle(tituloVentana()); }
}
async function restaurar() {
  const r = await dialog.showOpenDialog(win, { title: 'Restaurar respaldo', defaultPath: path.join(bodegaDir(), 'Respaldos'), filters: [{ name: 'Respaldo de UBIKA', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return;
  const ok = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancelar', 'Restaurar'], defaultId: 0, cancelId: 0, title: 'Restaurar respaldo', message: 'Se reemplazarán los datos actuales de esta bodega por los del respaldo.', detail: 'Antes se guarda un respaldo de lo que hay ahora.' });
  if (ok.response !== 1) return;
  await pedirRespaldo(win, 'antes de restaurar');
  const txt = fs.readFileSync(r.filePaths[0], 'utf8');
  try { JSON.parse(txt); } catch (e) { dialog.showErrorBox('Respaldo', 'El archivo no es un respaldo válido.'); return; }
  win.webContents.send('respaldo:restaurar', txt);
}

app.on('second-instance', () => { const w = win || licWin; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
app.on('window-all-closed', () => app.quit());
app.whenReady().then(() => {
  try { fs.mkdirSync(ROOT, { recursive: true }); } catch (e) {}
  if (licenciaValida()) abrirPrincipal(); else abrirLicencia();
});
