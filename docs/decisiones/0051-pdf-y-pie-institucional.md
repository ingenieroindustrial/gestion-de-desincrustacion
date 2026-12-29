# 0051 · Informe en PDF con un botón y pie institucional

- **Estado:** aceptada (29/12/2026). Ajusta los ADR 0024, 0047 y 0048
- **Origen:** pedido de Andrés: «permite descargar el informe en pdf» y cambiar el pie de las hojas por el que envió

## Decisión
1. **Descargar PDF** baja el archivo directo, sin pasar por el diálogo de impresión. **Imprimir** sigue aparte.
2. El PDF se arma **en el navegador** (`src/client/routes/round/sheet-pdf.ts`), copiando la hoja que está en pantalla: así no hay dos diseños que mantener y no gasta los 10 ms de CPU del plan gratuito (ADR 0014). El texto se puede buscar y copiar. Es tamaño carta, una página por hoja; si una no cabe, sigue en otra con el mismo pie.
3. Usa `pdf-lib` y `@pdf-lib/fontkit`, con cuatro cortes de Atkinson Hyperlegible en TTF (licencia OFL, en `src/client/assets/pdf`). Todo se descarga solo al pedir el PDF y no entra en el JS inicial.
4. **El pie de cada hoja** lleva el logo «Vigilado Supersalud», el aviso de protección de datos y «COPIA CONTROLADA» (`src/shared/round/format.ts`). Salen el código de la orden, la sede, el piso y el equipo de trabajo.
5. Como la ubicación específica puede ir vacía, la casilla **Servicio** nombra también el área cuando la hoja tiene una sola visita.
6. «Por firmar» y «Por revisar» se filtran en el servidor (`pending` en `/rounds/report`): antes, un rango largo podía llenar el tope de visitas y dejar fuera las pendientes más recientes.

## Pendiente
El logo «Vigilado Supersalud» sale de una captura de 90 px de ancho. Hay que cambiarlo por el archivo original en `src/client/assets/vigilado-supersalud.png`.
