# UBIKA en línea

Base de datos multiempresa de UBIKA en Supabase. La usan el programa de Windows (sincroniza cuando hay internet) y la app del celular (siempre en línea).

## Cómo está armada

| Parte | Qué hace |
|---|---|
| `esquema.sql` | Tablas, reglas de seguridad por empresa (RLS) y cupos de cada plan. |
| `supabase/functions/activar` | El programa de Windows activa su clave: registra el computador si queda cupo y recibe su cuenta para sincronizar. La primera activación crea el usuario `admin` de la empresa. |
| `supabase/functions/usuarios` | El administrador crea usuarios, cambia claves y desactiva usuarios desde el computador o el celular. |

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

`esquema.sql` se probó en PostgreSQL 16 con una imitación de Supabase. Se comprobó lo siguiente:

- una empresa no puede leer ni escribir en otra;
- no se escribe sin un equipo activado;
- los cupos de usuarios, celulares y bodegas se cumplen;
- se puede liberar un equipo y reactivarlo;
- los movimientos no se pueden modificar ni borrar;
- sin sesión no se ve nada.

Las funciones pasan la revisión de tipos de Deno. Se probarán en el proyecto real.
