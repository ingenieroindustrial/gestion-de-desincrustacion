# Guía de salida a producción

La Fase 5 cerró en staging (decisión de Andrés, 18/12/2026). Esta guía es para el día en que se decida usar la aplicación en producción.

## Antes
1. **Contenido validado:** bandas ATP, frecuencias, metas, motivos y estados de equipo aprobados por el Comité de Infecciones, y texto de la política de firma revisado por jurídica.
2. **Cuenta de Cloudflare:** el plan gratuito alcanza para dos sedes y 1.500 OD al mes (ADR 0014). Revisa los límites de D1 en el panel antes de abrir.
3. **GitHub:** el entorno `production` exige aprobación manual y tiene los secretos `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`.
4. **Simulacro de restauración** (abajo) hecho al menos una vez con un respaldo de staging.

## Primer despliegue
1. En GitHub crea una **release** con tag `v1.0.0` desde `main`.
2. La acción **Producción** corre pruebas, crea o migra la D1 y el R2 de producción y despliega. Apruébala en **Actions**.
3. Comprueba `https://gestion-desincrustacion.<cuenta>.workers.dev/api/health`.

## Datos con los que abre
En la primera salida, la acción **Producción** copia de staging el catálogo, el histórico de visitas, los parámetros de programación, los ajustes y los usuarios. Cada usuario entra con la misma contraseña que tenía en staging. No pasan las órdenes, las rondas ni la bitácora de prueba (ADR 0043).

La copia ocurre una sola vez. Después cada ambiente es independiente: lo que cambies en staging no llega a producción.

Al abrir:
1. Entra con tu usuario y revisa **Usuarios**.
2. En **Programación**, genera y confirma el primer mes.
3. Imprime y pega las etiquetas QR desde producción.

## Respaldo
- **Time Travel** de D1: restaura la base a cualquier minuto de los últimos 7 días (plan gratuito).
- **Respaldo nocturno** (`backup.yml`): a las 02:00 de Colombia, sin aprobación manual, exporta la D1 de producción a `backups/d1/AAAA/MM/DD.sql.gz` en el R2 privado. Retención indefinida (ADR 0012).

## Simulacro de restauración
Hazlo antes de abrir y luego cada seis meses. Usa siempre una base nueva; nunca restaures encima de producción sin una decisión explícita.

1. Descarga un respaldo desde el panel: **R2 → bucket → backups/d1/…** → **Download**, y descomprímelo (`gunzip`).
2. Crea una base vacía de prueba y carga el archivo con el CLI `cf` (consulta `npx cf d1 --help` y la documentación de D1 vigente; no copies comandos de memoria).
3. Compara conteos con producción: `SELECT count(*) FROM work_orders;`, `atp_readings`, `handover_certificates`, `audit_log`.
4. Anota fecha, archivo, duración y resultado en `docs/manual/simulacros.md`, y borra la base de prueba.

Si hay que volver atrás un error reciente, prefiere **Time Travel** sobre el respaldo nocturno: pierde menos datos.

## Después de abrir
- La acción **Staging** sigue corriendo el humo en cada fusión a `main`. La acción **Producción** corre el mismo humo después de cada release.
- Dependabot abre PR semanales; revísalos antes de cada release.
