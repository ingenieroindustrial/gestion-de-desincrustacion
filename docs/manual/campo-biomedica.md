# Registro en campo · Responsable de Biomédica

Guía rápida para el celular (ADR 0022). El operario hace la limpieza física; quien registra en la aplicación es el responsable de Biomédica.

## Instalar en el celular
Abra la aplicación en el navegador del celular y elija «Agregar a la pantalla de inicio». Así abre aunque no haya señal.

## Mi turno
- Muestra las órdenes abiertas de hoy y las vencidas de los últimos 7 días, ordenadas por lo que hay que hacer primero.
- Los contadores dicen cuántas hay **por registrar**, **por medir**, **no aptas** y **por entregar**.
- Para abrir una orden: «Escanear QR» sobre la etiqueta del activo, o escriba el código (por ejemplo `HAB-401`) y «Buscar». Si escanea un equipo que está dentro de una habitación, se abre la orden de la habitación.

## Registrar la ejecución
1. **Confirmar el activo:** escanee el QR. Si la etiqueta no se puede leer, marque la confirmación por código.
2. **Estado de los equipos** (solo habitaciones con equipos): estado físico y funcional de cada uno. Un estado funcional bloqueante (por defecto «No funciona») exige el número de reporte de mantenimiento y deja el equipo fuera de servicio.
3. **Observaciones** (opcional) y «Registrar ejecución».
4. Si no se pudo hacer, use «No se pudo ejecutar»: motivo, detalle y fecha sugerida. Coordinación decide la reprogramación.

Las fotos del antes y el después son opcionales (máximo configurable, 4 por defecto).

## Luminometría
1. Elija el luminómetro y el lote de hisopos.
2. Registre un punto a la vez con el teclado numérico; la banda aparece al instante. «Deshacer» corrige la última lectura.
3. Revise el resumen y «Enviar lecturas».
   - Todo conforme: la orden pasa a «Pendiente de entrega» (o a «No apta» si un equipo quedó fuera de servicio).
   - Hay no conformes: pida relimpiar **solo esos puntos**, marque la relimpieza como hecha y vuelva a medirlos.
   - Si se agotan los reprocesos permitidos (2 por defecto), la orden queda «Escalada» y espera a Coordinación.

## No apta
Cuando mantenimiento entregue el equipo, ábralo y reverifíquelo. Si queda apto, la orden pasa a «Pendiente de entrega».

## Sin señal
Todo lo que registre se guarda en el teléfono y se envía solo cuando vuelva la conexión. La barra superior dice cuántos registros esperan. Si el servidor rechaza uno, aparece con el motivo y los siguientes de esa orden esperan hasta que lo descarte. Cada envío lleva una clave única, así que reintentar nunca duplica registros.

## Entregar al servicio
Cuando la orden queda «Pendiente de entrega», ábrala y toque **Entregar al servicio**, o entre por la pestaña **Entregas**. El paso a paso está en [Entrega y acta](entrega-y-acta.md).

## Coordinación · Seguimiento
En escritorio, «Seguimiento» reúne:
- **Escaladas:** autorizar un intento adicional o aceptar la no conformidad con justificación.
- **No ejecutadas:** reprogramar con la fecha sugerida o con otra.
- **Por entregar:** órdenes listas para la entrega. Desde ahí se abre la entrega, el acta y las adendas (ver [Entrega y acta](entrega-y-acta.md)).

Los umbrales, motivos de novedad, estados de equipo, límites de fotos y de reprocesos son configurables; los valores sembrados son «EJEMPLO — validar con el Comité de Infecciones».
