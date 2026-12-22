# 0003 · Luminómetro y umbrales RLU

- **Estado:** aceptada provisionalmente (16/12/2026). **Reemplazada por el ADR 0029**
- **Origen:** pregunta 3 de §14. Respuestas: marca "no aplica", umbrales "aún no"

## Contexto
La interpretamos como que la clínica aún no tiene luminómetro definido y el Comité de Infecciones no ha aprobado umbrales (pendiente de confirmar con Andrés). §1.2: los RLU no son comparables entre marcas.

## Decisión
- Se siembran los **valores de ejemplo de §4.4** (Neogen/3M Clean-Trace y Hygiena), rotulados "EJEMPLO — validar con el Comité de Infecciones" en la interfaz y en las actas.
- Las bandas son 100 % configurables por modelo de luminómetro y categoría de superficie, versionadas, y cada OD guarda la versión usada.
- La app muestra un aviso permanente en configuración mientras las bandas activas sean de ejemplo.

## Consecuencias
- Cuando la clínica elija equipo, Calidad crea el modelo y publica sus bandas; no hay cambio de código.
