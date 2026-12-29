# 0048 · Equipos por área y firmas registradas de los biomédicos

- **Estado:** aceptada (28/12/2026). Ajusta los ADR 0023, 0029 y 0035
- **Origen:** pedido de Andrés: «Cada área tiene un equipo asociado, por lo que en el informe de la ronda se deben asociar dichos equipos para la toma de luminometrías» y «una lista desplegable para que salga la firma con solo seleccionar el nombre del biomédico (aplica solo para quien entrega y quien revisa; Recibido sí queda libre)»

## Equipos por área
1. Un **grupo de equipos** («UCI», «Carro de paro») tiene una lista de equipos, y cada área del catálogo apunta a un grupo.
2. La ronda empieza con lo que el catálogo ubica en el área y los equipos de su grupo. **Cada equipo es también una superficie de luminometría.** Después van las demás superficies. Un área que es un equipo («TAC 2») no se agrega a sí misma (29/12/2026); solo lo hace si no tiene grupo, porque la ronda empezaría vacía.
3. De un equipo del grupo se pueden agregar las unidades que haga falta: quedan numeradas («Bomba de infusión 2») en equipos y en luminometría. Lo demás sigue como en el ADR 0035.
4. Una fila sin medir no se guarda ni bloquea la firma, igual que antes.
5. Los grupos se importan de la hoja «Áreas» de un Excel. Las áreas sin grupo se asocian por su nombre, su tipo o su servicio; las que no coinciden se muestran para asignarlas a mano. Importar de nuevo no cambia lo ya asignado.
6. Una ronda empezada antes de asociar los equipos los recibe al abrirla, si aún no tiene firmas, mediciones ni equipos del grupo. Hay que guardarla antes de firmar. Si el área no tiene equipos asociados, la luminometría lo dice.

## Ubicación específica y SN / Activo (29/12/2026)
Andrés pidió dejarlos en blanco «para que el usuario lo diligencie». Reemplaza lo que decían los ADR 0035 y 0045 sobre estos dos campos.
1. Ninguno se propone desde el catálogo. Se escriben en cada ronda, también al llenar desde la lista.
2. No son obligatorios para guardar ni para firmar. En el informe, lo que no se escribió sale en blanco.
3. Las rondas ya guardadas o firmadas conservan lo que tenían.
4. Como la ubicación puede ir vacía, cada hoja con una sola visita nombra el área junto al servicio (ADR 0051).

## Tercera medición (29/12/2026)
1. Andrés pidió una tercera medición «en caso de que las dos anteriores no cumplan». Solo se abre en ese caso y es opcional.
2. La superficie cumple si cumple cualquiera de sus mediciones. Cuenta igual en el informe, el Excel y los indicadores; «Luminometría conforme a la primera» sigue mirando solo la primera.
3. La huella de la ronda incluye la tercera medición solo cuando existe: lo firmado antes conserva la suya.

## Firmas registradas
1. **Entregado por** y **Revisado por** se firman eligiendo el nombre. **Recibido por** se firma a mano; el servidor rechaza una firma registrada en ese lugar.
2. El Administrador registra las firmas en Configuración › Firmas: de la hoja «Firmas» de un Excel, de una imagen o dibujándolas.
3. La imagen se convierte en trazos en el navegador, con el mismo formato que una firma hecha en pantalla. No llegan imágenes a D1 y el informe y la huella no cambian.
4. Al firmar, el nombre, el cargo y el trazo salen de lo registrado, no de lo que envía el dispositivo. La ronda guarda una copia: cambiar o archivar una firma no altera lo ya firmado.
5. Sin firmas registradas, los tres firman a mano. El servidor también acepta a mano la entrega y la revisión, para no perder lo que quedó en cola sin señal.

## Consecuencia por conocer
Quien tenga una sesión con permiso para firmar puede elegir el nombre de otro biomédico. Por eso cada firma guarda la cuenta que la puso y queda en la bitácora. La política de firma vigente dice que cada persona firma en la pantalla; su texto lo decide la clínica.

## Datos
El Excel, los nombres, las firmas y las áreas reales no se suben al repositorio, que es público. La semilla usa datos inventados.
