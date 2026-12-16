# 0020 · Qué hace «deshacer lote»

- **Estado:** aceptada (16/12/2026). Precisa §4.2
- **Origen:** plan de la Fase 1, punto 2, aprobado por Andrés el 16/12/2026

## Contexto
§4.2 permite deshacer un lote completo, pero los registros operativos nunca se borran (§4.10) y algunas OD del lote pueden haber empezado ya.

## Decisión
- Deshacer un lote de **plan o importación** pasa a CANCELADA, con el motivo «Lote deshecho», todas sus OD que siguen en PROGRAMADA o ASIGNADA. Ninguna se borra.
- Las OD en cualquier otro estado se conservan; la pantalla y la respuesta de la API dicen cuáles y por qué.
- Las OD canceladas por deshacer un lote **no cuentan en los indicadores** (ni como programadas ni como canceladas).
- Deshacer una **acción masiva** (mover, reasignar o cambiar la ventana) restaura los valores anteriores de las OD que aún no empezaron. Una cancelación masiva no se deshace, porque CANCELADA es un estado final.
- Un lote solo se deshace una vez; queda registrado quién y cuándo en el lote y en la bitácora.

## Consecuencias
- El historial de cada activo conserva la traza de lo que se programó y se deshizo.
- Los indicadores filtran `cancel_reason = 'batch_undone'`.
