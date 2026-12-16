// UBIKA en línea · activar
// La llama el programa de Windows al conectarse por primera vez con su clave de licencia.
// 1. Busca la clave (guardada como huella SHA-256) y su empresa.
// 2. Registra el computador si queda cupo en el plan.
// 3. Crea (o renueva) la cuenta técnica de ese computador y devuelve sus credenciales,
//    con las que el programa sincroniza los movimientos de su empresa.
// 4. Si la empresa aún no tiene administrador, lo crea con la clave que se escribió al activar.
// Entrada: { clave, huella, nombre, admin?: { nombre, clave } }   Salida: { correo, clave, empresa, dispositivo, admin }
import { CORS, respuesta, servicio, mensaje, sha256hex, claveAzar, correoUsuario } from '../_shared/comun.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return respuesta(405, { error: 'Método no permitido' });

  let datos: { clave?: string; huella?: string; nombre?: string; admin?: { nombre?: string; clave?: string } };
  try { datos = await req.json(); } catch { return respuesta(400, { error: 'Datos inválidos' }); }

  const k = String(datos.clave || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^UBK(BOD|OPE|EMP)[A-Z0-9]{20}$/.test(k)) return respuesta(400, { error: 'La clave no tiene el formato UBK-PLAN-XXXXX-XXXXX-XXXXX-XXXXX' });
  const huella = String(datos.huella || '');
  if (huella.length < 8 || huella.length > 120) return respuesta(400, { error: 'Identificador de equipo inválido' });
  const nombre = String(datos.nombre || 'Computador').slice(0, 60);

  const sb = servicio();
  const { data: lic, error: e1 } = await sb.from('licencias').select('empresa_id, plan, revocada').eq('clave_hash', await sha256hex(k)).maybeSingle();
  if (e1) return respuesta(500, { error: mensaje(e1) });
  if (!lic) return respuesta(404, { error: 'Esta clave todavía no está habilitada para trabajar en línea. Escriba a UBIKA.' });
  if (lic.revocada) return respuesta(403, { error: 'Esta clave fue desactivada. Escriba a UBIKA.' });

  const { data: emp, error: e2 } = await sb.from('empresas').select('id, codigo, nombre, plan, max_bodegas, activa').eq('id', lic.empresa_id).single();
  if (e2 || !emp) return respuesta(500, { error: mensaje(e2) });
  if (!emp.activa) return respuesta(403, { error: 'La empresa no está activa. Escriba a UBIKA.' });

  const { data: dispositivo, error: e3 } = await sb.rpc('_registrar_equipo', { p_empresa: emp.id, p_tipo: 'pc', p_huella: huella, p_nombre: nombre });
  if (e3) return respuesta(409, { error: mensaje(e3) });

  const usuario = 'equipo-' + String(dispositivo).slice(0, 8);
  const correo = `${usuario}@${emp.codigo.toLowerCase()}.equipos.ubika.app`;
  const clave = claveAzar();

  const { data: existente } = await sb.from('miembros').select('user_id').eq('empresa_id', emp.id).eq('usuario', usuario).maybeSingle();
  if (existente) {
    const { error } = await sb.auth.admin.updateUserById(existente.user_id, { password: clave });
    if (error) return respuesta(500, { error: mensaje(error) });
    await sb.from('miembros').update({ activo: true, nombre }).eq('user_id', existente.user_id);
  } else {
    const { data: creado, error } = await sb.auth.admin.createUser({ email: correo, password: clave, email_confirm: true, app_metadata: { tipo: 'equipo' } });
    if (error || !creado.user) return respuesta(500, { error: mensaje(error) });
    const { error: e4 } = await sb.from('miembros').insert({ user_id: creado.user.id, empresa_id: emp.id, usuario, nombre, rol: 'equipo' });
    if (e4) { await sb.auth.admin.deleteUser(creado.user.id); return respuesta(500, { error: mensaje(e4) }); }
  }

  // primer administrador de la empresa
  let admin: 'existe' | 'creado' | 'falta' = 'existe';
  const { count } = await sb.from('miembros').select('user_id', { count: 'exact', head: true }).eq('empresa_id', emp.id).eq('rol', 'admin');
  if (!count) {
    const ac = String(datos.admin?.clave || '');
    if (ac.length >= 6) {
      const { data: u, error } = await sb.auth.admin.createUser({ email: correoUsuario(emp.codigo, 'admin'), password: ac, email_confirm: true, app_metadata: { tipo: 'usuario' } });
      if (!error && u.user) {
        const { error: e5 } = await sb.from('miembros').insert({ user_id: u.user.id, empresa_id: emp.id, usuario: 'admin', nombre: String(datos.admin?.nombre || 'Administrador').slice(0, 60), rol: 'admin' });
        if (e5) await sb.auth.admin.deleteUser(u.user.id); else admin = 'creado';
      }
    }
    if (admin !== 'creado') admin = 'falta';
  }

  return respuesta(200, {
    correo, clave, dispositivo, admin,
    empresa: { codigo: emp.codigo, nombre: emp.nombre, plan: emp.plan, bodegas: emp.max_bodegas },
  });
});
