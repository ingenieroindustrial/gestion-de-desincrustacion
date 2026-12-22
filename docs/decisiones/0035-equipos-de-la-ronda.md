# 0035 · Los equipos de la ronda se eligen, no se escriben

- **Estado:** aceptada (22/12/2026). Ajusta el ADR 0029
- **Origen:** pedido de Andrés: «permite solo agregar equipos ya realizados del mismo día, que no sea libre»

## Decisión
1. **Agregar equipo** muestra una lista con los equipos de la misma sede marcados como realizados en la fecha de la ronda. Primero van los del mismo servicio.
2. El nombre y el serial salen del catálogo y no se editan en la ronda. Se corrigen en Catálogo.
3. Los equipos que el catálogo ubica en la habitación entran solos, porque se revisan en la orden de la habitación (ADR 0018). Si se quitan por error, se pueden volver a agregar.
4. La ronda ya no arrastra los equipos de la visita anterior: esos pudieron hacerse otro día. Las superficies sí se siguen proponiendo.

## Consecuencias
- La lista necesita señal la primera vez; después queda la última copia en el dispositivo.
- El servidor no rechaza una ronda por sus equipos. Una ronda llenada sin conexión puede llegar después de que alguien deshizo la marca de un equipo, y no se debe perder el registro de campo.
- Las rondas guardadas antes conservan los equipos que ya tenían.
