# 0018 · Los equipos de una habitación se registran en la OD de la habitación

- **Estado:** aceptada (16/12/2026)
- **Origen:** formato actual «Ronda actividades desincrustación». Andrés eligió «Dentro de la OD de la habitación» en la tarjeta de decisión del 16/12/2026 y aprobó el plan de la Fase 1, que incluye la lectura del punto 3

## Contexto
El formato en papel recorre cada habitación y, dentro de ella, anota por equipo el estado físico, el estado funcional, el número de reporte de mantenimiento y las observaciones. La especificación (§7) trata cada equipo como un activo con sus propias OD, lo que obligaría a abrir varias órdenes para una sola visita.

## Decisión
- Cada equipo puede tener una **habitación de ubicación** (`assets.room_id`). La ficha de la habitación lista los equipos ubicados en ella.
- La OD de la habitación incluye a esos equipos: por cada uno se registran estado físico, estado funcional, n.º de reporte de mantenimiento y observaciones (captura en la Fase 2).
- La lista de equipos se copia en la OD **cuando empieza la ejecución**, porque los equipos cambian de lugar entre la programación y la visita.
- Los equipos **sin habitación fija** (carro de paro en el pasillo, equipos en depósito o compartidos) conservan su propia OD.
- Las opciones de estado físico y funcional son listas configurables (`settings`), con valores de ejemplo rotulados «EJEMPLO — validar con el Comité de Infecciones».

## Consecuencias
- Una visita a una habitación es una sola OD, como en la ronda actual.
- La programación masiva de equipos debe excluir los que tienen habitación, para no duplicar trabajo; la previsualización lo advierte.
- La hoja de vida de un equipo debe leer también las OD de las habitaciones donde estuvo.
