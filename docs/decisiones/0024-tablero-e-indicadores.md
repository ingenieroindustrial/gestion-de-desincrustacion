# 0024 · Tablero, indicadores, informes y notificaciones

- **Estado:** aceptada (17/12/2026). Ajusta §4.7, §4.8, §6.4 y §7
- **Origen:** plan de la Fase 4 aprobado por Andrés («Aprobar sin Web Push», 17/12/2026)

## Contexto
La especificación pide indicadores diarios precalculados, un tablero con profundización, sala de situación, informes, exportaciones y notificaciones. El plan Workers Free (ADR 0014) limita la CPU a 10 ms por solicitud y a 5 cron por cuenta, y no ofrece correo. D1 no acepta un `SELECT` compuesto largo ni funciones de agregación dentro de subconsultas correlacionadas, y `meta.changes` cuenta también las filas que escriben los disparadores.

## Decisión
1. **Agregados diarios por marcas.** Disparadores de SQLite en `work_orders`, `atp_readings`, `equipment_checks` y `nonconformity_acceptances` marcan en `kpi_dirty` el par (día, servicio) afectado. Un trabajo reclama hasta N marcas, borra y recalcula sus filas de `kpi_daily` en **una sola consulta** (`json_each` con un `CASE` por indicador, en lugar de un `UNION ALL`) y libera las marcas. Las OD en preparación (`staged = 1`) y las canceladas por «Lote deshecho» no cuentan.
2. **Un solo cron** cada 15 minutos (`*/15 * * * *`) procesa hasta 60 marcas y genera las notificaciones. Como las previews no corren cron, **el tablero procesa hasta 20 marcas pendientes** antes de responder y dice qué tan frescos están los datos.
3. **Indicadores de §4.7** con meta, variación frente al periodo anterior y tendencia semanal. Las metas son configurables por el Administrador; las sembradas se rotulan «EJEMPLO — validar con el Comité de Infecciones». Las OD del día en curso cuentan aunque el día no haya terminado.
4. **Tiempo de ejecución no medible.** La ejecución se registra con una sola hora, así que el tablero mide el **tiempo de ciclo** desde el registro de la ejecución hasta el cierre (mediana y p90). Si más adelante se registra inicio y fin, se agrega el indicador.
5. **«Equipos no aptos» reemplaza «Biomédica pendientes»** del tablero original: con el ADR 0022 Biomédica registra en campo y no hay bandeja de verificación.
6. **Visuales sin tortas ni doble eje:** gráfico p semanal, mapa de calor, Pareto de novedades en tabla con corte del 80 %, puntos críticos, distribución RLU en escala logarítmica con las bandas vigentes, y **plano esquemático** por piso y servicio (no un plano arquitectónico). El estado se comunica con icono y texto, no solo con color.
7. **Sala de situación** en modo noche, con rotación cada 20 s, pausa y pantalla completa. Se actualiza cada 60 s.
8. **Informe mensual con hoja de estilos de impresión** (A4) en lugar de un PDF del servidor: no gasta la cuota diaria de Browser Run (ADR 0014). Coordinación y Calidad registran las acciones de mejora, que quedan en la bitácora.
9. **Exportaciones en el navegador:** lecturas ATP en Excel o CSV (la API entrega páginas de 2.000 filas) y actas en ZIP (hasta 500). El Worker no arma archivos grandes.
10. **Notificaciones solo dentro de la app, sin Web Push** (decisión de Andrés): campana con contador, centro de notificaciones y preferencias por usuario y tipo. El cron genera avisos de asignación, próximas a vencer, vencidas, ATP no conforme, escalamiento, equipo no apto, firma pendiente, solicitudes nuevas e insumos por vencer, más un **resumen diario** a la hora configurada (06:30 por defecto). No hay correo (ADR 0014).
11. **Configuración por el Administrador:** parámetros versionados (con historial y control de versión), metas de indicadores y bandas ATP. Ningún umbral clínico queda fijo en el código.
12. **Conteos con `RETURNING`:** donde una respuesta informa cuántas filas cambió (por ejemplo, deshacer un lote), se cuentan las filas devueltas y no `meta.changes`, que incluye las escrituras de los disparadores.

## Consecuencias
- Tablas nuevas: `kpi_dirty`, `notifications`, `notification_preferences` y `report_notes`; índice `work_orders_date_idx`. La migración 0007 recalcula `kpi_daily` completo.
- Rutas nuevas: `/tablero/detalle`, `/tablero/sala`, `/ordenes/{id}`, `/admin/configuracion`, `/informes` y `/notificaciones`.
- E2E: `npm run e2e` corre también los flujos 1 (plan masivo y deshacer lote), 5 (no apto y reverificación), 7 (Excel) y la profundización del tablero.
- Si el volumen crece y una corrida no alcanza, se sube el límite de marcas por corrida o se pasa a Queues sin cambiar el modelo.
