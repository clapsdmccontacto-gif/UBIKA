# UBIKA para Windows

Instaladores `.exe` de UBIKA para los tres planes: **Bodega**, **Operación** y **Empresa**.

- Pide una clave de licencia al abrir por primera vez (cada clave activa solo su plan).
- Sin Ventas ni Abastecimiento: los pedidos se crean en la app («Nuevo pedido») o se importan desde una planilla CSV.
- Guarda una copia de todo lo registrado en `Documentos\UBIKA <Plan>`: guías de entrada y de despacho y órdenes de compra en PDF y JSON; pedidos; recepciones, ubicaciones, picking, despachos y ajustes en CSV por mes; registro de eventos y respaldos diarios.
- Aplica los límites de cada plan: módulos, usuarios (3, 10 o sin límite) y bodegas (1 o 3). Los cupos de computadores y celulares (1 + 2, 3 + 10, 10 + sin límite) se muestran en Ayuda → Licencia y se controlarán con la base de datos en línea.

## En línea

Si se compila con `UBIKA_NUBE_URL` y `UBIKA_NUBE_KEY` (la llave pública anon de Supabase), aparece el menú **En línea**.
- **Conectar:** el administrador confirma su contraseña, el computador se activa con su clave de licencia y la bodega pasa a sincronizarse con la base de datos de la empresa (ver `../nube`).
- **Sin internet:** se sigue trabajando y lo pendiente sube al volver la conexión.

Sin esas variables, el programa trabaja solo en el computador, como antes.

## Compilar

Requiere Linux o Windows con Node 22, `makensis` (NSIS 3) y la clave maestra de licencias, que **no** está en este repositorio.

```bash
npm install
```

```bash
UBIKA_APP_HTML=../ubika-estandar.html UBIKA_SECRET_FILE=/ruta/privada/clave-maestra.txt node construir.js
```

Los instaladores quedan en `salida/`. Para un solo plan: `node construir.js empresa`.

## Archivos

- `main.js`: licencia, ventana, carpetas, PDF, respaldos y menú (bodegas en el plan Empresa).
- `preload.js`: puente seguro entre la app y el disco.
- `app/ubika-desktop.js`: límites del plan y copia de documentos y movimientos a las carpetas.
- `app/licencia.html`: ventana de activación.
- `lic.js`: formato y verificación de claves `UBK-PLAN-XXXXX-XXXXX-XXXXX-XXXXX`.
- `build/`: plantilla del instalador NSIS, ícono e imágenes.
