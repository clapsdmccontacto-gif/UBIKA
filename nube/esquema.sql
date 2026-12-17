-- =====================================================================
-- UBIKA en línea: base de datos multiempresa para Supabase.
-- Ejecutar una vez en el SQL Editor del proyecto (todo el archivo).
--
-- Cada empresa tiene su espacio: sus usuarios, sus equipos y sus
-- movimientos. Las reglas de seguridad (RLS) impiden que una empresa
-- vea o escriba datos de otra.
--   empresas      plan, cupos y código para entrar desde el celular
--   licencias     clave UBK de cada empresa (guardada como huella SHA-256)
--   miembros      usuarios de cada empresa y su rol
--   dispositivos  computadores y celulares activados (cupos del plan)
--   eventos       movimientos de la bodega; solo se agregan, nunca se borran
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;
-- funciones internas de las reglas de seguridad: en un esquema que la API no publica
create schema if not exists ubika;
grant usage on schema ubika to authenticated, service_role;

-- ---------- tablas ----------
create table if not exists public.empresas (
  id            uuid primary key default gen_random_uuid(),
  codigo        text not null unique,            -- se escribe al entrar desde el celular
  nombre        text not null,
  rut           text,
  plan          text not null check (plan in ('BOD', 'OPE', 'EMP')),
  max_usuarios  int,                             -- null = sin límite
  max_pcs       int,
  max_celulares int,
  max_bodegas   int  not null default 1,
  activa        boolean not null default true,
  creada        timestamptz not null default now()
);

create table if not exists public.licencias (
  clave_hash  text primary key,                  -- sha256 de la clave sin guiones, en mayúsculas
  empresa_id  uuid not null references public.empresas on delete cascade,
  plan        text not null check (plan in ('BOD', 'OPE', 'EMP')),
  serie       text not null,
  revocada    boolean not null default false,
  creada      timestamptz not null default now()
);

create table if not exists public.miembros (
  user_id     uuid primary key references auth.users on delete cascade,
  empresa_id  uuid not null references public.empresas on delete cascade,
  usuario     text not null,
  nombre      text not null,
  rol         text not null check (rol in ('admin', 'supervisor', 'operario', 'equipo')),  -- equipo = cuenta de un computador
  activo      boolean not null default true,
  creado      timestamptz not null default now(),
  unique (empresa_id, usuario)
);

create table if not exists public.dispositivos (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references public.empresas on delete cascade,
  tipo        text not null check (tipo in ('pc', 'celular')),
  huella      text not null,                     -- identificador que genera el equipo al activarse
  nombre      text,
  activo      boolean not null default true,
  ultimo_uso  timestamptz not null default now(),
  creado      timestamptz not null default now(),
  unique (empresa_id, tipo, huella)
);

create table if not exists public.eventos (
  seq         bigint generated always as identity primary key,
  id          uuid not null,
  empresa_id  uuid not null references public.empresas on delete cascade,
  bodega      int  not null default 1,
  type        text not null,
  payload     jsonb not null,
  user_name   text,
  device      text,
  client_ts   timestamptz,
  created_at  timestamptz not null default now(),
  unique (empresa_id, id)
);
-- la app no envía la empresa: la base de datos la toma de la sesión (más abajo, cuando existe mi_empresa)
create index if not exists eventos_empresa_bodega_seq on public.eventos (empresa_id, bodega, seq);
create index if not exists miembros_empresa on public.miembros (empresa_id);
-- equipo con el que entró por última vez cada usuario (su sesión queda ligada a ese equipo)
alter table public.miembros add column if not exists dispositivo_id uuid references public.dispositivos on delete set null;
create index if not exists dispositivos_empresa on public.dispositivos (empresa_id, tipo) where activo;

-- ---------- utilidades ----------
-- cupos de cada plan: usuarios, computadores, celulares y bodegas (null = sin límite)
create or replace function public.plan_limites(p text)
returns table (max_usuarios int, max_pcs int, max_celulares int, max_bodegas int)
language sql immutable as $$
  select u, pc, cel, b from (values
    ('BOD', 3,    1,  2,    1),
    ('OPE', 10,   3,  10,   1),
    ('EMP', null::int, 10, null::int, 3)
  ) as t(plan, u, pc, cel, b) where t.plan = p
$$;

create or replace function public.clave_hash(clave text)
returns text language sql immutable as $$
  select encode(extensions.digest(regexp_replace(upper(coalesce(clave, '')), '[^A-Z0-9]', '', 'g'), 'sha256'), 'hex')
$$;

-- empresa y rol del usuario conectado
create or replace function ubika.mi_empresa()
returns uuid language sql stable security definer set search_path = public as $$
  select m.empresa_id from public.miembros m join public.empresas e on e.id = m.empresa_id
  where m.user_id = auth.uid() and m.activo and e.activa
$$;
create or replace function ubika.mi_rol()
returns text language sql stable security definer set search_path = public as $$
  select rol from public.miembros where user_id = auth.uid() and activo
