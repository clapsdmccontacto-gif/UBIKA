-- UBIKA en línea · cambio 002: endurecer permisos (alertas del asesor de seguridad de Supabase)
-- 1. funciones con ruta de búsqueda fija
alter function public.plan_limites(text) set search_path = public;
alter function public.clave_hash(text) set search_path = public, extensions;

-- 2. nadie sin sesión ejecuta funciones de UBIKA; los triggers no se llaman desde la API
revoke execute on function public._bodega_valida(), public._cupo_usuarios() from public, anon, authenticated;
revoke execute on function public.mi_empresa(), public.mi_rol(), public.equipo_ok(), public.registrar_equipo(text, text, text),
  public.liberar_equipo(uuid), public.plan_limites(text), public.clave_hash(text) from public, anon;
grant execute on function public.mi_empresa(), public.mi_rol(), public.equipo_ok(), public.registrar_equipo(text, text, text),
  public.liberar_equipo(uuid) to authenticated;
grant execute on function public.plan_limites(text), public.clave_hash(text) to service_role;
do $$ begin
  if exists (select 1 from pg_proc where proname = 'rls_auto_enable' and pronamespace = 'public'::regnamespace) then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;

-- 3. índices de las llaves foráneas
create index if not exists licencias_empresa on public.licencias (empresa_id);
create index if not exists miembros_dispositivo on public.miembros (dispositivo_id);
