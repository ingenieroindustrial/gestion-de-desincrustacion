# 0025 · Endurecimiento y revisión de seguridad (Fase 5)

- **Estado:** aceptada (18/12/2026). Ajusta §10 y §12 (Fase 5)
- **Origen:** plan de la Fase 5 aprobado por Andrés («Aprobar sin salida a producción», 18/12/2026)

## Contexto
Antes de usar la app con datos reales se revisan las pruebas de punta a punta, la accesibilidad, el rendimiento y la seguridad. La Fase 5 se cierra en staging: la salida a producción queda para cuando Andrés la pida.

## Decisión
1. **Pruebas de punta a punta en dos motores.** Los E2E corren en Chromium (Android) y WebKit (iPhone), cada uno con su D1 recién sembrada. En `cf dev` (http://localhost) WebKit descarta las cookies `Secure`, así que **solo en desarrollo** la cookie de sesión va sin `__Host-` ni `Secure`. Staging, previews y producción no cambian.
2. **Humo contra lo desplegado.** Después de cada preview y de cada despliegue a staging corre un humo de solo lectura y sin credenciales: salud, 401 sin sesión, encabezados de seguridad, ingreso sin errores de consola, verificación con código inventado, service worker activo y LCP del ingreso con 4G y CPU emulados. Los flujos que escriben siguen contra `cf dev` para no gastar las escrituras diarias de la D1 de previews.
3. **Previews enlazadas a su D1 por id.** Con solo el nombre, las previews respondían 500 en toda consulta. Se sigue la guía de Worker Previews.
4. **Presupuesto de rendimiento en la CI:** JS inicial menor de 200 KB y CSS menor de 30 KB, con gzip. Para cumplirlo, Dexie se carga aparte al abrir la base de campo y se quitan de Phosphor los pesos que no se usan.
5. **Zod sin JIT** en el cliente: la CSP no permite `eval` y la prueba de Zod 4 dejaba un error de CSP en cada carga.
6. **Límite de intentos de ingreso por IP** (Rate Limiting de Workers, 20 por minuto y por ubicación). El bloqueo por cuenta (5 intentos, 15 minutos) se mantiene. Este límite frena a quien prueba muchas cuentas distintas desde el mismo equipo. No aplica en `cf dev` (desarrollo y E2E), donde todas las pruebas ingresan desde la misma IP.
7. **Fotos verificadas por su firma.** Además del tipo declarado y el tamaño, el servidor revisa los primeros bytes (JPEG, PNG o WebP) antes de guardar en R2.
8. **Matriz de autorización automática** por rol para cada grupo de la API (`tests/integration/seguridad.test.ts`).
9. **Dependencias:** Dependabot semanal y `npm audit --omit=dev --audit-level=critical` en la CI. Los avisos altos que hoy quedan vienen de `exceljs` (descompresión de ZIP en Node). No aplican porque el Excel se lee y escribe en el navegador, nunca en el Worker. Se revisa de nuevo cuando `exceljs` publique una versión sin ellos.

## Revisado sin cambios
- Contraseñas con PBKDF2 (WebCrypto) y sesiones guardadas como hash (ADR 0015).
- CSRF: cookie `SameSite=Strict`, verificación de `Origin` y escrituras solo en JSON.
- CSP, HSTS, `nosniff`, `Referrer-Policy` y `Permissions-Policy` en la SPA y en la API.
- Código del acta de 60 bits aleatorios: no se puede enumerar. La verificación pública no muestra datos personales (ADR 0023).
- Bitácora solo de inserción y OD cerradas inmutables.

## Consecuencias
- Un cambio que rompa permisos, encabezados, el service worker o el presupuesto de JS falla en la CI antes de llegar a staging.
- El simulacro de restauración del respaldo se documenta en la guía de producción y se ejecuta a mano antes de la salida a producción.