$$;

alter table public.eventos alter column empresa_id set default ubika.mi_empresa();

-- la sesión solo lee y escribe si el equipo con que entró sigue activo (no se liberó)
create or replace function ubika.equipo_ok()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.miembros m join public.dispositivos d on d.id = m.dispositivo_id
                 where m.user_id = auth.uid() and m.activo and d.activo and d.empresa_id = m.empresa_id)
$$;

-- ---------- cupos ----------
-- Registra (o reactiva) un equipo de la empresa si queda cupo. Uso interno.
create or replace function public._registrar_equipo(p_empresa uuid, p_tipo text, p_huella text, p_nombre text)
returns uuid language plpgsql security definer set search_path = public as $$
declare e public.empresas; d public.dispositivos; existe boolean; usados int; cupo int; nuevo uuid;
begin
  if p_tipo not in ('pc', 'celular') then raise exception 'TIPO: tipo de equipo inválido'; end if;
  if coalesce(length(p_huella), 0) < 8 then raise exception 'HUELLA: identificador de equipo inválido'; end if;
  select * into e from public.empresas where id = p_empresa for update;
  if not found or not e.activa then raise exception 'EMPRESA: la empresa no está activa'; end if;
  select * into d from public.dispositivos where empresa_id = p_empresa and tipo = p_tipo and huella = p_huella;
  existe := found;
  if existe and d.activo then
    update public.dispositivos set ultimo_uso = now(), nombre = coalesce(p_nombre, nombre) where id = d.id;
    return d.id;
  end if;
  cupo := case p_tipo when 'pc' then e.max_pcs else e.max_celulares end;
  select count(*) into usados from public.dispositivos where empresa_id = p_empresa and tipo = p_tipo and activo;
  if cupo is not null and usados >= cupo then
    raise exception 'CUPO: el plan permite % %. Libere uno desde Ajustes o cambie de plan.',
      cupo, case p_tipo when 'pc' then 'computadores' else 'celulares' end;
  end if;
  if existe then
    update public.dispositivos set activo = true, ultimo_uso = now(), nombre = coalesce(p_nombre, nombre) where id = d.id;
    return d.id;
  end if;
  insert into public.dispositivos (empresa_id, tipo, huella, nombre) values (p_empresa, p_tipo, p_huella, p_nombre) returning id into nuevo;
  return nuevo;
end $$;

