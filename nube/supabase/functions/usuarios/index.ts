// UBIKA en línea · usuarios
// El administrador de una empresa crea, cambia la clave, desactiva o reactiva usuarios,
// desde el computador o el celular. El cupo de usuarios del plan lo controla la base de datos.
// Entrada (con la sesión del administrador):
//   { accion: 'crear', usuario, nombre, rol, clave }
//   { accion: 'clave', usuario, clave }
//   { accion: 'desactivar' | 'reactivar', usuario }
import { createClient } from 'npm:@supabase/supabase-js@2';
import { CORS, respuesta, servicio, mensaje, correoUsuario } from '../_shared/comun.ts';

const ROLES = ['admin', 'supervisor', 'operario'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return respuesta(405, { error: 'Método no permitido' });

  // quién llama: se valida su sesión con Supabase
  const auth = req.headers.get('Authorization') || '';
  const cliente = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: sesion } = await cliente.auth.getUser();
  if (!sesion?.user) return respuesta(401, { error: 'Inicie sesión de nuevo' });

  const sb = servicio();
  const { data: yo } = await sb.from('miembros').select('empresa_id, rol, activo').eq('user_id', sesion.user.id).maybeSingle();
  if (!yo || !yo.activo || yo.rol !== 'admin') return respuesta(403, { error: 'Solo el administrador puede gestionar usuarios' });
  const { data: emp } = await sb.from('empresas').select('codigo, activa').eq('id', yo.empresa_id).single();
  if (!emp?.activa) return respuesta(403, { error: 'La empresa no está activa' });

  let d: { accion?: string; usuario?: string; nombre?: string; rol?: string; clave?: string };
  try { d = await req.json(); } catch { return respuesta(400, { error: 'Datos inválidos' }); }
  const usuario = String(d.usuario || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,30}$/.test(usuario) || usuario.startsWith('equipo-')) return respuesta(400, { error: 'Usuario inválido: de 2 a 30 letras, números, punto o guion' });

  const { data: m } = await sb.from('miembros').select('user_id, rol, activo').eq('empresa_id', yo.empresa_id).eq('usuario', usuario).maybeSingle();

  if (d.accion === 'crear') {
    if (m) return respuesta(409, { error: 'Ese usuario ya existe' });
    const rol = String(d.rol || 'operario');
    if (!ROLES.includes(rol)) return respuesta(400, { error: 'Rol inválido' });
    const clave = String(d.clave || '');
    if (clave.length < 6) return respuesta(400, { error: 'La clave debe tener al menos 6 caracteres' });
    const nombre = String(d.nombre || usuario).trim().slice(0, 60);
    const { data: creado, error } = await sb.auth.admin.createUser({ email: correoUsuario(emp.codigo, usuario), password: clave, email_confirm: true, app_metadata: { tipo: 'usuario' } });
    if (error || !creado.user) return respuesta(500, { error: mensaje(error) });
    const { error: e2 } = await sb.from('miembros').insert({ user_id: creado.user.id, empresa_id: yo.empresa_id, usuario, nombre, rol });
    if (e2) { await sb.auth.admin.deleteUser(creado.user.id); return respuesta(409, { error: mensaje(e2) }); }
    return respuesta(200, { ok: true, usuario, nombre, rol });
  }

  if (!m || m.rol === 'equipo') return respuesta(404, { error: 'Ese usuario no existe' });

  if (d.accion === 'clave') {
    const clave = String(d.clave || '');
    if (clave.length < 6) return respuesta(400, { error: 'La clave debe tener al menos 6 caracteres' });
    const { error } = await sb.auth.admin.updateUserById(m.user_id, { password: clave });
    return error ? respuesta(500, { error: mensaje(error) }) : respuesta(200, { ok: true });
  }

  if (d.accion === 'desactivar' || d.accion === 'reactivar') {
    if (m.user_id === sesion.user.id) return respuesta(400, { error: 'No puede desactivarse a sí mismo' });
    const activo = d.accion === 'reactivar';
    const { error } = await sb.from('miembros').update({ activo }).eq('user_id', m.user_id);
    if (error) return respuesta(409, { error: mensaje(error) });
    await sb.auth.admin.updateUserById(m.user_id, { ban_duration: activo ? 'none' : '876000h' });
    return respuesta(200, { ok: true, activo });
  }

  return respuesta(400, { error: 'Acción desconocida' });
});
