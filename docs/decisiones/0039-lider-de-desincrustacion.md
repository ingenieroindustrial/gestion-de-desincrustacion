# 0039 · «Coordinación de desincrustación» pasa a «Líder de desincrustación»

- **Estado:** aceptada (22/12/2026). Ajusta el nombre usado en la especificación (§2) y en los ADR anteriores
- **Origen:** pedido de Andrés: «Coordinación de desincrustación por Líder de desincrustación»

## Decisión
1. El rol se llama **Líder de desincrustación** en la app, el informe mensual, los avisos y el manual. En frases cortas, «Líder».
2. Solo cambia el texto: en el código sigue siendo `coordinator`, con los mismos permisos y los mismos usuarios.
3. Donde un ADR anterior dice «Coordinación», se lee «Líder de desincrustación».

## Consecuencias
- No hay migración: la app toma el nombre del código, no de la base.
- El cargo que cada persona tiene escrito en su cuenta es un dato aparte y no cambia.