-- Lo llama la app del celular al entrar.
create or replace function public.registrar_equipo(p_tipo text, p_huella text, p_nombre text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare emp uuid := ubika.mi_empresa(); v_id uuid;
begin
  if emp is null then raise exception 'SESION: usuario sin empresa activa'; end if;
  v_id := public._registrar_equipo(emp, p_tipo, p_huella, p_nombre);
  update public.miembros set dispositivo_id = v_id where user_id = auth.uid();
  return v_id;
end $$;

-- El administrador libera un equipo (celular perdido, computador cambiado), desde el celular o el computador.
create or replace function public.liberar_equipo(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(ubika.mi_rol(), '') not in ('admin', 'equipo') then raise exception 'PERMISO: solo el administrador libera equipos'; end if;
  update public.dispositivos set activo = false where id = p_id and empresa_id = ubika.mi_empresa();
  if not found then raise exception 'EQUIPO: no existe en su empresa'; end if;
end $$;

-- Límite de usuarios del plan (las cuentas de computador no cuentan).
create or replace function public._cupo_usuarios()
returns trigger language plpgsql security definer set search_path = public as $$
declare cupo int; usados int;
begin
  if new.rol = 'equipo' or not new.activo then return new; end if;
  if tg_op = 'UPDATE' and old.activo and old.rol <> 'equipo' then return new; end if;
  select max_usuarios into cupo from public.empresas where id = new.empresa_id for update;
  if cupo is null then return new; end if;
  select count(*) into usados from public.miembros
   where empresa_id = new.empresa_id and activo and rol <> 'equipo' and user_id <> new.user_id;
  if usados >= cupo then raise exception 'CUPO: el plan permite % usuarios', cupo; end if;
  return new;
end $$;
drop trigger if exists miembros_cupo on public.miembros;
create trigger miembros_cupo before insert or update on public.miembros
  for each row execute function public._cupo_usuarios();

-- Los eventos solo van a bodegas del plan.
create or replace function public._bodega_valida()
returns trigger language plpgsql security definer set search_path = public as $$
declare mb int;
begin
  select max_bodegas into mb from public.empresas where id = new.empresa_id;
  if new.bodega < 1 or new.bodega > coalesce(mb, 1) then raise exception 'BODEGA: el plan permite % bodega(s)', coalesce(mb, 1); end if;
  return new;
end $$;
drop trigger if exists eventos_bodega on public.eventos;
create trigger eventos_bodega before insert on public.eventos
  for each row execute function public._bodega_valida();

-- ---------- alta de una empresa (la usa el dueño de UBIKA desde el SQL Editor) ----------
-- select * from nueva_empresa('Ferretería Sur', 'UBK-OPE-XXXXX-XXXXX-XXXXX-XXXXX', '76.123.456-7');
create or replace function public.nueva_empresa(p_nombre text, p_clave text, p_rut text default null)
returns table (empresa_id uuid, codigo text, plan text)
language plpgsql security definer set search_path = public as $$
declare k text := regexp_replace(upper(coalesce(p_clave, '')), '[^A-Z0-9]', '', 'g');
        pl text; lim record; cod text; eid uuid;
begin
  if k !~ '^UBK(BOD|OPE|EMP)[A-Z0-9]{20}$' then raise exception 'CLAVE: formato inválido'; end if;
  pl := substr(k, 4, 3);
  if exists (select 1 from public.licencias where clave_hash = public.clave_hash(k)) then raise exception 'CLAVE: ya está asignada a una empresa'; end if;
  select * into lim from public.plan_limites(pl);
  loop
    cod := upper(substr(regexp_replace(p_nombre, '[^A-Za-z]', '', 'g') || 'UBK', 1, 3)) ||
           lpad((floor(random() * 1000))::int::text, 3, '0');
    exit when not exists (select 1 from public.empresas e where e.codigo = cod);
  end loop;
  insert into public.empresas (codigo, nombre, rut, plan, max_usuarios, max_pcs, max_celulares, max_bodegas)
  values (cod, p_nombre, p_rut, pl, lim.max_usuarios, lim.max_pcs, lim.max_celulares, lim.max_bodegas)
  returning id into eid;
  insert into public.licencias (clave_hash, empresa_id, plan, serie) values (public.clave_hash(k), eid, pl, substr(k, 7, 5));
  return query select eid, cod, pl;
end $$;

-- ---------- seguridad por empresa (RLS) ----------
alter table public.empresas     enable row level security;
alter table public.licencias    enable row level security;
alter table public.miembros     enable row level security;
alter table public.dispositivos enable row level security;
alter table public.eventos      enable row level security;

drop policy if exists empresas_ver on public.empresas;
create policy empresas_ver on public.empresas for select to authenticated using (id = ubika.mi_empresa());

drop policy if exists miembros_ver on public.miembros;
create policy miembros_ver on public.miembros for select to authenticated using (empresa_id = ubika.mi_empresa());

drop policy if exists dispositivos_ver on public.dispositivos;
create policy dispositivos_ver on public.dispositivos for select to authenticated
  using (empresa_id = ubika.mi_empresa() and ubika.mi_rol() in ('admin', 'equipo'));

-- Movimientos: leer y agregar solo en su empresa y desde un equipo activado. Sin update ni delete.
drop policy if exists eventos_ver on public.eventos;
create policy eventos_ver on public.eventos for select to authenticated
  using (empresa_id = ubika.mi_empresa() and ubika.equipo_ok());
drop policy if exists eventos_agregar on public.eventos;
create policy eventos_agregar on public.eventos for insert to authenticated
  with check (empresa_id = ubika.mi_empresa() and ubika.equipo_ok());

-- licencias: sin políticas, nadie la lee desde la app (solo funciones y el panel de Supabase).

-- ---------- permisos ----------
revoke all on public.empresas, public.licencias, public.miembros, public.dispositivos, public.eventos from anon, authenticated;
grant select on public.empresas, public.miembros, public.dispositivos to authenticated;
grant select, insert on public.eventos to authenticated;
revoke execute on function public._registrar_equipo(uuid, text, text, text), public.nueva_empresa(text, text, text) from public, anon, authenticated;
grant execute on function public._registrar_equipo(uuid, text, text, text), public.nueva_empresa(text, text, text) to service_role;
grant execute on function public.registrar_equipo(text, text, text), public.liberar_equipo(uuid), ubika.mi_empresa(), ubika.mi_rol() to authenticated;
-- permisos explícitos: funciona aunque el proyecto no dé acceso automático a las tablas nuevas
grant execute on function ubika.equipo_ok(), public.plan_limites(text), public.clave_hash(text) to authenticated, service_role;
grant all on public.empresas, public.licencias, public.miembros, public.dispositivos, public.eventos to service_role;

-- ---------- endurecer permisos (incluye el cambio 002) ----------
-- 1. funciones con ruta de búsqueda fija
alter function public.plan_limites(text) set search_path = public;
alter function public.clave_hash(text) set search_path = public, extensions;

-- 2. nadie sin sesión ejecuta funciones de UBIKA; los triggers no se llaman desde la API
revoke execute on function public._bodega_valida(), public._cupo_usuarios() from public, anon, authenticated;
revoke execute on function ubika.mi_empresa(), ubika.mi_rol(), ubika.equipo_ok(), public.registrar_equipo(text, text, text),
  public.liberar_equipo(uuid), public.plan_limites(text), public.clave_hash(text) from public, anon;
grant execute on function ubika.mi_empresa(), ubika.mi_rol(), ubika.equipo_ok(), public.registrar_equipo(text, text, text),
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
