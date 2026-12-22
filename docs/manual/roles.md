# Roles y permisos

Cada persona entra con su **usuario y contraseña**, que le crea el Administrador en **Usuarios** (ADR 0016). No hay usuarios compartidos por rol. Una persona puede tener varios roles, y cada rol se puede limitar a una sede o un servicio.

| Rol | Pantallas | Qué puede hacer |
|---|---|---|
| **Administrador** | Todas | Todo lo de los demás roles (ADR 0026). Además, usuarios, configuración y política de firma. |
| **Coordinación de desincrustación** | Tablero, Programación, Órdenes, Seguimiento, Ronda, Informes, Catálogo | Mantiene los inventarios de habitaciones y equipos, genera y confirma la programación del mes, crea, reprograma y cancela órdenes, marca visitas, llena y firma rondas. |
| **Biomédico** | Tablero, Programación, Órdenes, Seguimiento, Ronda, Informes | Mantiene los inventarios, marca visitas realizadas o pendientes, llena la ronda con la luminometría y recoge las firmas. Trabaja sin conexión. |
| **Calidad y Epidemiología** | Tablero, Órdenes, Ronda, Informes, Catálogo, Configuración | Consulta, y ajusta parámetros y metas. |
| **Gerencia** | Tablero, Informes | Consulta indicadores e informes. |

GRUPO ELITE hace la limpieza y no necesita usuario. Quien recibe o revisa firma en la pantalla de Biomédica o Coordinación.

Los roles Operario, Verificador, Receptor y Solicitante ya no se asignan (ADR 0028).

Si se olvida la contraseña, el Administrador asigna una nueva. Tras 5 intentos fallidos, la cuenta queda bloqueada 15 minutos o hasta que el Administrador la desbloquee.
