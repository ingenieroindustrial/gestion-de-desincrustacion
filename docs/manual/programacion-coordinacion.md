# Programación y órdenes · Coordinación de desincrustación

## Programar el mes
![Programación mensual](img/prog-1440.webp)

1. Abra **Programación** y elija la sede y el mes. El filtro **Sede** está en todas las pestañas con visitas, habitaciones o equipos.
2. Elija **Ambos**, **Habitaciones** o **Equipos**. La lista y el calendario muestran el servicio, la última visita y la fecha programada.
3. **Generar programación** propone una visita para cada habitación y cada equipo que toque ese mes. Primero van las vencidas y después lo que lleva más tiempo sin visita. Usa solo días hábiles, sin festivos. Si el mes ya tiene órdenes, el botón dice **Programar lo que falta**.
4. Ajuste lo que quiera. **Agregar** suma una habitación o un equipo con una fecha automática, aunque no le tocara ese mes. **Quitar** lo saca de la propuesta. Toque la fila para cambiar la fecha.
5. **Confirmar programación.** Hasta ese momento no se guarda nada.

Lo que quedó vencido del mes anterior pasa al mes nuevo con prioridad (ADR 0027).

**Quitar** también sirve después de confirmar: pide el motivo, cancela la orden y lo deja en la bitácora. Para que algo no entre nunca solo, cámbielo en su inventario.

Para cambiar una fecha ya confirmada, toque la fila o arrastre la visita en el calendario.

## Inventario de habitaciones e inventario de equipos
![Inventario](img/inventario-1440.webp)

La programación sale de estos dos inventarios, que se abren desde **Programación** (ADR 0036). Allí puede **agregar**, **editar** o **quitar** una habitación o un equipo. Quitar no borra: conserva la historia, y el Administrador lo puede restaurar en Catálogo. Las órdenes pendientes siguen vigentes.

En **Parámetros** de cada uno usted define cómo entra al generar el mes:
- **Incluir** o **Solo a mano**.
- **Frecuencia:** cada mes o cada 2, 3, 4, 6 o 12 meses desde la última visita.
- **Semana y día preferidos.**
- **Grupo:** escriba el mismo nombre en las habitaciones y los equipos que deben ir el mismo día.
- **Duración**, si es distinta a la de su tipo.

Para cambiar varios a la vez, márquelos y elija **Cambiar parámetros**. Rigen desde la siguiente vez que genere la programación.

## Historial de programaciones
Cada programación, importación o cambio en bloque queda como un lote. **Deshacer** cancela las órdenes que siguen pendientes y no borra nada. Un lote se deshace una sola vez (ADR 0020).

## Excel y calendario
- **Importar programación:** descargue la plantilla, llénela y cárguela.
- **Exportar programación:** Excel, CSV, calendario `.ics` o impresión en lista, calendario u hojas de recorrido.

## Órdenes
![Órdenes](img/ordenes-1440.webp)

Solo la ve el Administrador (ADR 0038). **Órdenes** lista todo lo programado, con filtros por texto, estado, sede, servicio, fechas y habitaciones o equipos.
- **Nueva orden**, en Programación, crea una visita puntual fuera de la programación mensual.
- Seleccione varias pendientes para **reprogramarlas** o **cancelarlas** en bloque.
- El código abre el detalle: avance, luminometría, visitas anteriores y bitácora.

Coordinación también puede marcar visitas en [Seguimiento Biomédica](campo-biomedica.md) y llenar o firmar [rondas](ronda-e-informe.md).
