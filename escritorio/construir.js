'use strict';
/* Construye los 3 instaladores de UBIKA (Bodega, Operación, Empresa).
   Uso: node construir.js [bodega|operacion|empresa ...] */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const ResEdit = require('resedit');

const VERSION = '1.0.0';
const HERE = __dirname;
const SRC_APP = process.env.UBIKA_APP_HTML || path.join(HERE, '..', 'app.html');
const SECRET_FILE = process.env.UBIKA_SECRET_FILE || path.join(HERE, '..', 'priv', 'secret.txt');
if (!fs.existsSync(SECRET_FILE)) { console.error('Falta la clave maestra de licencias (UBIKA_SECRET_FILE). Está en el paquete privado, no en el repositorio.'); process.exit(1); }
const SECRET_HEX = fs.readFileSync(SECRET_FILE, 'utf8').trim();
const OUT = path.join(HERE, 'salida');

const BASE_FOLDERS = ['Guías de entrada', 'Guías de despacho', 'Órdenes de compra', 'Conteos', 'Movimientos', 'Recepciones', 'Ubicaciones', 'Despachos', 'Ajustes de inventario', 'Etiquetas LPN', 'Productos', 'Proveedores', 'Respaldos', 'Exportaciones', 'Registro de eventos'];
const PEDIDOS_FOLDERS = ['Pedidos', 'Picking', 'Pallets'];
/* Ventas y abastecimiento quedan fuera en todos los planes */
const PLANS = {
  bodega: { id: 'bodega', code: 'BOD', name: 'Bodega', product: 'UBIKA Bodega', file: 'UBIKA-Bodega', regkey: 'UBIKA-Bodega', appId: 'cl.ubika.bodega', users: 3, pcs: 1, phones: 2, bodegas: 1, upgrade: 'Operación',
    block: ['ventas', 'abastecimiento', 'pedidos', 'picking', 'pallets', 'tablero', 'reportes'], hideHeat: true, noVendedor: true, folders: BASE_FOLDERS,
    texto: 'Plan Bodega: 1 bodega, hasta 3 usuarios, 1 computador y 2 celulares. Recepción con etiquetas LPN, ubicación, búsqueda de stock, diseño 3D, despacho con guía y conteo cíclico.' },
  operacion: { id: 'operacion', code: 'OPE', name: 'Operación', product: 'UBIKA Operación', file: 'UBIKA-Operacion', regkey: 'UBIKA-Operacion', appId: 'cl.ubika.operacion', users: 10, pcs: 3, phones: 10, bodegas: 1, upgrade: 'Empresa',
    block: ['ventas', 'abastecimiento', 'reportes'], hideHeat: false, noVendedor: true, folders: BASE_FOLDERS.concat(PEDIDOS_FOLDERS),
    texto: 'Plan Operación: 1 bodega, hasta 10 usuarios, 3 computadores y 10 celulares. Todo lo de Bodega más pedidos, picking guiado, pallets, mapa de calor y tablero para TV.' },
  empresa: { id: 'empresa', code: 'EMP', name: 'Empresa', product: 'UBIKA Empresa', file: 'UBIKA-Empresa', regkey: 'UBIKA-Empresa', appId: 'cl.ubika.empresa', users: 0, pcs: 10, phones: 0, bodegas: 3, upgrade: '',
    block: ['ventas', 'abastecimiento'], hideHeat: false, noVendedor: true, folders: BASE_FOLDERS.concat(PEDIDOS_FOLDERS),
    texto: 'Plan Empresa: hasta 3 bodegas, usuarios sin límite, 10 computadores y celulares sin límite. Todo lo de Operación más exportación a Excel, respaldos JSON e importación de productos y ubicaciones.' }
};

