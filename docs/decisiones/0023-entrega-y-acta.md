# 0023 · Entrega con firma del receptor y acta verificable

- **Estado:** aceptada (17/12/2026). Ajusta §4.5, §4.6 y §7. **Reemplazada por el ADR 0029 en la entrega y el acta**
- **Origen:** plan de la Fase 3 aprobado por Andrés («Aprobar el plan completo», 17/12/2026)

## Contexto
Con el ADR 0022, Biomédica registra todo en campo y la OD conforme queda en PENDIENTE_ENTREGA. La especificación (§4.6) pide entrega con firma manuscrita, hash, acta PDF, verificación pública por QR, rechazo y adendas. La bandeja y la firma del biomédico de §4.5 ya no tienen sentido.

## Decisión
1. **Sin firma aparte de Biomédica.** El registro con su sesión es la evidencia; el acta dice quién registró la ejecución y la luminometría.
2. **Receptor mixto (ADR 0006).**
   - Usuario del sistema con rol `receiver` en el alcance de la OD: se identifica con su **PIN personal** de 4 a 6 dígitos, que define en «Perfil» y se guarda con PBKDF2 como la contraseña. Tras 5 intentos fallidos el PIN se bloquea 15 minutos (configurable).
   - Persona externa: nombre, tipo y número de documento, cargo y servicio.
3. **Firma manuscrita** en lienzo, guardada en SVG y PNG en R2 privado.
4. **Evidencia:** hora del servidor, quién presentó la entrega, IP, navegador, versión de la política de firma y el **SHA-256 del JSON canónico** de la OD completa (activo, ejecución, equipos, lecturas, reprocesos, aceptación, fotos con su SHA-256, receptor y SHA-256 de la firma). El JSON queda guardado tal cual para poder recalcular el hash. La OD pasa a CERRADA en la misma transacción.
5. **Acta PDF con Browser Run**, usando `quickAction("pdf")` del binding. Cambio frente al plan: en lugar de una cola, el acta se genera **en segundo plano justo después de la firma** (`waitUntil`) y, si falla o se agotó la cuota diaria del plan gratuito (10 minutos de navegador, ADR 0014), **se reintenta al pedir el PDF**. Motivo: las versiones de preview no tienen consumidores de cola ni cron, y así el flujo 6 se puede probar en cada PR. El navegador no gasta CPU del Worker. La entrega y su hash no dependen del PDF.
6. **Verificación pública** en `/verificar/{código}`. El código es aleatorio, de 12 caracteres en base 32 (60 bits), distinto del consecutivo de la OD; adivinarlo no es práctico, así que no se agrega un límite de solicitudes por ahora. La página confirma activo, fecha, sede y que el hash coincide. **No muestra** nombre ni documento del receptor.
7. **Rechazo:** el receptor rechaza con motivo; la OD vuelve a REPROCESO con un intento nuevo y se miden de nuevo **todos** los puntos. Por defecto **no** gasta uno de los reprocesos permitidos (`handover.rejection_counts_as_rework = false`, configurable).
8. **Adendas:** Coordinación, Administración o Biomédica agregan correcciones a una OD CERRADA. El acta y su hash no cambian; la verificación pública dice cuántas adendas hay y su fecha.
9. **Política de firma electrónica** versionada (Ley 527 de 1999, Decreto 2364 de 2012). El Administrador publica versiones nuevas; la vigente se muestra antes de firmar y queda en el acta. La semilla trae un texto «EJEMPLO — validar con el área jurídica».
10. **Geolocalización:** apagada (`handover.geolocation = false`).
11. **La firma necesita señal:** la hora y el hash son del servidor. Sin conexión, la pantalla lo dice.

## Consecuencias
- Tablas nuevas: `handovers` y `addenda` (solo inserción), `handover_certificates` y `signature_policies`; columnas de bloqueo del PIN en `users`.
- La bandeja «Entregas» del receptor y el contador «Por entregar» de Mi turno muestran las OD en PENDIENTE_ENTREGA de su alcance.
- Las fuentes Atkinson del acta van incrustadas en el paquete del Worker (`src/worker/pdf/fonts`, ~70 KB): el PDF no depende de que Browser Run descargue archivos de la aplicación.
- E2E: `npm run e2e` siembra una D1 local, levanta `cf dev` (Browser Run local con Chrome) y corre los flujos 2, 3, 4 y 6; la CI lo ejecuta en cada PR sin subir reportes ni trazas.
