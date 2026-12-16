# UBIKA en el celular

Es la misma app de UBIKA, convertida en un sitio web que se abre en el navegador del celular y se puede instalar en la pantalla de inicio. Trabaja siempre contra la base de datos de la empresa (ver `../nube`).

- **Entrada:** código de empresa, usuario y contraseña (los mismos que el administrador asigna en Usuarios).
- **Cupos:** cada celular se registra al entrar y ocupa un cupo del plan. El administrador puede liberarlo en «Mi cuenta → UBIKA en línea».
- **Plan:** rige el de la empresa (Bodega, Operación o Empresa), igual que en el programa de Windows.
- **Sin señal:** lo registrado queda en cola y sube solo al volver la conexión.

## Armar el sitio

```bash
UBIKA_NUBE_URL=https://xxxx.supabase.co UBIKA_NUBE_KEY=<anon key> node construir-celular.js ../ruta/UBIKA.html sitio
```

La carpeta `sitio/` se sube tal cual a Cloudflare Pages (gratis) o a cualquier alojamiento estático. La dirección y la llave pública quedan en `sitio/config.js`.
