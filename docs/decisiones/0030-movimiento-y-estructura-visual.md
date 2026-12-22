# 0030 · Movimiento y estructura visual

- **Estado:** aceptada (22/12/2026). Ajusta §5.6 y el ADR 0017
- **Origen:** pedido de Andrés: «mejora mucho más la estética de la app aplicando efectos y animaciones»

## Decisión
1. El movimiento acompaña una acción o la llegada de contenido. Hay entrada escalonada de listas y tarjetas (`rise`), cifras que suben hasta su valor (`CountUp`), barras y anillos que se dibujan, un visto que se traza al confirmar (`DrawnCheck`), la salida de una fila al marcarla y la transición entre pantallas.
2. Ninguna animación pasa de 620 ms ni retrasa una acción. El escalonado se topa en 10 elementos.
3. Con «reducir movimiento» en el sistema, todo queda en 1 ms y sin retraso.
4. **Excepción a la prohibición de donas:** `ProgressRing` muestra un único avance, con su cifra al centro. No sirve para comparar categorías.
5. **Excepción a la prohibición de degradados:** el brillo de `SkeletonList` mientras cargan los datos.
6. La barra superior con vidrio y el menú son los mismos para todos los roles. Las vistas de campo conservan superficies opacas y objetivos de 48 px o más.

## Consecuencias
- Las animaciones son CSS y `requestAnimationFrame`; no se agrega ninguna librería.
