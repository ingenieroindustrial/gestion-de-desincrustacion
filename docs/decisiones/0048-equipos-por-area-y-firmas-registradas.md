# 0048 · Equipos por área y firmas registradas de los biomédicos

- **Estado:** aceptada (28/12/2026). Ajusta los ADR 0023, 0029 y 0035
- **Origen:** pedido de Andrés: «Cada área tiene un equipo asociado, por lo que en el informe de la ronda se deben asociar dichos equipos para la toma de luminometrías» y «una lista desplegable para que salga la firma con solo seleccionar el nombre del biomédico (aplica solo para quien entrega y quien revisa; Recibido sí queda libre)»

## Equipos por área
1. Un **grupo de equipos** («UCI», «Carro de paro») tiene una lista de equipos, y cada área del catálogo apunta a un grupo.
2. La ronda empieza con lo que el catálogo ubica en el área y los equipos de su grupo. **Cada equipo es también una superficie de luminometría.** Después van las demás superficies.
3. De un equipo del grupo se pueden agregar las unidades que haga falta: quedan numeradas («Bomba de infusión 2») en equipos y en luminometría. Su serial se puede escribir, porque no viene del catálogo. Lo demás sigue como en el ADR 0035.
4. Una fila sin medir no se guarda ni bloquea la firma, igual que antes.
5. Los grupos se importan de la hoja «Áreas» de un Excel. Las áreas sin grupo se asocian por su nombre, su tipo o su servicio; las que no coinciden se muestran para asignarlas a mano. Importar de nuevo no cambia lo ya asignado.
6. Una ronda empezada antes de asociar los equipos los recibe al abrirla, si aún no tiene firmas, mediciones ni equipos del grupo. Hay que guardarla antes de firmar. Si el área no tiene equipos asociados, la luminometría lo dice.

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
