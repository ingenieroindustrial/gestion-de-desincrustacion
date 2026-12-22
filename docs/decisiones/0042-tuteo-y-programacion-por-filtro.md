# 0042 · Trato de tú y programación según el filtro

- **Estado:** aceptada (22/12/2026). Ajusta la especificación §5 (trato de usted) y el ADR 0027
- **Origen:** pedido de Andrés antes de la salida a producción

## Decisión
1. **La app y el manual tratan de tú.** Los botones siguen en infinitivo.
2. **Generar programación solo incluye lo que muestran los filtros:** habitaciones, equipos o ambos, más el servicio y la búsqueda.
3. **Lo que queda por fuera se avisa.** Cuando el mes ya tiene órdenes o una propuesta, un aviso dice cuántas habitaciones y equipos faltan y lleva a verlos. El aviso sigue mientras falte algo.
4. **La propuesta se confirma completa,** aunque después se cambie el filtro para revisarla. La barra de confirmación dice cuántas habitaciones y equipos lleva.
5. Un grupo que mezcla habitaciones y equipos conserva el mismo día aunque se programe en dos partes.
