# 0044 · Máximo de 10 horas de actividades por día

- **Estado:** aceptada (22/12/2026). **Reemplazada por el ADR 0046**. Ajusta los ADR 0027 y 0033
- **Origen:** pedido de Andrés: la suma de todas las actividades del día no pasa de 10 horas

## Decisión
1. **Cada día suma máximo 10 horas** por sede, con habitaciones y equipos juntos. Es la jornada de 7:00 a 17:00 y se cuenta la duración propia de cada activo o, si no tiene, la de su tipo.
2. **La propuesta nunca se pasa.** Si el día o la semana preferidos están llenos, usa otro día. Un grupo no se separa. Lo que no cabe queda por fuera y la pantalla dice cuál es.
3. **El tope vale también a mano:** al confirmar, crear una orden, cambiar la fecha, mover en bloque e importar.
4. **Lo urgente no espera:** las órdenes que no son programadas (alta, aislamiento, brote, solicitud) se crean aunque el día esté lleno, y suman a su carga.
5. Si un día queda por encima, por una urgencia o por un cambio de duración, Programación lo avisa.

6. **Los días quedan parejos.** Después de repartir, la propuesta pasa o intercambia visitas entre los días más y menos cargados hasta que se lleven 30 minutos o menos, o hasta donde lo permita la duración de las visitas. No aplaza lo vencido ni mueve lo que tiene semana, día o grupo, lo que la persona ubicó a mano ni las órdenes ya guardadas.
7. **Programar por partes también nivela:** al programar lo que falta, lo propuesto y sin guardar se vuelve a acomodar junto con lo nuevo.

## Corrección (v1.0.1)
La primera visita de cada día se ubicaba sin revisar el tope. Con el mes casi lleno, cada uso de «Programar lo que falta» sumaba una visita más por día y se podía pasar de 10 horas. Las propuestas sin guardar de versiones anteriores se descartan.

## Capacidad
Las 227 habitaciones y equipos de Kennedy suman unas 159 horas al mes. Enero de 2027 tiene 19 días hábiles, es decir 190 horas.
