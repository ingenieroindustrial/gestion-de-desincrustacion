# 0022 · Flujo de campo a cargo del responsable de Biomédica

- **Estado:** aceptada (17/12/2026). Ajusta §2, §3, §4.3, §4.4 y §4.5, y reemplaza la segregación del ADR 0004. **Reemplazada por el ADR 0028**
- **Origen:** mensaje de Andrés del 17/12/2026 sobre el plan de la Fase 2 («El operario no debe hacer nada, el responsable de biomédica sí…»), su elección «Firma también el receptor» en la tarjeta de cierre y su aprobación del plan ajustado («hazlo todo en un solo PR»)

## Contexto
La especificación pone al operario a ejecutar la OD en el teléfono (escanear, checklist del protocolo, fotos y finalizar), deja la luminometría a un verificador y agrega después una verificación biomédica aparte, con su bandeja y su firma. En la clínica el operario no usa la app: quien deja constancia de la visita es el responsable de Biomédica. Calidad y Epidemiología no revisan nada por ahora.

## Decisión
- **El operario no registra nada en la app.** Su rol queda para armar cuadrillas y asignar la OD.
- **El responsable de Biomédica (rol `biomedical`) hace todo el registro de campo, en una sola visita:**
  1. Abre la OD desde «Mi turno», escaneando el QR del activo o buscando por código.
  2. **Registra la ejecución:** confirma que la desincrustación programada se hizo, con hora, observaciones y fotos opcionales del antes y el después. No hay checklist de protocolo en campo.
  3. **Registra el estado de los equipos** de la habitación (ADR 0018) o del equipo suelto: estado físico, estado funcional, n.º de reporte de mantenimiento y observaciones. Esto reemplaza la verificación biomédica aparte (§4.5).
  4. **Mide la luminometría** y asegura el resultado: si un punto no es conforme, el operario relimpia ese punto y Biomédica registra la relimpieza y vuelve a medir solo los puntos que fallaron.
- **Máquina de estados:**
  - PROGRAMADA o ASIGNADA → PENDIENTE_LUMINOMETRIA con «Registrar ejecución». Una OD programada sin cuadrilla también se puede registrar: lo que importa es que la tarea se hizo.
  - PROGRAMADA o ASIGNADA → NO_EJECUTADA con «Registrar novedad» y una fecha sugerida. Coordinación decide si reprograma.
  - Lecturas conformes → PENDIENTE_ENTREGA, o NO_APTO si algún equipo quedó en un estado funcional que bloquea (lista configurable). NO_APTO pasa a PENDIENTE_ENTREGA cuando Biomédica reverifica los equipos.
  - Lecturas no conformes → REPROCESO; al superar el máximo (ADR 0011) → ESCALADA.
  - **ESCALADA la resuelve Coordinación**: autoriza un intento adicional o acepta la no conformidad con justificación obligatoria. Calidad ya no interviene.
  - EN_EJECUCION y PENDIENTE_VERIFICACION_BIOMEDICA salen del flujo. Se conservan en el esquema para no romper datos, pero ninguna transición llega a ellas; la migración 0005 pasa las OD que estuvieran ahí a PENDIENTE_LUMINOMETRIA y PENDIENTE_ENTREGA.
- **La OD termina con la firma del receptor del servicio** (receptor mixto, ADR 0006) y el acta en PDF. Eso se construye en la Fase 3; la Fase 2 deja la OD en PENDIENTE_ENTREGA.
- **Segregación (ADR 0004):** deja de aplicar, porque una sola persona registra la ejecución y la medición. El informe muestra quién registró cada dato y a qué hora.
- **Fotos opcionales** (`photos.required = false`), con un máximo por OD configurable.

## Consecuencias
- «Mi turno» es del rol Biomédica y muestra las OD del día dentro de su alcance (sede o servicio), no las asignadas a una persona.
- La bandeja de verificaciones biomédicas de la Fase 3 ya no hace falta; la Fase 3 queda con la entrega, la firma del receptor, el acta PDF, la verificación pública por QR y las adendas.
- Si Calidad o Epidemiología vuelven a revisar, se agrega un paso entre PENDIENTE_ENTREGA y CERRADA sin migrar datos.
- El flujo E2E obligatorio «Escalamiento → aceptación de Calidad» pasa a ser «Escalamiento → aceptación de Coordinación».
