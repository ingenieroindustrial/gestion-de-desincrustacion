# Entrega y acta · Biomédica, receptores y Coordinación

Guía de la Fase 3 (ADR 0023). La orden llega a la entrega cuando la luminometría queda conforme, o cuando Coordinación acepta la no conformidad.

## Antes de empezar: el PIN del receptor
Cada receptor del servicio define su PIN en **Perfil → PIN para recibir entregas**:
- De 4 a 6 dígitos, sin repetidos (1111) ni secuencias (1234). Se confirma con la contraseña.
- Equivale a su firma: no lo comparta.
- Tras 5 intentos fallidos el PIN se bloquea 15 minutos. Ambos valores son configurables.

Si el receptor no tiene usuario o no tiene PIN, se le identifica con su documento.

## Entregar (Biomédica, en el celular)
1. Abra la orden desde **Mi turno** o desde **Entregas** y toque **Entregar al servicio**.
2. **Resumen.** Muéstrele al receptor la ejecución, las lecturas del último intento, los equipos y, si aplica, la no conformidad aceptada y los rechazos anteriores.
3. **Quién recibe.**
   - *Usuario con PIN:* elija al receptor y gire el equipo para que escriba su PIN.
   - *Con documento:* nombre, tipo y número de documento, cargo y servicio.
4. **Firma.** El receptor lee el texto de aceptación (puede abrir la política completa), marca la aceptación y firma sobre la línea con el dedo o el lápiz. **Limpiar firma** borra y deja firmar de nuevo.
5. Toque **Firmar y cerrar la orden**. La orden queda CERRADA con la hora del servidor y el resumen criptográfico (SHA-256).

La firma necesita señal: la hora y el resumen los fija el servidor. Sin conexión la pantalla lo avisa y el botón queda inactivo.

## El acta
- Al firmar se ve el **código de verificación** (por ejemplo `40S8-60TR-HMNM`), su QR y el resumen SHA-256.
- **Abrir el acta en PDF** descarga el acta. Si todavía se está generando (o se agotó el cupo diario del navegador del plan gratuito), el mismo botón la genera de nuevo más tarde; la entrega ya quedó firmada.
- Cualquiera puede escanear el QR o abrir `/verificar/<código>` sin ingresar. La página confirma activo, sede, servicio, fecha, versión de la política y si el contenido coincide con el resumen guardado. **No** muestra el nombre ni el documento de quien recibió.

## Rechazar la entrega
En el resumen, **Rechazar la entrega** pide el motivo (y, opcional, quién rechaza). La orden vuelve a **Reproceso**: Biomédica ve el motivo, registra la relimpieza y mide de nuevo **todos** los puntos. Por defecto el rechazo no gasta uno de los reprocesos permitidos (configurable).

## Adendas
Una orden cerrada no se modifica. Coordinación, Administración o Biomédica agregan una **adenda** con motivo y corrección desde la pantalla de la entrega. El acta y su resumen no cambian; la verificación pública indica cuántas adendas hay y su fecha.

## Bandeja «Entregas»
Receptores y Biomédica ven las órdenes pendientes de entrega de su alcance, con la hora desde que están listas.

## Política de firma (Administrador)
**Administración → Política de firma** muestra la versión vigente y permite publicar una nueva (título, texto y texto de aceptación). Las actas ya firmadas conservan la versión con la que se firmaron. El texto sembrado es «EJEMPLO — validar con el área jurídica».
