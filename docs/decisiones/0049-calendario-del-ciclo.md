# 0049 · Calendario del ciclo en Programación y Seguimiento

- **Estado:** aceptada (28/12/2026). Ajusta el ADR 0046, que había retirado el calendario del mes
- **Origen:** pedido de Andrés: «Me gustaba el calendario que manejábamos en las versiones anteriores, impleméntalo en Programación bajo las condiciones que manejamos actualmente y en Seguimiento algo parecido que permita conocer a la perfección el estado del ciclo»

## Decisión
1. **Vuelve la vista, no las reglas anteriores.** El calendario no le asigna un día a ningún área, no se arrastra y no bloquea nada. Las áreas del ciclo se siguen haciendo cualquier día (ADR 0046).
2. **Programación** abre en **Calendario**: todos los días del ciclo seguidos, semana por semana y sin separarlos por mes (ajuste pedido por Andrés el mismo día). Cada día trae lo realizado frente a la meta y las primeras áreas; al tocarlo salen todas, con su ronda. La lista anterior queda en **Lista de áreas**. Desde hoy en adelante, un día permite crear una orden puntual con esa fecha.
3. **Seguimiento** suma la vista **Calendario**: el ciclo completo semana por semana, la comparación con lo esperado, el promedio, la fecha estimada de terminación y el avance de cada servicio. Un servicio lleva a sus pendientes. La pantalla sigue abriendo en Pendientes, porque marcar es la tarea diaria.
4. **Previstas.** Los días hábiles que faltan muestran cuántas áreas harían falta para terminar a tiempo, con el mismo ritmo del resumen. Es una cantidad, no una asignación.
5. **Lo esperado** reparte las áreas del ciclo por igual entre los días hábiles, sin contar hoy. **El promedio** divide lo realizado del ciclo entre los días hábiles transcurridos; hoy cuenta cuando ya se hizo algo.
6. Lo realizado de cada día incluye las órdenes puntuales, igual que la meta. La meta de los días pasados es la vigente.
7. **Inicio y cierre** llenan toda la casilla de azul, con bandera y texto, en ambos calendarios (pedido de Andrés, 29/12/2026).

## Consecuencias
- `GET /cycles/calendar` entrega todo en una consulta y queda guardado en el dispositivo para verlo sin señal. Lo marcado sin señal aparece en el calendario cuando se envía.
- El cálculo está en `src/shared/scheduling/calendar.ts`. No hay migraciones.
