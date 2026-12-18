# Guía de salida a producción

La Fase 5 cerró en staging (decisión de Andrés, 18/12/2026). Esta guía es para el día en que se decida usar la aplicación en producción.

## Antes
1. **Contenido validado:** bandas ATP, frecuencias, metas, motivos y estados de equipo aprobados por el Comité de Infecciones, y texto de la política de firma revisado por jurídica.
2. **Cuenta de Cloudflare:** el plan gratuito alcanza para dos sedes y 1.500 OD al mes (ADR 0014). Revise los límites de D1 y de Browser Run en el panel antes de abrir.
3. **GitHub:** el entorno `production` exige aprobación manual y tiene los secretos `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`.
4. **Simulacro de restauración** (abajo) hecho al menos una vez con un respaldo de staging.

## Primer despliegue
1. En GitHub cree una **release** con tag `v1.0.0` desde `main`.
2. La acción **Producción** corre pruebas, crea o migra la D1 y el R2 de producción y despliega. Apruébela en **Actions**.
3. Compruebe `https://gestion-desincrustacion.<cuenta>.workers.dev/api/health`.

## Administrador inicial
La acción **Usuarios del entorno** hoy acepta solo `staging` y `preview`. Para producción se agrega la opción `production` solo para la acción `administrador` (nunca `datos-ficticios`) en el mismo PR que prepare la salida. La contraseña queda en el bucket R2 privado de producción; bórrela después de usarla.

## Cargar el catálogo
1. Cree en **Catálogo** las sedes, pisos, servicios y tipos de activo.
2. Importe los activos con la plantilla de Excel ([Administración](administracion.md)). El catálogo de Kennedy preparado en la Fase 5 está en los archivos del proyecto, no en el repositorio, porque el repositorio es público.
3. Imprima y pegue las etiquetas QR.
4. Cree los usuarios reales y entregue las contraseñas en persona.

## Respaldo
- **Time Travel** de D1: restaura la base a cualquier minuto de los últimos 7 días (plan gratuito).
- **Respaldo nocturno** (`backup.yml`): a las 02:00 de Colombia exporta la D1 de producción a `backups/d1/AAAA/MM/DD.sql.gz` en el R2 privado. Retención indefinida (ADR 0012).

## Simulacro de restauración
Hágalo antes de abrir y luego cada seis meses. Use siempre una base nueva; nunca restaure encima de producción sin una decisión explícita.

1. Descargue un respaldo desde el panel: **R2 → bucket → backups/d1/…** → **Download**, y descomprímalo (`gunzip`).
2. Cree una base vacía de prueba y cargue el archivo con el CLI `cf` (consulte `npx cf d1 --help` y la documentación de D1 vigente; no copie comandos de memoria).
3. Compare conteos con producción: `SELECT count(*) FROM work_orders;`, `atp_readings`, `handover_certificates`, `audit_log`.
4. Anote fecha, archivo, duración y resultado en `docs/manual/simulacros.md`, y borre la base de prueba.

Si hay que volver atrás un error reciente, prefiera **Time Travel** sobre el respaldo nocturno: pierde menos datos.

## Después de abrir
- La acción **Staging** sigue corriendo el humo en cada fusión a `main`. Para producción, ejecútelo a mano tras cada release: `PREVIEW_URL=<url> npx playwright test -c playwright.smoke.config.ts`.
- Dependabot abre PR semanales; revíselos antes de cada release.
