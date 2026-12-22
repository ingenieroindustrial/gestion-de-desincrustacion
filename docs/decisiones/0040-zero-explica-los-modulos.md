# 0040 · Zero, la mascota, explica cada módulo

- **Estado:** aceptada (22/12/2026). Amplía el ADR 0030. Los lugares, las poses y la textura los ajusta el ADR 0041
- **Origen:** pedido de Andrés: «involucra a la mascota institucional en la aplicación, genera animaciones y haz que genere explicaciones de cada módulo, algo bien pro pero que no sature la aplicación»

## Decisión
1. **Dónde está Zero.** En el ingreso, junto al título de cada módulo («¿Cómo funciona?») y en Seguimiento cuando no queda nada pendiente. En ninguna otra parte.
2. **Explica en tres pasos cortos**, dentro de la página y sin tapar nada. Aparece solo la primera vez que la persona abre cada módulo; después, solo si la llama. «No volver a mostrar» lo calla en todos y en Perfil se vuelve a activar. La preferencia se guarda por persona en el dispositivo, sin tabla nueva.
3. **Se mueve menos de cinco segundos** y queda quieto (WCAG 2.2.2): entra, respira, mueve las orejas, parpadea y hace el gesto de su pose. Al pasar el puntero o tocarlo se repite. Es la única excepción al máximo de 620 ms del ADR 0030. Con «reducir movimiento» no se anima.
4. **Es decorativo para el lector de pantalla.** Todo lo que explica está en texto.

## Imágenes
- Salen de la lámina de ocho poses que entregó Andrés. Se quitó el fondo y se dio a la piel el tono y la textura del ejemplo.
- En el pecho va el logo blanco oficial en lugar del que venía deformado. En la pose del jalador se quitó un segundo emblema ilegible.
- Cada pose son dos WebP (cuerpo, y orejas con párpados) que se mueven con CSS. No hay video ni librería de animación.
- Pesan entre 55 y 76 KB por pose y se descargan al mostrarse. El texto de las explicaciones va en un fragmento aparte.

## Consecuencias
- Un módulo nuevo agrega sus tres pasos en `src/client/mascot/guides.ts` y pasa `guide` a `PageHeader`.
- Si cambia un botón que la explicación nombra, hay que cambiar también su texto.
