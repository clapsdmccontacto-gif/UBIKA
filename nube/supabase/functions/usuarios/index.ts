// UBIKA en línea · usuarios
// Lleva a la base de datos los usuarios que el administrador crea o cambia en UBIKA
// (en el computador o en el celular), para que puedan entrar desde el celular.
// El cupo de usuarios del plan lo controla la base de datos.
// La llaman: el administrador con su sesión, o un computador activado de la empresa
// (en el computador, la app ya verificó que quien opera es administrador).
// Cualquier usuario puede cambiar su propia clave.
// Entrada:
//   { accion: 'guardar', usuario, nombre?, rol?, clave? }   crea o actualiza (crear exige clave)
//   { accion: 'eliminar', usuario }                          lo desactiva: ya no puede entrar
//   { accion: 'lista' }                                      usuarios de la empresa
import { createClient } from 'npm:@supabase/supabase-js@2';
import { CORS, respuesta, servicio, mensaje, correoUsuario } from '../_shared/comun.ts';

const ROLES = ['admin', 'supervisor', 'operario'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return respuesta(405, { error: 'Método no permitido' });

  const auth = req.headers.get('Authorization') || '';
  const cliente = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: sesion } = await cliente.auth.getUser(auth.replace(/^Bearer\s+/i, ''));
  if (!sesion?.user) return respuesta(401, { error: 'Inicie sesión de nuevo' });

  const sb = servicio();
  const { data: yo } = await sb.from('miembros').select('empresa_id, rol, activo, usuario').eq('user_id', sesion.user.id).maybeSingle();
  if (!yo || !yo.activo) return respuesta(403, { error: 'Usuario sin acceso' });
  const gestiona = ['admin', 'equipo'].includes(yo.rol);
  const { data: emp } = await sb.from('empresas').select('codigo, activa').eq('id', yo.empresa_id).single();
  if (!emp?.activa) return respuesta(403, { error: 'La empresa no está activa' });

  let d: { accion?: string; usuario?: string; nombre?: string; rol?: string; clave?: string };
  try { d = await req.json(); } catch { return respuesta(400, { error: 'Datos inválidos' }); }
  if (!gestiona) {
    // un usuario común solo cambia su propia clave
    if (d.accion !== 'guardar' || String(d.usuario || '').toLowerCase() !== yo.usuario || !d.clave) return respuesta(403, { error: 'Solo el administrador puede gestionar usuarios' });
    d = { accion: 'guardar', usuario: yo.usuario, clave: d.clave };
  }

  if (d.accion === 'lista') {
    const { data } = await sb.from('miembros').select('usuario, nombre, rol, activo').eq('empresa_id', yo.empresa_id).neq('rol', 'equipo').order('usuario');
    return respuesta(200, { usuarios: data || [] });
  }

  const usuario = String(d.usuario || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,30}$/.test(usuario) || usuario.startsWith('equipo-')) return respuesta(400, { error: 'Usuario inválido: de 2 a 30 letras, números, punto o guion' });
  const { data: m } = await sb.from('miembros').select('user_id, rol, activo').eq('empresa_id', yo.empresa_id).eq('usuario', usuario).maybeSingle();
  if (m && m.rol === 'equipo') return respuesta(400, { error: 'Usuario reservado' });

  if (d.accion === 'guardar') {
    const rol = d.rol === undefined ? undefined : String(d.rol);
    if (rol !== undefined && !ROLES.includes(rol)) return respuesta(400, { error: 'Rol inválido' });
    const clave = d.clave === undefined ? undefined : String(d.clave);
    if (clave !== undefined && clave.length < 6) return respuesta(400, { error: 'Para entrar desde el celular, la clave debe tener al menos 6 caracteres' });
    const nombre = d.nombre === undefined ? undefined : String(d.nombre).trim().slice(0, 60);

    if (!m) {
      if (!clave) return respuesta(400, { error: 'Falta la clave del usuario nuevo' });
      const { data: creado, error } = await sb.auth.admin.createUser({ email: correoUsuario(emp.codigo, usuario), password: clave, email_confirm: true, app_metadata: { tipo: 'usuario' } });
      if (error || !creado.user) return respuesta(500, { error: mensaje(error) });
      const { error: e2 } = await sb.from('miembros').insert({ user_id: creado.user.id, empresa_id: yo.empresa_id, usuario, nombre: nombre || usuario, rol: rol || 'operario' });
      if (e2) { await sb.auth.admin.deleteUser(creado.user.id); return respuesta(409, { error: mensaje(e2) }); }
      return respuesta(200, { ok: true, creado: true });
    }
    const cambios: Record<string, unknown> = { activo: true };
    if (rol !== undefined) cambios.rol = rol;
    if (nombre) cambios.nombre = nombre;
    const { error: e3 } = await sb.from('miembros').update(cambios).eq('user_id', m.user_id);
    if (e3) return respuesta(409, { error: mensaje(e3) });
    const att: Record<string, unknown> = { ban_duration: 'none' };
    if (clave) att.password = clave;
    const { error: e4 } = await sb.auth.admin.updateUserById(m.user_id, att);
    if (e4) return respuesta(500, { error: mensaje(e4) });
    return respuesta(200, { ok: true, creado: false });
  }

  if (d.accion === 'eliminar') {
    if (!m) return respuesta(200, { ok: true });
    if (m.user_id === sesion.user.id) return respuesta(400, { error: 'No puede eliminarse a sí mismo' });
    await sb.from('miembros').update({ activo: false }).eq('user_id', m.user_id);
    await sb.auth.admin.updateUserById(m.user_id, { ban_duration: '876000h' });
    return respuesta(200, { ok: true });
  }

  return respuesta(400, { error: 'Acción desconocida' });
});
