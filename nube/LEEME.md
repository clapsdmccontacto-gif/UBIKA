# UBIKA en línea

Base de datos multiempresa de UBIKA en Supabase. La usan el programa de Windows (sincroniza cuando hay internet) y la app del celular (siempre en línea).

## Cómo está armada

| Parte | Qué hace |
|---|---|
| `esquema.sql` | Tablas, reglas de seguridad por empresa (RLS) y cupos de cada plan. |
| `supabase/functions/activar` | El programa de Windows activa su clave: registra el computador si queda cupo y recibe su cuenta para sincronizar. |
| `supabase/functions/usuarios` | Lleva a la base de datos los usuarios que el administrador crea o cambia en UBIKA, para que entren desde el celular. Cada usuario puede cambiar su propia clave. |

- **Empresas separadas:** cada usuario y cada computador pertenece a una empresa, y la base de datos solo le deja leer y escribir los datos de esa empresa.
- **Cupos:** Bodega tiene 3 usuarios, 1 computador, 2 celulares y 1 bodega. Operación tiene 10, 3, 10 y 1. Empresa tiene usuarios sin límite, 10 computadores, celulares sin límite y 3 bodegas.
  - Si se pasa un cupo, la base de datos rechaza al equipo o al usuario nuevo.
  - El administrador puede liberar un equipo (`liberar_equipo`).
- **Movimientos:** solo se agregan. Nadie puede modificarlos ni borrarlos desde la app.
- **Claves:** la base de datos guarda la huella SHA-256 de cada clave, nunca la clave misma. La clave maestra no se sube a Supabase.

## Puesta en marcha

1. En supabase.com, crear un proyecto en el plan **Free**, en la región **South America (São Paulo)**. Guardar la contraseña de la base de datos.
2. En **SQL Editor**, pegar todo `esquema.sql` y presionar **Run**.
3. Subir las funciones con la CLI de Supabase:

   ```bash
   supabase functions deploy activar --no-verify-jwt
   ```

   ```bash
   supabase functions deploy usuarios
   ```

4. Por cada cliente nuevo, en **SQL Editor**:

   ```sql
   select * from nueva_empresa('Ferretería Sur', 'UBK-OPE-XXXXX-XXXXX-XXXXX-XXXXX', '76.123.456-7');
   ```

   La consulta devuelve el **código de empresa** (por ejemplo `FER470`). Los usuarios lo escriben al entrar desde el celular.

## Pasar del plan Free a Pro

Es el mismo proyecto, así que los datos, las claves y las direcciones no cambian. Se hace desde **Organization → Billing → Change plan**. Luego, en **Project Settings → Compute**, se elige Small. El cambio de computador reinicia la base de datos por unos minutos.

## Pruebas

Se probó contra un Supabase local: PostgreSQL 16, PostgREST 12, autenticación simulada y las dos funciones reales corriendo en Deno.

- **API (38 comprobaciones):**
  - Alta de empresa y activación del computador con su clave.
  - Cupos de computadores, celulares y usuarios.
  - Clave de una empresa que no sirve en otra.
  - Movimientos sin duplicar.
  - Liberar un celular, eliminar usuarios y renovar la sesión.
- **Programa de Windows + celular (32 comprobaciones):**
  - El computador se conecta y sube su bodega.
  - El administrador crea un usuario.
  - Ese usuario entra desde el celular y ve el mismo stock.
  - El usuario crea un pedido, y el computador lo recibe y lo guarda en Documentos.
  - Sin señal, el pedido queda en cola y sube solo.
  - El administrador libera el celular y elimina al usuario.
- **Plan Empresa con dos bodegas (13 comprobaciones):**
  - Cada bodega sincroniza sus propios datos.
  - El mismo computador ocupa un solo cupo.
  - El celular elige la bodega al entrar y no mezcla datos.

Las pruebas de la API y las del computador con el celular se repitieron contra el proyecto real, ya endurecido, con empresas de prueba que se borraron al terminar.

## Seguridad del proyecto

- **Registro público de cuentas cerrado:** solo las funciones del servidor crean usuarios.
- **Reglas internas apartadas:** las funciones de las reglas de seguridad (`mi_empresa`, `mi_rol`, `equipo_ok`) viven en el esquema `ubika`, que la API no publica.
- **Lo que la app puede llamar:** solo `registrar_equipo` y `liberar_equipo`.
- **Sin sesión no se ejecuta nada.**
- **Asesor de seguridad de Supabase:** quedan solo los avisos esperados (esas dos funciones y la tabla `licencias`, que a propósito no se puede leer desde la app).
- **Cambios en un proyecto con datos:** se aplican con los archivos de `cambios/`, en orden. `esquema.sql` ya los incluye para instalaciones nuevas.
