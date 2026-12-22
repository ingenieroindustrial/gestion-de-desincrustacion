# 0044 · Máximo de 10 horas de actividades por día

- **Estado:** aceptada (22/12/2026). Ajusta los ADR 0027 y 0033
- **Origen:** pedido de Andrés: la suma de todas las actividades del día no pasa de 10 horas

## Decisión
1. **Cada día suma máximo 10 horas** por sede, con habitaciones y equipos juntos. Es la jornada de 7:00 a 17:00 y se cuenta la duración propia de cada activo o, si no tiene, la de su tipo.
2. **La propuesta nunca se pasa.** Si el día o la semana preferidos están llenos, usa otro día. Un grupo no se separa. Lo que no cabe queda por fuera y la pantalla dice cuál es.
3. **El tope vale también a mano:** al confirmar, crear una orden, cambiar la fecha, mover en bloque e importar.
4. **Lo urgente no espera:** las órdenes que no son programadas (alta, aislamiento, brote, solicitud) se crean aunque el día esté lleno, y suman a su carga.
5. Si un día queda por encima, por una urgencia o por un cambio de duración, Programación lo avisa.

## Capacidad
Las 227 habitaciones y equipos de Kennedy suman unas 159 horas al mes. Enero de 2027 tiene 19 días hábiles, es decir 190 horas.
