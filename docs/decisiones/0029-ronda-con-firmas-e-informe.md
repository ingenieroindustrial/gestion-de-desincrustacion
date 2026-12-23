# 0029 · Ronda actividades desincrustación: formato, luminometría, firmas e informe

- **Estado:** aceptada (22/12/2026). Reemplaza el ADR 0003 (bandas) y la entrega y el acta del ADR 0023. Ajusta §4.3 a §4.6. El encabezado lo agrega el ADR 0047
- **Origen:** pedidos de Andrés: el formato en papel «sin encabezado», «permitir generar un informe con el estilo de ese formato», «Revisado por permite la firma digital» y que lo marcado como realizado «viaje al informe», por la fecha en que se marcó

## Decisión
1. Cada orden tiene como máximo una **ronda** (`rounds`) con los campos del formato: fecha, horas, ubicación, equipos revisados (serie, estado físico y funcional, número de reporte), observaciones, luminometría por superficie y conexión de los equipos con batería.
2. **Luminometría:** valor en RLU y **Cumple / No cumple** marcado por la persona. Si no cumple, se puede registrar una segunda medición; el informe muestra las dos. Si el Comité define un límite, se escribe en **Configuración → Límite de luminometría** y la aplicación propone el resultado; la persona lo confirma. Se retiran las bandas.
3. **Toda visita realizada entra sola en el informe de rondas**, en el día en que se realizó, aunque no tenga ronda. Desde ahí se abre la visita y se registra la luminometría, con la fecha ya puesta. El informe separa las que no tienen mediciones.
4. Se puede **guardar por partes**: por ejemplo, solo la luminometría. Para firmar deben estar las horas, el estado de todos los equipos y la respuesta sobre la batería.
5. **Tres firmas manuscritas en pantalla:** entregado por, recibido por y revisado por. Cada una guarda nombre, cargo, hora y el SHA-256 del contenido que la persona vio. Con las de entrega y recibido la orden queda CERRADA; la de revisión puede llegar después.
6. Una ronda con firmas no se edita. Antes del cierre se pueden **quitar las firmas** con un motivo; quedan anuladas, no borradas. Después del cierre solo hay **adendas**.
7. **El informe** reproduce la cuadrícula del formato, una hoja por ronda, y se imprime o se guarda en PDF desde el navegador. Se retiran Browser Run, el PIN del receptor y la verificación pública por QR.
8. Se llena y se firma **sin señal**: queda en la cola del dispositivo y se envía al volver.

## Consecuencias
- El estado físico y funcional es opcional en la base (`round_equipment`) y obligatorio para firmar.
- La firma identifica por nombre, cargo y trazo. El área jurídica debe validar el texto de la política, que sigue siendo EJEMPLO.
