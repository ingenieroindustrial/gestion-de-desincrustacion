# 0014 · Adaptaciones al plan gratuito de Cloudflare Workers

- **Estado:** propuesta (16/12/2026), pendiente de visto bueno de Andrés
- **Origen:** ADR 0007 (sin dominio, solo plan Workers Free)

## Contexto
La especificación (§6.2, §4.8, §4.9, §6.5) asume plan Workers Paid y dominio en Cloudflare. Límites del plan Free consultados en la documentación oficial (diciembre de 2026):

| Recurso | Límite Free | Lo que asumía la especificación |
|---|---|---|
| Workers | 100.000 solicitudes/día; **10 ms de CPU por solicitud y por cron**; 5 Cron Triggers por cuenta | 30 s – 15 min de CPU |
| D1 | 5 M filas leídas/día, 100.000 escritas/día, 5 GB en total, 10 bases; **Time Travel de 7 días** (las consultas fallan al pasar el límite diario) | Time Travel de 30 días |
| Queues | 10.000 operaciones/día (~3.300 mensajes), retención de 24 h | Retención configurable |
| Browser Run (PDF) | **10 minutos de navegador al día**, 3 navegadores simultáneos, 60 s por sesión | Sin límite práctico |
| Email Service | Requiere un dominio en el DNS de Cloudflare | Correo de notificaciones |
| R2 | 10 GB de almacenamiento gratis; lo que exceda se cobra aparte (requiere medio de pago) | Sin límite |
| Archivos estáticos | Gratis e ilimitados | — |

Con el volumen del ADR 0008 (1.500 OD/mes) las solicitudes, las filas de D1 y las colas sobran. Los puntos críticos son la CPU, los PDF, el correo, el respaldo y el almacenamiento de fotos.

## Decisión
1. **CPU de 10 ms:** todo trabajo pesado se parte en mensajes pequeños de Queues (agregados, importaciones, exportaciones) y la API evita cálculos sobre datos crudos. Cada PR mide el tiempo de CPU de sus endpoints en la CI.
2. **Contraseñas:** el hash de contraseñas usa PBKDF2 nativo de WebCrypto (más barato que el scrypt en JavaScript que trae Better Auth por defecto). Se mide en el PR de autenticación; si no cabe, se avisa antes de bajar parámetros de seguridad.
3. **Excel, CSV, ICS y paquetes ZIP:** se generan en el navegador del usuario (como ya preveía §6.2 para las descargas interactivas).
4. **PDF (actas e informe mensual):** las actas usan Browser Run dentro de la cuota (~50 actas/día caben en 10 min). El informe mensual y las vistas de impresión de programación se generan con la hoja de estilos de impresión del navegador. Si se agota la cuota, el acta queda en cola y se genera al día siguiente; la entrega y su hash no dependen del PDF.
5. **Correo:** desactivado. Las notificaciones y el resumen diario van al **centro de notificaciones de la app**. Se evalúa notificaciones push del navegador (Web Push) en la Fase 4.
6. **Respaldo:** además de Time Travel (7 días), una tarea programada de GitHub Actions exporta D1 cada noche y la guarda cifrada en R2 (corre fuera del Worker, sin límite de 10 ms).
7. **Fotos en R2:** compresión fuerte en el cliente (WebP, ~1.280 px, ~100 KB). Con 1.500 OD/mes y unas 4 fotos por OD son ~0,6 GB/mes: los 10 GB gratis alcanzan para ~16 meses. Las fotos obligatorias son configurables. Antes de llegar al límite hay que decidir entre pagar R2 (~0,015 USD/GB-mes) o una política de retención de fotos.
8. **Tiempo real (Fase 6):** los Durable Objects están en el plan Free, así que se mantiene la opción.
9. Las URLs `workers.dev` y de preview son públicas: quedan detrás del inicio de sesión propio (ADR 0002) y las previews solo tienen datos ficticios.

## Consecuencias
- Si la clínica pasa al plan Workers Paid (5 USD/mes), los puntos 1, 4 y 5 (con dominio) se simplifican sin cambiar la arquitectura.
- Los límites diarios de D1 son duros: un error de programación que haga escaneos completos puede bloquear la app hasta medianoche UTC. Se exigen índices y se vigila `rows_read` en las pruebas de integración.
