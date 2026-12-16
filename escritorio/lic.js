'use strict';
/* Licencias de UBIKA: UBK-PLAN-SSSSS-FFFFF-FFFFF-FFFFF
   PLAN = BOD (Bodega), OPE (Operación) o EMP (Empresa); SSSSS = serie; F = firma.
   La firma es HMAC-SHA256 de "UBIKA|PLAN|SERIE" con la clave privada de UBIKA, en base 32 (sin 0, 1, I ni O). */
const crypto = require('crypto');
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PARTS = ['6f0c', '1e9a', 'c4b2', '7d53'];

function b32(buf, n) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5 && out.length < n) { out += ABC[(val >>> (bits - 5)) & 31]; bits -= 5; } if (out.length >= n) break; }
  return out;
}
function secretKey(hex) { return Buffer.from(hex, 'hex'); }
function sign(secretHex, plan, serie) {
  return b32(crypto.createHmac('sha256', secretKey(secretHex)).update(`UBIKA|${plan}|${serie}`).digest(), 15);
}
function normalize(key) { return String(key || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function format(plan, serie, firma) { return `UBK-${plan}-${serie}-${firma.slice(0, 5)}-${firma.slice(5, 10)}-${firma.slice(10, 15)}`; }
function parse(key) {
  const k = normalize(key);
  const m = /^UBK(BOD|OPE|EMP)([A-Z0-9]{5})([A-Z0-9]{15})$/.exec(k);
  if (!m) return null;
  return { plan: m[1], serie: m[2], firma: m[3], key: format(m[1], m[2], m[3]) };
}
function verify(secretHex, key, planEsperado) {
  const p = parse(key);
  if (!p) return { ok: false, why: 'formato' };
  if (planEsperado && p.plan !== planEsperado) return { ok: false, why: 'plan', plan: p.plan };
  const a = Buffer.from(sign(secretHex, p.plan, p.serie)), b = Buffer.from(p.firma);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, why: 'firma' };
  return { ok: true, plan: p.plan, serie: p.serie, key: p.key };
}
function newKey(secretHex, plan) {
  let serie = ''; const r = crypto.randomBytes(5); for (const x of r) serie += ABC[x & 31];
  return format(plan, serie, sign(secretHex, plan, serie));
}
module.exports = { verify, newKey, parse, normalize, PARTS };
