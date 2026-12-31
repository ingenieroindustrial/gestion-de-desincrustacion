# Ronda actividades desincrustación · Biomédica y Líder

La pestaña **Ronda actividades desincrustación** tiene el contenido del formato en papel: equipos revisados, luminometría y firmas (ADR 0029).

![Ronda en el celular](img/luminometria-390.webp)

## Llenar desde la lista
En **Ronda → Por llenar**, toca **Llenar aquí** en la visita. Se despliega ahí mismo: ubicación específica, SN / Activo, estado físico y funcional de cada equipo, luminometría y si los equipos con batería quedaron conectados. **Guardar como realizada** la marca y la pasa a **Por firmar**. Es la misma ronda: lo que escribas aquí aparece en la ronda completa.

![Llenar desde la lista](img/llenar-lista-390.webp)

Cuando termines, entra a **Por firmar** y toca **Firmar por área**: cada persona firma una sola vez por área y día.

## Llenar la ronda completa
1. Entra por **Ronda** y elige la visita, o toca **Registrar ronda y luminometría** al marcarla como realizada en Seguimiento.
2. **Visita:** la fecha y las horas llegan puestas. La hora final es la hora en que se marcó la visita y la de inicio se calcula con la duración estándar, siempre entre las 7:00 y las 17:00. Cámbialas si fueron distintas. La **ubicación específica** está en blanco para que la escribas. Si caen fuera de la jornada o en fin de semana, la pantalla te avisa.
3. **Equipos revisados:** aparecen los que el catálogo ubica en el área y los equipos asociados a ella. Un área que es un equipo, como un TAC, no se incluye a sí misma. Si hay más de uno, toca **Agregar otro**: queda numerado y también en la luminometría. Quita los que no estén. Escribe el **SN / Activo** de cada uno. En **Equipo por agregar** también puedes elegir los equipos marcados como realizados ese mismo día. Marca estado físico y funcional (OK, Falla o N/A). Con **Falla**, escribe el número de reporte si lo tienes.
4. **Medición luminometría:** cada equipo del área ya tiene su fila. Escribe el valor en RLU y agrega otras superficies si las mides. Hasta 50 RLU la app propone **Cumple** y por encima **No cumple**; tú lo confirmas. Las superficies que dejes sin valor no se guardan. Si no cumple y limpiaron de nuevo, registra la **segunda medición**. Si tampoco cumple, se abre la **tercera**. El resultado de la superficie es el de la última y el informe muestra todos los valores.
5. **Cierre:** equipos con batería conectados y hora final, si hay que corregirla.
6. **Guardar cambios**, o **Guardar como realizada** si aún no la habías marcado. Puedes guardar por partes y completar después.

Lo que escribas queda en el dispositivo aunque cierres la pantalla. Sin señal se guarda igual y se envía solo al volver.

## Firmar
Hay tres firmas: **Entregado por**, **Recibido por** y **Revisado por**. 
- **Entregado por** y **Revisado por:** elige el nombre del biomédico en la lista y su firma aparece sola. Revisa y toca **Firmar**.
- **Recibido por:** la persona escribe su nombre y su cargo, lee lo registrado, acepta y firma con el dedo.

![Firma con la lista](img/firma-lista-390.webp)

- Lo más rápido es firmar **la hoja del día** desde el informe: cada persona firma una vez y vale para el área y sus equipos realizados ese día.
- Si falta algo, **Firmar** queda inactivo y encima sale la lista de campos por llenar. Toca uno para ir a él. En la ronda ya guardada, esos campos se marcan en rojo con «Falta llenar». Al terminar, guarda los cambios.
- La ubicación específica y el SN / Activo no son obligatorios: si los dejas en blanco, salen en blanco en el informe.
- Si la ronda no se puede guardar, un aviso dice qué campo corregir y de qué equipo o superficie.
- Con las firmas de entrega y recibido, la orden queda **Cerrada** y la ronda pasa a **Por revisar**. El área ya cuenta como realizada.
- Quien revisa firma después de los otros dos: en **Ronda → Por revisar**, toca **Revisar por área**. La lista muestra solo a las personas autorizadas para revisar. Solo con las tres firmas pasa a **Firmadas**.
- Para corregir antes del cierre: **Quitar firmas y corregir**, con el motivo. Hay que firmar de nuevo.
- Una ronda cerrada no se edita. Usa **Agregar adenda**.

## Informe de rondas
**Ronda → Informe de rondas.** Cada visita que se marca como realizada se agrega automáticamente aquí, en el día en que se hizo. Hay **una hoja por fecha de realización y área**, con los equipos que el catálogo ubica en ella. Un equipo que no está dentro de otra área tiene su propia hoja. Cada hoja solo trae lo que se marcó como realizado en esa fecha.

![Informe de rondas](img/informe-1440.webp)

- **Visitas:** todas las realizadas, agrupadas por día y área, con el resultado de la luminometría. **Ver hoja y firmar** abre la de esa área.
- **Sin luminometría:** solo las que faltan. **Registrar luminometría** abre la visita en esa sección; al terminar, **Volver al informe**.
- **Por firmar:** las hojas a las que les falta la firma de quien entrega o de quien recibe.
- **Por revisar:** las que ya tienen esas dos y esperan la de quien revisa.
- **Hojas del formato:** igual al formato en papel, con su encabezado institucional y los botones para firmar cada hoja. **Descargar PDF** baja un archivo con las hojas de los filtros elegidos, o solo con una si entraste por **Ver hoja**. **Imprimir** las manda a la impresora.

![Una hoja del informe en PDF, con datos de ejemplo](img/informe-pdf-hoja.webp)

Filtra por fechas, sede o servicio. Una visita que aún no se registra sale en la hoja como «Sin registrar».

## Límite de luminometría
El límite es de 50 RLU. La aplicación propone Cumple hasta 50 y No cumple por encima, y la persona lo confirma. El Administrador lo cambia en **Configuración → Parámetros → Límite de luminometría**.
