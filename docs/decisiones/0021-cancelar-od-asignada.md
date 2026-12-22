# 0021 · Cancelar una OD asignada

- **Estado:** aceptada (16/12/2026). Ajusta la máquina de estados de §3. **Reemplazada por el ADR 0028**
- **Origen:** plan de la Fase 1, punto 5, aprobado por Andrés el 16/12/2026

## Contexto
§3 solo permite PROGRAMADA → CANCELADA. La programación masiva reparte las OD por cuadrilla, así que nacen ASIGNADAS; para cancelarlas el Coordinador tendría que quitar antes la asignación, una por una.

## Decisión
- Se agrega la transición **ASIGNADA → CANCELADA**, con motivo obligatorio, igual que desde PROGRAMADA.
- Se agrega el evento **reasignar**: cambia la cuadrilla o el operario de una OD ASIGNADA sin cambiar su estado. Queda en la bitácora con el antes y el después.
- Una OD creada con cuadrilla u operario nace ASIGNADA; la bitácora registra la creación y la asignación.

## Consecuencias
- La cancelación masiva funciona sobre OD programadas y asignadas.
- Una OD EN_EJECUCION o en un estado posterior sigue sin poder cancelarse.
