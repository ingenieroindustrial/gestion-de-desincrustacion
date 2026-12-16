# 0005 · Verificación biomédica también en habitaciones

- **Estado:** aceptada (16/12/2026)
- **Origen:** pregunta 5 de §14. Respuesta: sí

## Contexto
§3 indica "equipos sí, habitaciones configurable". §4.5 solo define el checklist funcional de equipos.

## Decisión
- `requires_biomed_check = true` por defecto para **todos** los tipos de activo, incluidas habitaciones; configurable por tipo.
- Se siembra un checklist **de ejemplo** para habitaciones (cama eléctrica funcional, llamado de enfermería operativo, tomas de gases medicinales sin daño, iluminación de cabecera), rotulado como ejemplo. Lo valida Ingeniería Biomédica.

## Consecuencias
- La bandeja del biomédico tendrá más volumen; el indicador "Biomédica pendientes > X h" cobra peso.
