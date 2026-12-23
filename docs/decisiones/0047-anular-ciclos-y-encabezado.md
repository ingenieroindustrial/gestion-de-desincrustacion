# 0047 · Anular ciclos y encabezado del formato institucional

- **Estado:** aceptada (23/12/2026). Ajusta los ADR 0020, 0029 y 0046
- **Origen:** pedido de Andrés: «Permitele al administrador y al programador anular ciclos» e «incluir el encabezado» del formato

## Anular un ciclo
1. **Lo hacen el Líder de desincrustación (quien programa) y el Administrador.** Biomédica abre y marca, pero no anula. Rige también para «Historial».
2. **Pide un motivo**, que queda en el historial y en la bitácora.
3. **No borra nada.** Lo pendiente se cancela y sale de Seguimiento. Lo ya realizado conserva su ronda, sus firmas y su informe, y sigue contando en los indicadores.
4. Si el ciclo había recibido áreas del anterior, vuelven a él. Solo se anula el ciclo más reciente.
5. Un ciclo anulado no se recupera. Al abrir otro entran de nuevo todas las áreas, también las que se habían realizado.

## Encabezado
1. Cada hoja del informe de rondas, en pantalla y en PDF, lleva el encabezado de control documental de la clínica: logo, nombre del formato, código, versión, fechas, estado y responsables. Reemplaza el «sin encabezado» del ADR 0029.
2. Los textos se copian tal cual del formato. El original trae el código **sin número** («GTC-TEB-FOR-»); no se inventa. Al recibirlo se completa en `src/shared/round/format.ts`.
