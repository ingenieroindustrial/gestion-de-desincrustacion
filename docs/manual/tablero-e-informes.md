# Tablero, informes y notificaciones · Coordinación, Calidad, Gerencia y Administración

Guía de la Fase 4 (ADR 0024).

## Tablero
Abra **Tablero** en el menú.
- **Filtros** en una sola fila: periodo (4, 8 o 13 semanas), sede, servicio, tipo de activo y cuadrilla. Los filtros quedan en la dirección, así que puede compartir el enlace.
- **Indicadores del periodo:** cada tarjeta muestra el valor, la meta (con la marca «ejemplo» si aún no la validó el Comité de Infecciones), la variación frente al periodo anterior y la tendencia semanal.
- **Situación actual:** vencidas abiertas por antigüedad, firmas pendientes, equipos no aptos, escaladas, tiempo de ciclo y cobertura.
- **Ver órdenes** en cualquier cifra abre la lista de órdenes que la forman; el código de cada orden abre su detalle completo con lecturas, equipos, acta y bitácora.
- Debajo: gráfico p de conformidad ATP, mapa de calor por servicio, puntos críticos, Pareto de novedades, distribución RLU por punto y el plano en vivo por piso.
- La línea «Actualizado» dice qué tan frescos están los datos. Se recalculan cada 15 minutos y cada vez que alguien abre el tablero.

## Sala de situación
**Tablero → Sala de situación** muestra indicadores, plano en vivo y pendientes en pantalla oscura. Rota cada 20 segundos; **Pausar rotación** la detiene y **Pantalla completa** la ocupa toda. **Salir** vuelve al tablero.

## Informes
Abra **Informes**.
- **Informe mensual:** elija mes y sede. Compara con el mes anterior, muestra servicios, Pareto, puntos críticos y no conformidades aceptadas. Registre las **acciones de mejora** en el formulario; quedan en la bitácora. **Imprimir informe** usa la impresora del navegador (tamaño A4).
- **Exportaciones:** **Lecturas ATP en Excel** o **en CSV** del rango elegido, y **Actas de entrega en ZIP** (hasta 500 por archivo). Los archivos se arman en su equipo.

## Notificaciones
La **campana** de la barra superior dice cuántas notificaciones faltan por leer y abre el centro de notificaciones. Allí puede marcarlas como leídas una a una o todas.
En **Perfil → Notificaciones** elija qué tipos quiere recibir. El resumen diario llega a la hora configurada (06:30 por defecto). No hay avisos por correo ni notificaciones del sistema operativo por ahora.

## Configuración (Administrador)
**Configuración** en el menú tiene tres pestañas:
- **Parámetros:** todos los valores operativos (estados de equipos, motivos de novedad, plazos de alertas, hora del resumen, etc.). Cada cambio crea una versión nueva con historial; si otra persona lo cambió antes, la pantalla lo avisa.
- **Metas:** la meta de cada indicador. Las sembradas dicen «EJEMPLO — validar con el Comité de Infecciones».
- **Bandas ATP:** los umbrales de conformidad y precaución por punto de control. Una banda nueva aplica a las lecturas que se tomen desde ese momento.
