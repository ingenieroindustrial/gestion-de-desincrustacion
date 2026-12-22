# Programación y órdenes · Líder de desincrustación

## Programar el mes
![Programación mensual](img/prog-1440.webp)

1. Abre **Programación** y elige la sede y el mes. El filtro **Sede** está en todas las pestañas con visitas, habitaciones o equipos.
2. Elige **Ambos**, **Habitaciones** o **Equipos**. La lista y el calendario muestran el servicio, la última visita y la fecha programada.
3. **Generar programación** propone una visita para cada habitación y cada equipo que toque ese mes, **solo de lo que está filtrado** (habitaciones o equipos, servicio y búsqueda). Si algo queda por fuera, un aviso dice cuántas habitaciones o equipos faltan. Primero van las vencidas y después lo que lleva más tiempo sin visita. Usa solo días hábiles, sin festivos. Si el mes ya tiene órdenes, el botón dice **Programar lo que falta**.
   Cada día suma **máximo 10 horas** de actividades. Si algo no cabe en el mes, un aviso dice qué quedó por fuera.
   La carga queda **pareja entre los días**. Si programas por partes (por ejemplo, primero habitaciones y después equipos), lo que aún no has guardado se vuelve a acomodar. No se mueve lo que tú ubicaste a mano ni lo ya confirmado.
4. Ajusta lo que quieras. **Agregar** suma una habitación o un equipo con una fecha automática, aunque no le tocara ese mes. **Quitar** lo saca de la propuesta. Toca la fila para cambiar la fecha.
5. **Confirmar programación.** Hasta ese momento no se guarda nada.

Lo que quedó vencido del mes anterior pasa al mes nuevo con prioridad (ADR 0027).

**Quitar** también sirve después de confirmar: pide el motivo, cancela la orden y lo deja en la bitácora. Para que algo no entre nunca solo, cámbialo en su inventario.

Para cambiar una fecha ya confirmada, toca la fila o arrastra la visita en el calendario.

## Inventario de habitaciones e inventario de equipos
![Inventario](img/inventario-1440.webp)

La programación sale de estos dos inventarios, que se abren desde **Programación** (ADR 0036). Allí puedes **agregar**, **editar** o **quitar** una habitación o un equipo. Quitar no borra: conserva la historia, y el Administrador lo puede restaurar en Catálogo. Las órdenes pendientes siguen vigentes.

En **Parámetros** de cada uno defines cómo entra al generar el mes:
- **Incluir** o **Solo a mano**.
- **Frecuencia:** cada mes o cada 2, 3, 4, 6 o 12 meses desde la última visita.
- **Semana y día preferidos.**
- **Grupo:** escribe el mismo nombre en las habitaciones y los equipos que deben ir el mismo día.
- **Duración**, si es distinta a la de su tipo.

Para cambiar varios a la vez, márcalos y elige **Cambiar parámetros**. Rigen desde la siguiente vez que generes la programación.

## Historial de programaciones
Cada programación, importación o cambio en bloque queda como un lote. **Deshacer** cancela las órdenes que siguen pendientes y no borra nada. Un lote se deshace una sola vez (ADR 0020).

## Excel y calendario
- **Importar programación:** descarga la plantilla, llénala y cárgala.
- **Exportar programación:** Excel, CSV, calendario `.ics` o impresión en lista, calendario u hojas de recorrido.

## Órdenes
![Órdenes](img/ordenes-1440.webp)

Solo la ve el Administrador (ADR 0038). **Órdenes** lista todo lo programado, con filtros por texto, estado, sede, servicio, fechas y habitaciones o equipos.
- **Nueva orden**, en Programación, crea una visita puntual fuera de la programación mensual.
- Selecciona varias pendientes para **reprogramarlas** o **cancelarlas** en bloque.
- El código abre el detalle: avance, luminometría, visitas anteriores y bitácora.

El Líder también puede marcar visitas en [Seguimiento Biomédica](campo-biomedica.md) y llenar o firmar [rondas](ronda-e-informe.md).