function sh(cmd, args, opts = {}) { return execFileSync(cmd, args, Object.assign({ stdio: 'inherit', cwd: HERE }, opts)); }
function secretJs() {
  const pad = crypto.randomBytes(32), sec = Buffer.from(SECRET_HEX, 'hex'), x = Buffer.alloc(32);
  for (let i = 0; i < 32; i++) x[i] = sec[i] ^ pad[i];
  return `'use strict';\nconst a = '${pad.toString('base64')}', b = '${x.toString('base64')}';\nmodule.exports = () => { const p = Buffer.from(a, 'base64'), q = Buffer.from(b, 'base64'); return Buffer.from(q.map((v, i) => v ^ p[i])).toString('hex'); };\n`;
}
function appHtml() {
  let s = fs.readFileSync(SRC_APP, 'utf8');
  const i = s.indexOf('<!DOCTYPE html>'); if (i > 0) s = s.slice(i);
  const tail = s.lastIndexOf('</body>');
  return s.slice(0, tail) + '<script src="ubika-desktop.js"></script>\n<script src="ubika-nube.js"></script>\n' + s.slice(tail);
}
function patchExe(exe, plan) {
  const data = fs.readFileSync(exe);
  const ex = ResEdit.NtExecutable.from(data, { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(ex);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(HERE, 'build', 'ubika.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const g = groups[0];
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g ? g.id : 1, g ? g.lang : 1033, ico.icons.map(x => x.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty();
  const langs = vi.getAllLanguagesForStringValues();
  const lang = langs[0] || { lang: 1033, codepage: 1200 };
  vi.setStringValues(lang, { ProductName: plan.product, FileDescription: plan.product, CompanyName: 'UBIKA', LegalCopyright: '© 2026 UBIKA', OriginalFilename: 'UBIKA.exe', InternalName: 'UBIKA', FileVersion: VERSION, ProductVersion: VERSION });
  const [a, b, c] = VERSION.split('.').map(Number);
  vi.setFileVersion(a, b, c, 0, lang.lang); vi.setProductVersion(a, b, c, 0, lang.lang);
  vi.outputToResourceEntries(res.entries);
  res.outputResource(ex);
  fs.writeFileSync(exe, Buffer.from(ex.generate()));
}
function nsisFolders(plan) {
  const sub = plan.bodegas > 1 ? '\\Bodega 1' : '';
  return plan.folders.map(f => `  CreateDirectory "$DOCUMENTS\\${plan.product}${sub}\\${f}"`).join('\n');
}

function construir(id) {
  const plan = PLANS[id];
  console.log(`\n=== ${plan.product} ===`);
  const planJson = { id: plan.id, code: plan.code, name: plan.name, product: plan.product, appId: plan.appId, users: plan.users, pcs: plan.pcs, phones: plan.phones, bodegas: plan.bodegas, upgrade: plan.upgrade, block: plan.block, hideHeat: plan.hideHeat, noVendedor: plan.noVendedor, folders: plan.folders };
  fs.writeFileSync(path.join(HERE, 'plan.json'), JSON.stringify(planJson, null, 2));
  fs.writeFileSync(path.join(HERE, 'secret.js'), secretJs());
  /* servidor en línea: UBIKA_NUBE_URL y UBIKA_NUBE_KEY (llave pública anon de Supabase); sin ellas el programa trabaja solo local */
  fs.writeFileSync(path.join(HERE, 'nube.json'), JSON.stringify(process.env.UBIKA_NUBE_URL && process.env.UBIKA_NUBE_KEY ? { url: process.env.UBIKA_NUBE_URL, key: process.env.UBIKA_NUBE_KEY } : {}));
  fs.writeFileSync(path.join(HERE, 'app', 'index.html'), appHtml());
  const dist = path.join(HERE, 'dist', plan.id);
  fs.rmSync(dist, { recursive: true, force: true });
  const eb = {
    appId: plan.appId, productName: plan.product, executableName: 'UBIKA', copyright: '© 2026 UBIKA',
    directories: { output: dist, buildResources: 'build' },
    files: ['main.js', 'preload.js', 'lic.js', 'secret.js', 'plan.json', 'nube.json', 'icono.png', 'app/**'],
    asar: true, electronLanguages: ['es', 'es-419', 'en-US'],
    extraMetadata: { name: 'ubika-' + plan.id, productName: plan.product, version: VERSION, description: plan.product, author: 'UBIKA', main: 'main.js' },
    win: { target: 'dir', signAndEditExecutable: false }
  };
  const ebFile = path.join(HERE, 'dist', `eb-${plan.id}.json`);
  fs.mkdirSync(path.dirname(ebFile), { recursive: true });
  fs.writeFileSync(ebFile, JSON.stringify(eb, null, 2));
  sh('npx', ['electron-builder', '--win', 'dir', '--x64', '--config', ebFile]);
  const unpacked = path.join(dist, 'win-unpacked');
  patchExe(path.join(unpacked, 'UBIKA.exe'), plan);
  fs.mkdirSync(OUT, { recursive: true });
  const outFile = path.join(OUT, `${plan.file}-Instalador-${VERSION}.exe`);
  const nsi = fs.readFileSync(path.join(HERE, 'build', 'instalador.nsi.tpl'), 'utf8')
    .replace(/%%PRODUCT%%/g, plan.product).replace(/%%REGKEY%%/g, plan.regkey).replace(/%%VERSION%%/g, VERSION)
    .replace(/%%SUBDIR%%/g, plan.bodegas > 1 ? '\\Bodega 1' : '').replace(/%%OUTFILE%%/g, outFile)
    .replace(/%%BUILD%%/g, path.join(HERE, 'build')).replace(/%%SRC%%/g, unpacked).replace(/%%PLANTEXT%%/g, plan.texto)
    .replace(/%%FOLDERS%%/g, nsisFolders(plan));
  const nsiFile = path.join(HERE, 'dist', `instalador-${plan.id}.nsi`);
  fs.writeFileSync(nsiFile, '﻿' + nsi, 'utf8');
  sh('makensis', ['-V2', '-INPUTCHARSET', 'UTF8', nsiFile]);
  console.log('Listo:', outFile, Math.round(fs.statSync(outFile).size / 1048576) + ' MB');
}

const pedidos = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PLANS);
for (const id of pedidos) construir(id);
module.exports = { PLANS };
