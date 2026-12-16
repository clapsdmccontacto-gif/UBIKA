\set ON_ERROR_STOP 0
\pset footer off
-- dos empresas: A (Bodega) y B (Empresa)
select codigo, plan from nueva_empresa('Ferretería Sur', 'ubk bod aaaaa-bbbbb-ccccc-ddddd', '76.111.111-1');
select codigo, plan from nueva_empresa('Constructora Norte', 'UBK-EMP-ZZZZZ-YYYYY-XXXXX-WWWWW');
\echo '--- clave repetida (debe fallar)'
select nueva_empresa('Otra', 'UBK-BOD-AAAAA-BBBBB-CCCCC-DDDDD');
\echo '--- clave mal escrita (debe fallar)'
select nueva_empresa('Otra', 'UBK-XXX-1');

insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a', 'admin.a'), ('00000000-0000-0000-0000-0000000000a2', 'op.a'),
 ('00000000-0000-0000-0000-0000000000a3', 'op2.a'), ('00000000-0000-0000-0000-0000000000a4', 'op3.a'),
 ('00000000-0000-0000-0000-00000000000b', 'admin.b');
insert into miembros select '00000000-0000-0000-0000-00000000000a', id, 'admin', 'Admin A', 'admin' from empresas where nombre = 'Ferretería Sur';
insert into miembros select '00000000-0000-0000-0000-0000000000a2', id, 'op', 'Operario A', 'operario' from empresas where nombre = 'Ferretería Sur';
insert into miembros select '00000000-0000-0000-0000-0000000000a3', id, 'op2', 'Operario A2', 'operario' from empresas where nombre = 'Ferretería Sur';
\echo '--- cuarto usuario en plan Bodega (debe fallar: CUPO 3)'
insert into miembros select '00000000-0000-0000-0000-0000000000a4', id, 'op3', 'Operario A3', 'operario' from empresas where nombre = 'Ferretería Sur';
insert into miembros select '00000000-0000-0000-0000-00000000000b', id, 'admin', 'Admin B', 'admin' from empresas where nombre = 'Constructora Norte';

-- ===== sesión: operario de A con el celular 1 =====
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2"}', false);
select set_config('request.headers', '{"x-ubika-equipo":"cel-a-111111"}', false);
\echo '--- escribir sin equipo registrado (debe fallar por RLS)'
insert into eventos (id, empresa_id, type, payload) select gen_random_uuid(), mi_empresa(), 'X', '{}';
\echo '--- registrar celulares 1 y 2 (ok) y 3 (debe fallar: CUPO 2)'
select registrar_equipo('celular', 'cel-a-111111', 'Celular 1') is not null as cel1;
select set_config('request.headers', '{"x-ubika-equipo":"cel-a-222222"}', false);
select registrar_equipo('celular', 'cel-a-222222', 'Celular 2') is not null as cel2;
select registrar_equipo('celular', 'cel-a-333333', 'Celular 3');
select set_config('request.headers', '{"x-ubika-equipo":"cel-a-111111"}', false);
\echo '--- volver a entrar con el celular 1 (ok, no ocupa otro cupo)'
select registrar_equipo('celular', 'cel-a-111111') is not null as cel1_otra_vez;
\echo '--- escribir en su empresa (ok)'
insert into eventos (id, empresa_id, type, payload) select gen_random_uuid(), mi_empresa(), 'RECEPCION', '{"n":1}';
\echo '--- escribir en la empresa B (debe fallar por RLS)'
insert into eventos (id, empresa_id, type, payload) select gen_random_uuid(), id, 'X', '{}' from empresas where nombre = 'Constructora Norte';
\echo '--- bodega 2 en plan Bodega (debe fallar)'
insert into eventos (id, empresa_id, bodega, type, payload) select gen_random_uuid(), mi_empresa(), 2, 'X', '{}';
\echo '--- modificar o borrar movimientos (no debe afectar filas / debe fallar)'
update eventos set type = 'Y';
delete from eventos;
\echo '--- lo que ve A: empresas, eventos, miembros'
select nombre from empresas; select type from eventos; select count(*) as miembros_visibles from miembros;
\echo '--- licencias (debe fallar: sin permiso)'
select * from licencias;
\echo '--- operario intenta liberar un equipo (debe fallar)'
select liberar_equipo((select id from dispositivos limit 1));
\echo '--- operario no ve la lista de equipos'
select count(*) as equipos_vistos_por_operario from dispositivos;
\echo '--- intenta crear una empresa (debe fallar: sin permiso)'
select nueva_empresa('Pirata', 'UBK-EMP-QQQQQ-QQQQQ-QQQQQ-QQQQQ');

-- ===== sesión: admin de A libera el celular 2 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', false);
select count(*) as equipos_vistos_por_admin from dispositivos;
select liberar_equipo((select id from dispositivos where huella = 'cel-a-222222'));
\echo '--- ahora el celular 3 entra (ok)'
select registrar_equipo('celular', 'cel-a-333333', 'Celular 3') is not null as cel3;
\echo '--- el celular 2 liberado ya no lee (0 filas)'
select set_config('request.headers', '{"x-ubika-equipo":"cel-a-222222"}', false);
select count(*) as eventos_con_cel2 from eventos;

-- ===== sesión: admin de B =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b"}', false);
select set_config('request.headers', '{"x-ubika-equipo":"pc-b-999999"}', false);
select registrar_equipo('pc', 'pc-b-999999', 'Oficina') is not null as pc_b;
\echo '--- B no ve los eventos de A (0)'
select count(*) as eventos_de_a_vistos_por_b from eventos;
\echo '--- B (Empresa) escribe en bodega 3 (ok) y 4 (debe fallar)'
insert into eventos (id, empresa_id, bodega, type, payload) select gen_random_uuid(), mi_empresa(), 3, 'RECEPCION', '{}';
insert into eventos (id, empresa_id, bodega, type, payload) select gen_random_uuid(), mi_empresa(), 4, 'RECEPCION', '{}';
\echo '--- sin sesión (anon) no ve nada'
reset role; set role anon;
select count(*) from eventos;
reset role;
\echo '--- resumen final (superusuario)'
select e.nombre, e.codigo, e.plan, e.max_usuarios, e.max_pcs, e.max_celulares, e.max_bodegas,
  (select count(*) from miembros m where m.empresa_id = e.id) usuarios,
  (select count(*) from dispositivos d where d.empresa_id = e.id and d.activo) equipos_activos,
  (select count(*) from eventos v where v.empresa_id = e.id) eventos
from empresas e order by e.nombre;
select clave_hash = clave_hash('UBK-BOD-AAAAA-BBBBB-CCCCC-DDDDD') as hash_ok, serie from licencias where plan = 'BOD';
