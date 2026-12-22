# Roles y permisos

Cada persona entra con su **usuario y contraseña**, que le crea el Administrador en **Administración → Usuarios** (ADR 0016). No hay usuarios compartidos por rol. Una persona puede tener varios roles, y los de piso pueden limitarse a una sede o un servicio.

| Rol | Pantallas | Qué puede hacer |
|---|---|---|
| **Administrador** | Todas | Todo lo de los demás roles (ADR 0026). Además, crea usuarios, asigna roles y contraseñas, desbloquea cuentas, edita el catálogo, la configuración, las bandas ATP y la política de firma. |
| **Coordinación de desincrustación** | Tablero, Programación, Órdenes, Seguimiento, Catálogo, Solicitudes, Informes | Programa órdenes una a una, por plan masivo o desde Excel; asigna, reprograma, cancela y deshace lotes. Aprueba o rechaza solicitudes. Resuelve escalamientos y reprograma lo no ejecutado. |
| **Biomédico** | Mi turno, Entregas, Perfil (celular) | Registra la ejecución, el estado de los equipos, las fotos y las lecturas ATP; pide relimpieza; reverifica equipos no aptos; hace la entrega con la firma del receptor. Trabaja sin conexión. |
| **Receptor** | Entregas, Perfil | Recibe la habitación o el equipo y firma con su PIN. Consulta las entregas de su servicio. |
| **Solicitante** (jefe de servicio) | Solicitudes | Pide desincrustaciones fuera del plan para su servicio y sigue su estado. |
| **Calidad y Epidemiología** | Tablero, Órdenes, Catálogo, Informes, Configuración | Consulta indicadores, órdenes e informes. Ajusta parámetros y metas. |
| **Gerencia** | Tablero, Informes | Consulta indicadores e informes. |
| **Operario de desincrustación** | Ninguna | Hace la limpieza física. No usa la aplicación (ADR 0022). |
| **Verificador de luminometría** | Ninguna | Rol reservado: hoy las lecturas las registra Biomédica (ADR 0022). |

Si se olvida la contraseña, el Administrador asigna una nueva. Tras 5 intentos fallidos, la cuenta queda bloqueada 15 minutos o hasta que el Administrador la desbloquee.
