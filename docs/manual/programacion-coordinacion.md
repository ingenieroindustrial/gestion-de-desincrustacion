# Programación y seguimiento · Coordinación de desincrustación

## Programación
**Programación** lista las órdenes con filtros por sede, servicio, tipo, estado, cuadrilla y fechas. Guarde una combinación de filtros con **Filtros guardados**.
- **Nueva orden:** una desincrustación puntual para un activo.
- Seleccione varias órdenes para **Asignar**, **Reprogramar** o **Cancelar** en bloque. Solo se seleccionan las que aún no empiezan.
- Una orden asignada se puede cancelar y reasignar (ADR 0021).

## Plan masivo
**Programación → Plan masivo.** Cuatro pasos:
1. **Activos:** sede y activos (por servicio o tipo).
2. **Recurrencia:** cada cuántos días o semanas, o un día del mes, con fecha de inicio y fin. Domingos y festivos se corren al siguiente día hábil.
3. **Reparto:** ventana horaria y cuadrillas. Puede **repartir entre las cuadrillas según su capacidad**.
4. **Previsualización:** órdenes a crear, conflictos, días con sobrecarga y escrituras en la base. Revise el calendario de carga y **Confirmar**.

El plan se guarda en tramos y queda como un **lote**. Mientras se guarda, esas órdenes no aparecen en la operación (ADR 0019).

### Deshacer un lote
**Programación → Lotes → Deshacer lote** cancela las órdenes del lote que aún no empezaron. No borra nada y un lote se deshace una sola vez (ADR 0020).

### Importar o exportar desde Excel
- **Importar programación:** elija la sede, descargue la plantilla, llénela y cárguela. Queda como un lote que se puede deshacer.
- **Exportar programación:** descarga el Excel con las columnas estándar (ADR 0010).

## Calendario y cuadrillas
- **Calendario:** mes por sede. Arrastre una orden a otro día para reprogramarla.
- **Cuadrillas:** línea de tiempo del día por cuadrilla, para ver huecos y sobrecargas.
- **Descargar calendario** genera un archivo `.ics` para Outlook o Google Calendar.

## Solicitudes
**Solicitudes** muestra lo que piden los jefes de servicio.
- **Aprobar y programar:** elija fecha, hora y prioridad y cree la orden.
- **Rechazar:** escriba el motivo; el solicitante lo ve.

## Seguimiento
**Seguimiento** reúne lo que espera una decisión suya:
- **Escaladas:** autorizar un intento adicional o aceptar la no conformidad con justificación (ADR 0022).
- **No ejecutadas:** reprogramar con la fecha sugerida o con otra.
- **Por entregar:** órdenes listas para la entrega, con acceso al acta y a las adendas.

Las frecuencias de los planes son decisión de la clínica. Las que trae la demostración son «EJEMPLO — validar con el Comité de Infecciones» (ADR 0009).
