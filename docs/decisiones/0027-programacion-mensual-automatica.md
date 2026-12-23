# 0027 · Programación mensual automática

- **Estado:** aceptada (22/12/2026). **Reemplazada por el ADR 0046**. Reemplaza el asistente de plan masivo de §4.2. Ajusta los ADR 0009, 0010, 0019, 0020 y 0021
- **Origen:** pedido de Andrés: «basémonos en programaciones mensuales teniendo en cuenta el histórico que te compartí, permite generar programaciones automáticas»

## Contexto
El plan masivo pedía recurrencias, ventanas horarias y reparto entre cuadrillas. En la práctica el mismo equipo visita todas las habitaciones y todos los equipos una vez al mes.

## Decisión
1. **Programación** muestra un mes por sede, con dos vistas separadas: **Habitaciones** y **Equipos**. Cada fila trae el servicio y la fecha programada; también hay calendario.
2. **Generar programación** propone una visita al mes para cada habitación y equipo activos. El orden es: vencidas del mes anterior, sin visita registrada, visita más antigua. Los minutos se reparten entre los días hábiles (lunes a viernes, sin festivos) y se agrupa por piso cuando se puede.
3. La propuesta la calcula el navegador con un módulo puro (`src/shared/scheduling/monthly.ts`). La persona cambia o quita fechas y confirma. El servidor valida cada fecha y guarda por tramos (ADR 0019).
4. Al confirmar un mes, las órdenes vencidas de meses anteriores de esos activos quedan canceladas con motivo `carried_over` y su visita pasa al mes nuevo. Para los indicadores siguen contando como no realizadas a tiempo.
5. El histórico anterior a la aplicación vive en `visit_history` (activo y fecha, sin luminometría). Solo sirve para saber cuándo fue la última visita. No se versiona en el repositorio.
6. Se retiran el asistente de plan masivo, el calendario por día y semana, la línea de tiempo por cuadrilla y los filtros guardados. Siguen la orden puntual, la importación desde Excel, la exportación y el historial de lotes con **Deshacer**.
7. Un equipo ubicado dentro de una habitación sigue yendo en la visita de esa habitación (ADR 0018) y aparece como equipo revisado en su ronda. Los demás equipos tienen su propia visita mensual.

## Consecuencias
- La frecuencia mensual es una decisión operativa de la clínica, no una regla clínica de la aplicación.
- Si el mes no alcanza, lo que no se realizó sigue como vencido y encabeza el mes siguiente.
