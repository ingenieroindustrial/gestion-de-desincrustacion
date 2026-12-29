# 0050 · La ronda queda «Por revisar» hasta tener las tres firmas

- **Estado:** aceptada (29/12/2026). Ajusta los ADR 0029 y 0045
- **Origen:** pedido de Andrés: «agrega un estado adicional para esta sección, ya que es una actividad que se hace posterior a las dos firmas anteriores, y no la pases a firmadas hasta que no tenga las tres firmas»

## Decisión
1. La ronda pasa por cuatro pestañas: **Por llenar**, **Por firmar**, **Por revisar** y **Firmadas**. Con entrega y recibido queda por revisar; con la de quien revisa, firmada. El informe separa igual sus hojas.
2. **Es un estado de la ronda, no de la orden.** La orden se cierra con entrega y recibido, como antes: el contenido queda fijo y el área cuenta como realizada en Seguimiento, el ciclo y los indicadores. Quien revisa no detiene el avance.
3. En la pantalla, quien revisa solo puede firmar después de los otros dos. El servidor acepta la firma en otro orden para no perder lo que un dispositivo haya dejado en cola sin señal.
4. Se calcula con las firmas guardadas, sin datos nuevos. Las rondas anteriores que solo tenían dos firmas aparecen en «Por revisar» con sus firmas intactas.
