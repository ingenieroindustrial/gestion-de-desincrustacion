# 0052 · Solo las personas autorizadas firman en «Revisado por»

- **Estado:** aceptada (31/12/2026). Ajusta los ADR 0048 y 0050
- **Origen:** pedido de Andrés: que en «Revisado por» solo puedan firmar las personas que él indica, y que los filtros de la ronda aclaren qué firma falta en cada uno

## Decisión
1. Cada firma registrada tiene el permiso **Puede firmar en «Revisado por»** (`signers.can_review`), apagado de entrada. El Administrador lo marca en **Configuración → Firmas**. Los nombres no van en el código.
2. En «Revisado por» la lista muestra solo a esas personas y no se puede firmar a mano. El servidor rechaza cualquier otra firma (`reviewer_required`, `not_a_reviewer`). «Entregado por» sigue igual, con todas las firmas.
3. Importar las firmas del Excel no cambia el permiso. Las rondas ya revisadas conservan su firma.
4. Los filtros de la ronda conservan su nombre y llevan una segunda línea: **Por firmar**, «Entregado y recibido»; **Por revisar**, «Firma de revisado».
5. Al importar equipos por área, un grupo que se llama igual que un área la toma aunque ya tuviera otro («TAC 1»). El archivo puede traer áreas en columnas contiguas.
