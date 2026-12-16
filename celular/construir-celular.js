#!/usr/bin/env node
/* Arma UBIKA para el celular: un sitio web estático (se instala en la pantalla de inicio) conectado a la
   base de datos de cada empresa. Usa la misma app que el programa de Windows, con:
   - entrada propia: código de empresa, usuario y contraseña (ubika-nube.js);
   - límites del plan de la empresa (ubika-desktop.js con un puente sin archivos);
   - sin la cuenta «admin» automática ni la pantalla de entrada local.
   Uso:  UBIKA_NUBE_URL=https://xxxx.supabase.co UBIKA_NUBE_KEY=<anon key> node construir-celular.js <app.html> [salida]  */
'use strict';
const fs = require('fs'), path = require('path');
const HERE = __dirname, ESC = path.join(HERE, '..', 'escritorio');
const APP = process.argv[2] || process.env.UBIKA_APP_HTML;
const OUT = path.resolve(process.argv[3] || path.join(HERE, 'sitio'));
if (!APP || !fs.existsSync(APP)) { console.error('Falta la ruta del HTML de UBIKA'); process.exit(1); }

/* planes: mismos bloqueos que los instaladores (escritorio/construir.js) */
const PLANES = {
  BOD: { id: 'bodega', code: 'BOD', name: 'Bodega', product: 'UBIKA Bodega', users: 3, bodegas: 1, upgrade: 'Operación', block: ['ventas', 'abastecimiento', 'pedidos', 'picking', 'pallets', 'tablero', 'reportes'], hideHeat: true, noVendedor: true, folders: [] },
  OPE: { id: 'operacion', code: 'OPE', name: 'Operación', product: 'UBIKA Operación', users: 10, bodegas: 1, upgrade: 'Empresa', block: ['ventas', 'abastecimiento', 'reportes'], hideHeat: false, noVendedor: true, folders: [] },
  EMP: { id: 'empresa', code: 'EMP', name: 'Empresa', product: 'UBIKA Empresa', users: 0, bodegas: 3, upgrade: 'Empresa', block: ['ventas', 'abastecimiento'], hideHeat: false, noVendedor: true, folders: [] }
};

let s = fs.readFileSync(APP, 'utf8');
function cambiar(a, b) { const n = s.split(a).length - 1; if (n !== 1) throw new Error(`Se esperaba 1 vez y hay ${n}: ${a.slice(0, 60)}`); s = s.replace(a, () => b); }

/* 1. en el celular no se crea la cuenta admin/admin123 ni se usa la entrada local */
cambiar('  await ensureAdmin();\n', '  if (!window.UBIKA_ES_CELULAR) await ensureAdmin();\n');
cambiar("  const saved = load(K.session);\n  if (saved && S.users.some(u => u.user === saved)) loginAs(saved);\n  else { await updateLoginHint(); $('loginUser').focus(); }\n",
  "  if (window.UBIKA_ES_CELULAR) { const go = () => window.UBIKA_CELULAR_ARRANCAR(); if (window.UBIKA_CELULAR_ARRANCAR) go(); else window.addEventListener('DOMContentLoaded', go); }\n" +
  "  else {\n  const saved = load(K.session);\n  if (saved && S.users.some(u => u.user === saved)) loginAs(saved);\n  else { await updateLoginHint(); $('loginUser').focus(); }\n  }\n");

/* 2. configuración y puente antes de la app; scripts de UBIKA después */
const head = `<head>
<script src="config.js"></script>
<script>
window.UBIKA_ES_CELULAR = true;
(function () {
  var P = ${JSON.stringify(PLANES)};
  var raw = localStorage.getItem('ubika_nube_plan') || '', code = raw; try { code = JSON.parse(raw); } catch (e) {}
  if (!P[code]) code = 'BOD';
  var ok = function () { return Promise.resolve(); };
  window.ubikaDesk = { plan: Object.assign({ bodega: 1 }, P[code] || P.BOD), write: ok, append: ok, css: ok, doc: ok, open: ok, activar: ok,
    read: function () { return Promise.resolve(null); }, exists: function () { return Promise.resolve(false); },
    onBackupRequest: function () {}, backupDone: function () {}, onRestore: function () {} };
})();
</script>
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icono-180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="UBIKA">
<meta name="robots" content="noindex">`;
cambiar('<head>', head);
cambiar('</body>', '<script src="ubika-desktop.js"></script>\n<script src="ubika-nube.js"></script>\n</body>');
s = s.replace(/<title>UBIKA · Gestión de bodega<\/title>/, '<title>UBIKA</title>');

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), s);
for (const f of ['ubika-desktop.js', 'ubika-nube.js']) fs.copyFileSync(path.join(ESC, 'app', f), path.join(OUT, f));
for (const n of [180, 192, 512]) fs.copyFileSync(path.join(HERE, 'base', `icono-${n}.png`), path.join(OUT, `icono-${n}.png`));
fs.writeFileSync(path.join(OUT, 'config.js'), `/* Servidor de UBIKA en línea (llave pública anon de Supabase: es segura en el navegador). */\nwindow.UBIKA_NUBE_CFG = ${JSON.stringify({ modo: 'celular', url: process.env.UBIKA_NUBE_URL || '', key: process.env.UBIKA_NUBE_KEY || '' }, null, 2)};\n`);
fs.writeFileSync(path.join(OUT, 'manifest.webmanifest'), JSON.stringify({
  name: 'UBIKA', short_name: 'UBIKA', description: 'Cada producto en su lugar', lang: 'es-CL',
  start_url: './', scope: './', display: 'standalone', orientation: 'portrait', background_color: '#ffffff', theme_color: '#ffffff',
  icons: [{ src: 'icono-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }]
}, null, 2));
/* sin caché del HTML para que cada cambio llegue al abrir (Cloudflare Pages lee _headers) */
fs.writeFileSync(path.join(OUT, '_headers'), '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n/index.html\n  Cache-Control: no-cache\n/config.js\n  Cache-Control: no-cache\n/ubika-*.js\n  Cache-Control: no-cache\n');
console.log('Listo:', OUT, (fs.statSync(path.join(OUT, 'index.html')).size / 1e6).toFixed(2) + ' MB', process.env.UBIKA_NUBE_URL ? '· servidor ' + process.env.UBIKA_NUBE_URL : '· SIN servidor configurado');
