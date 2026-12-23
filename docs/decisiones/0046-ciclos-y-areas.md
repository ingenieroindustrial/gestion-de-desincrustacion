# 0046 · Programación por ciclos de 45 días y una sola lista de áreas

- **Estado:** aceptada (23/12/2026). Reemplaza los ADR 0027, 0033 y 0044. Ajusta los ADR 0010, 0019, 0020, 0024, 0031, 0036, 0041 y 0042
- **Origen:** pedido de Andrés: habitaciones y equipos se manejan juntos como **área**, se programa cada mes y medio, el equipo hace cualquier área cualquier día y la meta es de 11 desincrustaciones al día

## Decisión
1. **Todo es un área.** La app deja de separar habitaciones y equipos: hay una lista, un inventario y los mismos filtros (piso, servicio y búsqueda). El tipo de área se conserva como dato, porque define los puntos de luminometría y qué equipos se pueden agregar a una ronda. En el código sigue siendo `asset`.
2. **Ciclo común por sede.** Todas las áreas abren y cierran juntas. El Líder abre el ciclo con un botón; la app propone 45 días seguidos y las fechas se pueden cambiar. Entran todas las áreas activas, menos las marcadas «Solo a mano» en el inventario. El ciclo siguiente se abre cuando el anterior cierra o termina.
3. **Sin fecha por día.** Las órdenes del ciclo tienen como fecha límite el cierre. En Seguimiento aparecen de la que lleva más tiempo sin visita a la más reciente, y se marcan el día en que se hacen, también sin señal o con una fecha anterior.
4. **Meta diaria de 11.** Seguimiento, Programación y Dashboard muestran lo realizado hoy, el avance del ciclo y si el ritmo alcanza. El ritmo cuenta días hábiles sin festivos. La meta no bloquea nada. La meta y los días del ciclo se cambian en Configuración.
5. **Vencidas.** Un área del ciclo solo vence si el ciclo cierra sin realizarla. Al abrir el siguiente pasa a él, va primero en la lista y cuenta como no realizada en el anterior.
6. **Órdenes puntuales.** Alta, aislamiento, brote o solicitud siguen teniendo su propia fecha y van arriba en Seguimiento. No son parte del ciclo.
7. **Indicadores.** Una orden cuenta en el día en que se realizó; si no se hizo, en su fecha límite. Mientras el ciclo está abierto, lo pendiente no baja el cumplimiento. La cobertura es la del ciclo.
8. **Ronda, firmas e informe no cambian:** una hoja por fecha de realización y área, con los equipos que el catálogo ubica en ella. Solo cambian los textos.

## Lo que se retira
- Calendario del mes, propuesta automática por día, máximo de 10 horas y nivelación.
- Parámetros de semana, día, grupo y frecuencia. Quedan «Solo a mano» y la duración, que sugiere las horas de la ronda.
- Importar desde Excel una programación con fechas, y exportar a calendario `.ics`.

## Datos existentes
- El histórico de visitas se conserva y ordena el primer ciclo.
- Las órdenes creadas antes de este cambio no pertenecen a un ciclo. Se siguen viendo, marcando e informando como puntuales.
- La migración 0011 no borra órdenes, visitas ni rondas. Solo vacía y recalcula `kpi_daily`, la tabla de indicadores que sale de ellas.

## Consecuencias
- Deshacer la apertura de un ciclo cancela lo pendiente sin borrar y devuelve al ciclo anterior lo que había pasado (ADR 0020).
- Con 227 áreas y 32 días hábiles, un ciclo exige unas 8 al día. Con 11 al día se termina en 21 días hábiles.
- Cada equipo biomédico cuenta como un área propia para la meta.
