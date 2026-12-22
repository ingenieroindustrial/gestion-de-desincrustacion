# 0034 · Configuración confirmada para la salida

- **Estado:** aceptada (22/12/2026). Ajusta los ADR 0008, 0029 y 0031
- **Origen:** respuestas de Andrés para cerrar el ambiente de pruebas

## Decisión
1. **Jornada:** la desincrustación trabaja de 7:00 a 17:00 y los servicios operan 24 horas. Toda orden sin hora propia usa esa jornada (`src/shared/round/hours.ts`). El catálogo ya no pide ventana horaria ni días por servicio; las columnas quedan en la base sin uso.
2. **Límite de luminometría: 50 RLU.** Hasta 50 cumple, más de 50 no cumple. La ronda propone el resultado y la persona lo confirma. Se cambia en Configuración.
3. **Superficies:** por ahora se escriben a mano en la ronda. Desde la segunda visita, la app propone las de la anterior.
4. **Política de firma electrónica:** aprobada. Se publica como versión nueva, sin el rótulo de ejemplo.
5. **Nota legal** al pie de todas las pantallas, con enlace a **Aviso legal** (`/legal`): uso, datos personales, trazabilidad y la política de firma vigente. Los textos están en `src/shared/legal.ts`.
6. **Metas:** cobertura del mes y rondas firmadas, 95 %. Los demás indicadores quedan sin meta hasta que la clínica la defina.
7. **Sede:** por ahora solo Kennedy. Santa Ana se agrega después desde el catálogo.

## Consecuencias
- La migración `0010` deja el límite, las metas y la política iguales en pruebas y en producción. No pisa un límite ni una política que la clínica ya haya publicado.
- La aprobación cubre la política de firma. El resto del aviso legal lo redactó el equipo de desarrollo y conviene que jurídica lo lea antes de la salida.
