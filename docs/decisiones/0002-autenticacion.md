# 0002 · Ingreso con usuario y contraseña (sin Zero Trust ni MFA por ahora)

- **Estado:** aceptada (16/12/2026). Reemplaza las versiones anteriores (Cloudflare Access; Better Auth con TOTP)
- **Origen:** indicaciones de Andrés: "por ahora no toques nada de Zero Trust" y "que se inicie con usuario y contraseña, generados por defecto, con permisos del Administrador para modificarlos; por ahora nada de MFA"

## Contexto
§6.3 recomienda Cloudflare Access (opción A) y, como alternativa, autenticación propia sobre D1 con TOTP para roles administrativos (opción B). Andrés pidió no usar Zero Trust ni segundo factor por ahora.

## Decisión
- Autenticación propia en el Worker con **Better Auth** sobre D1 (adaptador Drizzle y plugin de nombre de usuario).
- Ingreso con **nombre de usuario y contraseña**. No hay registro abierto.
- **Credenciales generadas por defecto:** la semilla y la creación de usuarios generan un usuario (p. ej. `nombre.apellido`) y una contraseña aleatoria. La contraseña se muestra **una sola vez** al Administrador y nunca se guarda en el repositorio, en logs ni en texto plano.
- **El Administrador gestiona las credenciales:** crear y desactivar usuarios, cambiar el nombre de usuario, restablecer la contraseña (genera una nueva) y asignar roles y alcance. Cada cambio queda en la bitácora de auditoría.
- Recomendado y activado por defecto (configurable): pedir cambio de contraseña en el primer ingreso y tras un restablecimiento.
- **Sin MFA** por ahora.
- Sesiones en cookie `HttpOnly`, `Secure` y `SameSite=Lax`; la sesión del operario dura un turno; bloqueo rápido de pantalla en tablets compartidas.
- Limitación de tasa y bloqueo temporal tras intentos fallidos; hash de contraseñas a cargo de la librería; longitud mínima configurable.
- El **PIN personal de 6 dígitos para firmar** (§6.3) se mantiene: no es un segundo factor de ingreso, es la reautenticación que exige la firma electrónica.
- La capa de autenticación queda detrás de una interfaz (`src/worker/auth/`) para añadir después MFA, "Iniciar sesión con Microsoft" (Entra ID) o Cloudflare Access sin tocar el resto de la app.
- `/verificar/{código}` sigue siendo la única ruta pública sin sesión.

## Consecuencias y riesgo aceptado
- Sin segundo factor, una contraseña filtrada de un Administrador da acceso total. Lo mitigan la limitación de tasa, el bloqueo por intentos, el cambio obligatorio de contraseña y la auditoría. Se recomienda activar MFA antes de producción; se revisa en la Fase 5 (OWASP ASVS nivel 2 lo exige para cuentas administrativas).
- No se requiere configuración en Cloudflare Zero Trust.
