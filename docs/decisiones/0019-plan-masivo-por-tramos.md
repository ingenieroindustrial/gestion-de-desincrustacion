# 0019 · Confirmación de un plan masivo por tramos

- **Estado:** aceptada (16/12/2026). Ajusta §4.2 punto 5
- **Origen:** plan de la Fase 1, punto 1, aprobado por Andrés el 16/12/2026

## Contexto
§4.2 pide generar todas las OD de un plan en una sola transacción con un id de lote. En el plan gratuito de Workers (ADR 0014) cada solicitud tiene 10 ms de CPU: validar y armar unas 4.500 OD de un plan trimestral en una sola solicitud no cabe.

## Decisión
- La previsualización se calcula en el navegador con el mismo módulo puro de `src/shared` que usa el servidor.
- Confirmar abre un lote en estado **en preparación** y envía un tramo por mes. El servidor regenera cada tramo desde la regla guardada (no confía en una lista enviada por el cliente), lo valida y lo inserta.
- Las OD de un lote en preparación llevan `staged = 1` y ninguna consulta operativa las muestra.
- El último paso **activa el lote** con una sola instrucción SQL (`staged = 0`), de modo que todas las OD aparecen a la vez. Si un tramo falla, el lote sigue oculto y se puede reintentar o descartar.
- Las importaciones de programación usan los mismos lotes, en tramos de 200 filas.

## Consecuencias
- Para el Coordinador sigue siendo «todo o nada».
- Toda consulta operativa sobre `work_orders` debe filtrar `staged = 0`; hay pruebas de integración que lo verifican.
- Un plan trimestral de 4.500 OD gasta unas 40.000 de las 100.000 escrituras diarias de D1, porque cada fila escribe también sus índices. La previsualización muestra el costo y se bloquea un lote que supere el 50 % del cupo diario (`scheduling.max_batch_write_share`, configurable).
