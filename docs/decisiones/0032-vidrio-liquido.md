# 0032 · Vidrio líquido y superficies flotantes

- **Estado:** aceptada (22/12/2026). Reemplaza el ADR 0017 y ajusta §5.6
- **Origen:** pedido de Andrés: «mejora mucho más la estética, dándole efectos flotantes, y efecto liquid glass»

## Decisión
1. El fondo tiene luz: tres focos suaves azul, aguamarina y lila sobre el papel. Es una capa fija, así que no se repinta al desplazarse.
2. La barra superior, el menú lateral y la barra inferior del teléfono son piezas de vidrio separadas del borde. Desenfocan lo que pasa debajo y tienen el canto iluminado.
3. Tarjetas, tablas y formularios son vidrio claro **sin desenfoque**. El fondo ya es suave, se ve igual y las listas largas no se frenan en teléfonos de gama media.
4. Las ventanas laterales flotan separadas del borde en escritorio y ocupan toda la pantalla en el teléfono.
5. Botones y tarjetas se elevan al pasar el puntero y bajan al pulsarse.
6. Donde se escribe, se firma o se imprime, el fondo es opaco.

## Contraste medido
- Texto en tinta sobre la barra con contenido azul oscuro detrás: 10,7:1. Texto del menú: 8,1:1.
- Texto gris del encabezado sobre la parte más intensa del fondo: 4,8:1 o más.
- axe no mide texto sobre degradados, así que estas cifras se tomaron de los píxeles. Si cambian `--light-*` o `--glass`, hay que medir de nuevo.

## Consecuencias
- Con «reducir transparencia» del sistema, todo queda opaco y el fondo, liso.
- La hoja del informe y las etiquetas no cambian.
