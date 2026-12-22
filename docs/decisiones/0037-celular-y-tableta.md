# 0037 · Celular y tableta: nada se sobrepone y todo mide lo mismo

- **Estado:** aceptada (22/12/2026). Amplía el ADR 0032
- **Origen:** pedido de Andrés: «Mejora mucho más la estética de la visual en celular y tableta, de tal manera que no se sobreponga información y todos los elementos tengan el mismo ancho»

## Decisión
1. **Menos de 1.024 px es pantalla de campo.** El menú lateral aparece desde 1.024 px. En teléfono y tableta la navegación va abajo y el contenido usa todo el ancho.
2. **Las barras fijas tapan.** Detrás de la barra superior y de la inferior va el mismo fondo de la página: el contenido se desvanece antes de llegar y no se lee encima ni debajo.
3. **Filtros y botones en columnas iguales** (clase `.controls`): dos por línea en teléfono y tres en tableta. Lo que no completa la línea la llena. Los selectores de opciones ocupan la línea entera.
4. **Las tablas se vuelven tarjetas en teléfono** (clase `.stack`): cada celda dice su columna y no hay desplazamiento horizontal.
5. **Los textos no se cortan** con puntos suspensivos en teléfono ni tableta: nombre, servicio y piso van completos.
6. Controles de al menos 48 px y texto de 16 px en los campos, para que el iPhone no acerque la página al escribir.
7. **Las contraseñas se pueden ver u ocultar** con un botón en el campo. Siempre empiezan ocultas.

## Consecuencias
- El escritorio no cambia.
- Una fila nueva de filtros o botones usa `.controls`; una tabla nueva, `.stack` con `data-label` en cada celda.
