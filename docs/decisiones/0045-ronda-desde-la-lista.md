# ADR 0045: La ronda se llena desde la lista y se firma por habitación

- **Estado:** Aceptado (pedido de Andrés, diciembre de 2026)
- **Ajusta:** ADR 0029 y 0031

## Contexto

Para registrar una visita había que abrir su ronda, y se firmaba una por una o en una hoja por servicio.

## Decisión

1. **«Llenar aquí» en la lista de Ronda.** La fila se despliega con el estado físico y funcional de cada equipo, la luminometría y la pregunta de las baterías, que es obligatoria para firmar. La fecha, las horas y la ubicación se proponen solas, como en la ronda completa.
2. **Es la misma ronda.** La lista y la ronda completa usan el mismo borrador, el mismo guardado y la misma cola sin señal (`useRoundEditor`). No hay datos duplicados.
3. **Una hoja por fecha de realización y habitación.** Reemplaza la hoja por servicio del ADR 0031, que quedaba muy cargada (pedido de Andrés). La hoja incluye los equipos que el catálogo ubica en la habitación. Un equipo sin habitación tiene su propia hoja.
4. **Una firma por persona y hoja.** Vale para todas las visitas de la hoja. Cada ronda conserva la huella de su propio contenido, así que lo firmado antes por servicio sigue valiendo.
5. **«Por firmar» en el informe** reúne las hojas a las que les falta alguna firma, y se llega desde la pestaña «Por firmar» de Ronda.
6. **Cada hoja es de un solo día y solo trae lo marcado como realizado en esa fecha** (aclaración de Andrés). Un avance guardado de una visita pendiente no sale en el informe. El formato en papel tiene una sola fecha, y juntar varios días haría firmar visitas en una fecha que no es la suya.
7. **Colores de estado en toda la app:** naranja pendiente, rojo vencida y verde realizada, siempre con icono y texto.
