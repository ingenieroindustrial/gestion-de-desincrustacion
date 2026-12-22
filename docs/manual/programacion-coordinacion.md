# Programación y órdenes · Coordinación de desincrustación

## Programar el mes
![Programación mensual](img/prog-1440.webp)

1. Abra **Programación** y elija la sede y el mes.
2. Elija **Habitaciones** o **Equipos**. La lista y el calendario muestran el servicio, la última visita y la fecha programada.
3. **Generar programación** propone una visita para cada habitación y cada equipo. Primero van las vencidas y después lo que lleva más tiempo sin visita. Usa solo días hábiles, sin festivos. Si el mes ya tiene órdenes, el botón dice **Programar lo que falta**.
4. Ajuste lo que quiera: toque una fila para cambiar su fecha o quitarla de la propuesta.
5. **Confirmar programación.** Hasta ese momento no se guarda nada.

Lo que quedó vencido del mes anterior pasa al mes nuevo con prioridad (ADR 0027).

Para cambiar una fecha ya confirmada, toque la fila o arrastre la visita en el calendario.

## Historial de programaciones
Cada programación, importación o cambio en bloque queda como un lote. **Deshacer** cancela las órdenes que siguen pendientes y no borra nada. Un lote se deshace una sola vez (ADR 0020).

## Excel y calendario
- **Importar programación:** descargue la plantilla, llénela y cárguela.
- **Exportar programación:** Excel, CSV, calendario `.ics` o impresión en lista, calendario u hojas de recorrido.

## Órdenes
![Órdenes](img/ordenes-1440.webp)

**Órdenes** lista todo lo programado, con filtros por texto, estado, sede, servicio, fechas y habitaciones o equipos.
- **Nueva orden** crea una visita puntual fuera de la programación mensual.
- Seleccione varias pendientes para **reprogramarlas** o **cancelarlas** en bloque.
- El código abre el detalle: avance, luminometría, visitas anteriores y bitácora.

Coordinación también puede marcar visitas en [Seguimiento Biomédica](campo-biomedica.md) y llenar o firmar [rondas](ronda-e-informe.md).
