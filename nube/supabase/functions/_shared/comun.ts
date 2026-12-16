// Utilidades compartidas por las funciones de UBIKA en línea (Supabase Edge Functions, Deno).
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-ubika-equipo',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function respuesta(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
}

/** Cliente con la llave de servicio: solo existe dentro de la función, nunca en la app. */
export function servicio(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Mensaje de un error de la base de datos sin el prefijo técnico (CUPO:, CLAVE:, …). */
export function mensaje(e: { message?: string } | null | undefined, porDefecto = 'No se pudo completar la operación'): string {
  const m = (e && e.message) || porDefecto;
  return m.replace(/^[A-Z]+:\s*/, '');
}

export async function sha256hex(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function claveAzar(n = 32): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const r = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(r, (x) => abc[x % abc.length]).join('');
}

/** Correo interno de un usuario: nunca se usa para enviar correos, solo para entrar. */
export function correoUsuario(codigoEmpresa: string, usuario: string): string {
  return `${usuario.toLowerCase()}@${codigoEmpresa.toLowerCase()}.usuarios.ubika.app`;
}
