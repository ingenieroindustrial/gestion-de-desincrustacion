# 0015 · Ingreso propio sobre WebCrypto en lugar de Better Auth

- **Estado:** aceptada (16/12/2026). Reemplaza la parte de librería de la ADR 0002; el resto de la 0002 sigue vigente
- **Origen:** Andrés eligió "Ingreso propio con WebCrypto" en la tarjeta de decisión del 16/12/2026

## Contexto
La ADR 0002 planteaba Better Auth sobre D1. Al implementarlo en el plan gratuito de Workers (ADR 0007 y 0014) aparecieron tres choques:
1. Better Auth cifra con scrypt en JavaScript, que tarda mucho más que los 10 ms de CPU por solicitud del plan gratuito. Había que reemplazar su cifrado de todos modos.
2. Su modelo de usuario exige correo único y fechas como `Date`. Nuestro modelo usa usuario sin correo obligatorio y fechas ISO en texto. Habría que inventar correos o duplicar la tabla de usuarios.
3. Su plugin de administración maneja un rol por usuario. La especificación pide varios roles con alcance por sede o servicio (§2), así que su modelo de roles no se usaría.

Sin correo, sin MFA y sin proveedores externos, la librería aportaba solo sesiones y formularios.

## Decisión
Autenticación propia en `src/worker/auth/`, solo con primitivas estándar del runtime:
- **Contraseñas y PIN:** PBKDF2-SHA256 de WebCrypto con sal aleatoria de 16 bytes. Las iteraciones se guardan en cada hash y se configuran con `AUTH_PBKDF2_ITERATIONS` (100 000 por defecto). Al ingresar, los hashes con menos iteraciones se recalculan.
- **Sesiones en D1** (`sessions`): el token de 32 bytes va en la cookie `__Host-sesion` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`). En la base solo se guarda su SHA-256. Hay vencimiento total e inactividad, y `last_seen_at` se actualiza como máximo cada 5 minutos para cuidar las escrituras.
- **CSRF:** cookie `SameSite=Strict`, verificación de `Origin` (`hono/csrf`) y escrituras solo en JSON.
- **Bloqueo** temporal tras N intentos fallidos. Mismo mensaje y tiempo de respuesta si el usuario no existe.
- **Cambio de contraseña** obligatorio si `auth.force_password_change` está activo. Al cambiarla o restablecerla se cierran las demás sesiones.
- **Administración** (`/api/v1/admin/users`), solo para Administrador: crear con usuario y contraseña generados (la contraseña se muestra una vez), cambiar usuario, restablecer contraseña, desactivar, desbloquear y asignar roles con alcance. El Administrador no puede desactivarse ni quitarse su propio rol.
- **Todo valor es configurable** en `settings` y la semilla lo marca como ejemplo: duración de sesión (12 h), inactividad (120 min), intentos (5), bloqueo (15 min) y longitud mínima (10).

## Consecuencias y riesgo aceptado
- El código de autenticación es nuestro. Por eso se limita a primitivas del runtime y lleva pruebas de integración por cada regla. Se revisa con OWASP ASVS en la Fase 5.
- **CPU:** 100 000 iteraciones tardan unos 22 ms en el contenedor de desarrollo. En el borde de Cloudflare suele ser menos, pero puede superar los 10 ms del plan gratuito en el ingreso, que es poco frecuente. Se mide en la preview con la observabilidad del Worker. Si falla, se bajan las iteraciones con `AUTH_PBKDF2_ITERATIONS` sin invalidar contraseñas. OWASP recomienda 600 000 para PBKDF2-SHA256: quedarse por debajo es un riesgo aceptado del plan gratuito, mitigado por el bloqueo de intentos y porque los hashes solo serían atacables si se filtra la base.
- No hay limitación de tasa por IP en esta fase. El bloqueo es por cuenta.
