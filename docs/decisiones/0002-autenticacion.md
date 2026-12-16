# 0002 · Autenticación propia sobre D1 (sin Cloudflare Access por ahora)

- **Estado:** aceptada (16/12/2026). Reemplaza la versión inicial basada en Cloudflare Access
- **Origen:** pregunta 2 de §14 (Microsoft 365, dominio `clinicamedical.com.co`) e indicación de Andrés: "por ahora no toques nada de Zero Trust"

## Contexto
§6.3 recomienda Cloudflare Access (opción A), pero Access forma parte de Cloudflare Zero Trust y Andrés pidió no tocarlo por ahora. §6.3 prevé la opción B: autenticación propia sobre D1.

## Decisión
- **Opción B de §6.3:** autenticación propia en el Worker con **Better Auth** sobre D1 (adaptador Drizzle).
- Inicio de sesión con correo y contraseña, solo para cuentas `@clinicamedical.com.co` creadas por un Administrador (sin registro abierto).
- **Segundo factor TOTP obligatorio** para Administrador, Calidad / Epidemiología y Coordinación; opcional para los demás roles.
- Sesiones en cookie `HttpOnly`, `Secure` y `SameSite=Lax`; la sesión del operario dura un turno; bloqueo rápido de pantalla en tablets compartidas.
- Limitación de tasa y bloqueo temporal tras intentos fallidos; contraseñas con hash que provee la librería.
- PIN personal de 6 dígitos (PBKDF2 con WebCrypto) para firmar, igual que en §6.3.
- La capa de autenticación queda detrás de una interfaz (`src/worker/auth/`) para poder añadir después **"Iniciar sesión con Microsoft"** (Entra ID, mediante OIDC) o volver a Cloudflare Access sin tocar el resto de la app. Ambas requieren que TI registre una aplicación en Entra ID.
- `/verificar/{código}` sigue siendo la única ruta pública sin sesión.

## Consecuencias
- No se requiere configuración en Cloudflare Zero Trust.
- La app asume la responsabilidad de contraseñas, recuperación de cuenta (enlace por correo cuando el correo esté activo; mientras tanto, restablecimiento por un Administrador) y TOTP: entra en la revisión de seguridad de la Fase 5 (OWASP ASVS nivel 2).
- Las URLs de preview quedan detrás del inicio de sesión propio y solo con datos semilla ficticios.
