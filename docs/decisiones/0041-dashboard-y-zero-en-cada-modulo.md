# 0041 · Dashboard, orden del menú y Zero en cada módulo

- **Estado:** aceptada (22/12/2026). Ajusta los ADR 0024, 0037 y 0040
- **Origen:** pedido de Andrés: suavizar la textura de Zero y mejorar la imagen, quitar «Abrir sala de situación», no repetir poses entre módulos, cambiar Tablero por Dashboard y ordenar los módulos en celular y tableta

## Decisión
1. **El Tablero se llama Dashboard** en la app y el manual. La dirección es `/dashboard`; los enlaces a `/tablero` llegan ahí.
2. **Se retira la sala de situación** con su pantalla y sus enlaces. El plano en vivo sigue en el Dashboard.
3. **Orden en celular y tableta:** Dashboard, Programación, Seguimiento y Ronda. Los demás van después, según el rol. El menú lateral de escritorio no cambia.
4. **Zero está siempre en el encabezado de cada módulo, con una pose propia.** Las pantallas internas usan la de su módulo. Al abrir la explicación, Zero pasa a ella: nunca hay dos en pantalla.
5. **«¿Cómo funciona?» sigue junto al título**, sin la cara de Zero.
6. **La piel es más suave.** Las poses se ampliaron con un modelo de superresolución antes de recortarlas, así que los bordes y los ojos se ven más nítidos.

## Poses
| Módulo | Pose | Módulo | Pose |
|---|---|---|---|
| Dashboard | Pulgar arriba | Informes | Celebra |
| Programación | Planilla | Catálogo | Reciclaje |
| Seguimiento | Desinfecta un monitor de signos vitales | Usuarios | Manos en la cintura |
| Ronda | Atomizador | Configuración | Arrodillado |
| Órdenes | Jalador | | |

La lámina trae ocho poses y hay nueve módulos. La novena, con las manos en la cintura, se arma con partes de la misma lámina para que uniforme, credencial y piel sean iguales a los de las demás.

El 23/12/2026 Andrés pidió cambiar el trapero de Seguimiento por Zero desinfectando un equipo. Esa pose usa el mismo Zero de la lámina junto a un monitor de signos vitales modelado para la aplicación; las cifras de la pantalla son decorativas.
