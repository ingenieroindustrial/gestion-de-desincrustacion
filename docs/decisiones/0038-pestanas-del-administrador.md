# 0038 · Pestañas que solo ve el Administrador

- **Estado:** aceptada (22/12/2026). Ajusta los ADR 0026 y 0028
- **Origen:** pedido de Andrés: «Las pestañas de Órdenes, Informes, Catálogo, Usuarios y Configuración solo deben ser visibles para el usuario Administrador»

## Decisión
1. **Órdenes, Informes, Catálogo, Usuarios y Configuración** aparecen y abren solo para el Administrador. Con el enlace directo, los demás vuelven a su inicio.
2. Los demás ven: Coordinación y Biomédico, Tablero, Programación, Seguimiento y Ronda; Calidad, Tablero y Ronda; Gerencia, Tablero.
3. El servidor también cierra el informe mensual, sus exportaciones y los parámetros a quien no sea Administrador.
4. Siguen abiertos para los demás, porque son parte de su trabajo: el **informe de rondas** (dentro de Ronda), los **inventarios** (dentro de Programación, ADR 0036) y el **detalle de una orden** al que llevan el Tablero y la Programación.

## Consecuencias
- La API de órdenes y de catálogo no cambia: Programación, Seguimiento y los filtros la usan.
- Calidad ya no tiene pantalla para editar plantillas, protocolos e insumos ni para consultar metas; lo hace el Administrador.
- Etiquetas QR e importación del catálogo quedan con el Administrador.
