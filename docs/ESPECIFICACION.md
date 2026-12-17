# TRAZA · Plataforma de Desincrustación y Luminometría

> **Documento de encargo para Claude Code.** Aquí están el contexto del negocio, el alcance funcional, la dirección de diseño, la arquitectura en Cloudflare y el plan por fases. Léelo completo antes de escribir una sola línea de código.
>
> Nombre clave: **Traza** (de *trazabilidad* y de la *traza* de ATP que mide el luminómetro). Se puede cambiar.

---

## 0. Cómo debes trabajar (instrucciones para Claude Code)

1. **Lee todo el documento.** Después, en **una sola tanda**, hazme las preguntas de la sección 14. Si alguna queda sin respuesta, usa el valor por defecto indicado allí y regístralo como decisión en `docs/decisiones/`.
2. **Crea `CLAUDE.md`** en la raíz (máximo ~150 líneas): resumen del producto, comandos (dev, test, deploy, migraciones), convenciones, glosario español → código y enlace a este documento, que vivirá en `docs/ESPECIFICACION.md`.
3. **Trabaja por fases (sección 12).** En cada fase: entra en modo plan, preséntame el plan, espera mi aprobación, implementa y cierra con la "Definición de terminado" (sección 13).
4. **Skills y herramientas obligatorias:**
   - Plugin **Cloudflare** (`cloudflare@cloudflare`). Consulta sus skills antes de tocar configuración o infraestructura, en especial `cf-cli`, `workers-best-practices`, `frameworks-on-cloudflare`, `cloudflare-app-bootstrap`, `cloudflare-email-service` y `cloudflare-one` (Cloudflare Access). Usa su MCP de documentación cuando dudes de una API.
   - Skill **Impeccable** para todo lo que sea interfaz. Antes de cerrar cualquier fase con UI, ejecuta `/impeccable critique` y `/impeccable audit` y corrige los hallazgos.
   - **Playwright MCP** para *mirar* lo que construyes. Cada pantalla nueva se revisa en 390 px (teléfono), 820 px (tablet) y 1440 px (escritorio), con capturas adjuntas al PR.
5. **No inventes reglas clínicas.** Umbrales de RLU, frecuencias, protocolos, puntos de control y metas se **parametrizan**; los define Calidad / Comité de Infecciones. Siembra valores de ejemplo marcados como tales.
6. **Calidad sobre velocidad:** TypeScript estricto, pruebas desde el primer día, commits convencionales pequeños, un PR por funcionalidad con capturas.
7. Si algo de este documento es técnicamente inviable o existe una opción claramente mejor, **dilo y propón la alternativa** antes de implementar.
8. Háblame en español.

---

## 1. Contexto del negocio

### 1.1 El proceso

En la clínica existe un proceso llamado **desincrustación**: un equipo especializado hace una **limpieza profunda** (más exhaustiva que la limpieza rutinaria o la desinfección concurrente) de **habitaciones** y **equipos biomédicos** de toda la clínica. Después de la limpieza se toman **luminometrías** (pruebas de bioluminiscencia de ATP) en **puntos de control específicos** para verificar de forma objetiva que no queda materia orgánica.

**Objetivos del proceso:** disminuir las infecciones asociadas a la atención en salud (IAAS), mejorar la estancia y la calidad del servicio, y contar con evidencia trazable para auditorías, habilitación y acreditación.

### 1.2 Cómo funciona la luminometría (lo que la app debe respetar)

- Se frota un hisopo sobre la superficie, se activa y se lee en un **luminómetro**. El resultado sale en segundos en **RLU** (*Relative Light Units*). **Más RLU = más materia orgánica = más sucio.**
- **No existe un umbral único universal.** Cada fabricante (3M/Neogen Clean-Trace, Hygiena, Kikkoman, etc.) tiene su propia escala y **los RLU no son comparables entre marcas**. Cada institución fija sus umbrales, idealmente por categoría de superficie (cercanas al paciente vs. áreas comunes).
- La distribución de RLU es muy sesgada (aparecen lecturas de decenas de miles). Por eso los indicadores usan **mediana y percentil 90**, no solo promedio.
- Los luminómetros requieren **verificación/calibración** periódica y los hisopos tienen **lote y vencimiento**.

### 1.3 Glosario y nombres en código

El código (identificadores, tablas, endpoints) va en **inglés**; la interfaz, en **español de Colombia**.

| Término (UI) | En código | Definición |
|---|---|---|
| Desincrustación | `deep_clean` | Limpieza profunda programada de un activo |
| Orden de desincrustación (OD) | `work_order` | Unidad de trabajo: un activo, una fecha, un resultado. Código legible `DES-2026-000123` |
| Activo | `asset` | Habitación o equipo biomédico |
| Punto de control | `checkpoint` | Superficie específica donde se mide ATP (p. ej., baranda de cama) |
| Plantilla de puntos | `checkpoint_template` | Conjunto de puntos por tipo de activo, versionado |
| Protocolo | `protocol` | Pasos de limpieza (checklist) por tipo de activo, versionado |
| Lectura ATP | `atp_reading` | Valor RLU en un punto, en un intento |
| Bandas / umbrales | `threshold_set` | Límites conforme / precaución / no conforme por modelo de luminómetro y categoría de superficie |
| Reproceso | `rework` | Relimpieza y nueva lectura de los puntos no conformes |
| Verificación biomédica | `biomed_check` | Revisión funcional del equipo por el biomédico tras la limpieza |
| Entrega | `handover` | Recepción del activo con firma de quien lo recibe |
| Acta de entrega | `handover_certificate` | PDF con la evidencia de la entrega y código de verificación |
| Novedad | `issue` | Motivo por el que una OD no se pudo ejecutar |
| Cuadrilla | `crew` | Grupo de operarios de desincrustación |
| Plan de programación | `schedule_plan` | Regla de recurrencia que genera OD en lote |
| Servicio / área | `unit` | Unidad funcional (UCI Adultos, Urgencias…) con nivel de riesgo |

---

## 2. Usuarios y roles

Permisos por rol **y por alcance** (sede / servicio). La autorización siempre se valida en el servidor.

| Rol | Quién es | Puede |
|---|---|---|
| Administrador | TI / líder del proceso | Todo: usuarios, roles, catálogo, configuración |
| Coordinador(a) de desincrustación | Líder del equipo | Programar (manual y masivo), asignar, reprogramar, autorizar reprocesos extra, ver todo su alcance |
| Operario(a) de desincrustación | Equipo de limpieza | Ver su turno, ejecutar OD, registrar novedades, capturar la firma del receptor |
| Verificador(a) de luminometría | Operario, Calidad o Epidemiología (configurable) | Registrar lecturas ATP. **Opción de segregación:** quien limpió no puede medir esa misma OD |
| Biomédico(a) | Ingeniería biomédica | Bandeja de verificaciones, checklist funcional, apto / no apto |
| Receptor(a) | Jefe de enfermería / líder del servicio | Revisar la entrega y firmar. Puede no tener cuenta (ver §4.6) |
| Calidad / Epidemiología | Comité de Infecciones | Tableros, informes, configuración de bandas, metas y plantillas; aceptar no conformidades excepcionales |
| Gerencia | Dirección | Solo tablero e informes |
| Solicitante | Cualquier jefe de servicio | Pedir una desincrustación ad hoc (alta de paciente aislado, brote, derrame) |

---

## 3. Flujo de una orden (máquina de estados)

```mermaid
stateDiagram-v2
    [*] --> PROGRAMADA
    PROGRAMADA --> ASIGNADA: asignar cuadrilla u operario
    PROGRAMADA --> CANCELADA: cancelar con motivo
    ASIGNADA --> EN_EJECUCION: iniciar tras escanear QR
    ASIGNADA --> NO_EJECUTADA: registrar novedad
    NO_EJECUTADA --> PROGRAMADA: reprogramar
    EN_EJECUCION --> PENDIENTE_LUMINOMETRIA: finalizar limpieza
    PENDIENTE_LUMINOMETRIA --> REPROCESO: algún punto no conforme
    REPROCESO --> PENDIENTE_LUMINOMETRIA: relimpieza terminada
    REPROCESO --> ESCALADA: supera el máximo de intentos
    ESCALADA --> REPROCESO: coordinador autoriza intento extra
    ESCALADA --> PENDIENTE_ENTREGA: calidad acepta la no conformidad
    PENDIENTE_LUMINOMETRIA --> PENDIENTE_VERIFICACION_BIOMEDICA: todo conforme y requiere biomédico
    PENDIENTE_LUMINOMETRIA --> PENDIENTE_ENTREGA: todo conforme
    PENDIENTE_VERIFICACION_BIOMEDICA --> PENDIENTE_ENTREGA: apto
    PENDIENTE_VERIFICACION_BIOMEDICA --> NO_APTO: no apto
    NO_APTO --> PENDIENTE_VERIFICACION_BIOMEDICA: reverificar tras mantenimiento
    PENDIENTE_ENTREGA --> CERRADA: firma del receptor
    PENDIENTE_ENTREGA --> REPROCESO: receptor rechaza
    CERRADA --> [*]
```

Reglas:

- La máquina de estados vive en `src/shared/` como módulo puro, con pruebas de cada transición, y la usan cliente y servidor.
- **VENCIDA** no es un estado: es una marca derivada (la ventana terminó y la OD no está cerrada).
- Cada transición registra quién, cuándo, desde qué dispositivo y el motivo cuando aplique.
- Una OD **CERRADA es inmutable**. Las correcciones se hacen como **adenda** firmada que referencia el registro original.
- Si el tipo de activo no requiere verificación biomédica, ese estado se salta. Por defecto: equipos sí, habitaciones configurable.
- Máximo de intentos de reproceso configurable (por defecto 2). Al superarlo, la OD pasa a ESCALADA y se notifica a Coordinación y Calidad.
- Desde ESCALADA hay dos salidas: el Coordinador autoriza un intento adicional, o Calidad **acepta la no conformidad** con justificación obligatoria (por ejemplo, necesidad clínica de la cama). Esa entrega queda marcada y cuenta en los indicadores.
- NO_APTO marca el equipo como **fuera de servicio** en el catálogo hasta su reverificación.

---

## 4. Módulos funcionales

### 4.1 Catálogo maestro

- **Estructura física:** sedes → edificios/pisos → servicios (con nivel de riesgo: crítico / semicrítico / no crítico) → habitaciones.
- **Habitaciones:** código, nombre, servicio, tipo (individual, compartida, aislamiento, UCI, quirófano…), número de camas, estado.
- **Equipos biomédicos:** código interno, n.º de activo fijo, serial, marca, modelo, tipo de equipo, servicio actual, criticidad, biomédico responsable, estado (en servicio / fuera de servicio / baja).
- **Tipos de activo:** cada uno con su plantilla de puntos de control, su protocolo, duración estándar (min), frecuencia sugerida y si requiere verificación biomédica.
- **Plantillas de puntos de control (versionadas):** nombre del punto, categoría de superficie (cercana al paciente / alto contacto / ambiental), **foto de referencia** de dónde se pasa el hisopo, orden.
- **Protocolos (versionados):** pasos del checklist, obligatorios u opcionales.
- **Productos de limpieza y desinfección:** nombre, principio activo, concentración, tiempo de contacto, registro sanitario.
- **Luminómetros:** marca, modelo, serial, última verificación/calibración, vencimiento. **Un luminómetro vencido no se puede usar** (bloqueo con mensaje claro). Opción: verificación diaria con control positivo antes del primer uso del día.
- **Lotes de hisopos:** marca, lote, vencimiento (bloqueo si está vencido).
- **Cuadrillas y turnos:** miembros, horario, capacidad (minutos por turno).
- **Etiquetas QR:** cada activo tiene un token QR único. Generar hojas de etiquetas imprimibles (PDF) por servicio, con el código legible bajo el QR.
- **Importación masiva** del catálogo desde Excel con plantilla descargable, validación fila por fila y previsualización.

### 4.2 Programación

**Manual (individual):** activo, fecha, ventana horaria, tipo (programada / terminal por alta / aislamiento / brote / solicitud), prioridad, cuadrilla u operario, notas.

**Masiva por reglas (planes):**

1. Seleccionar activos: por servicio, tipo, nivel de riesgo, lista o filtro guardado.
2. Definir la recurrencia: cada N días, días de la semana o mensual (internamente RRULE), con fecha de inicio y fin.
3. Distribuir la carga: balancear por día según la capacidad de las cuadrillas, evitar domingos y festivos de Colombia (configurable) y respetar las ventanas de cada servicio.
4. **Previsualizar** en calendario con densidad por día, sobrecargas y conflictos (activo ya programado, activo fuera de servicio).
5. Confirmar: todas las OD se generan en una transacción con un **id de lote** que permite **deshacer el lote completo**.

**Masiva por importación:** Excel/CSV con plantilla descargable → validación con errores legibles por fila ("Fila 14: el código HAB-312 no existe en el catálogo") → previsualización → confirmar → deshacer lote.

**Acciones masivas:** reasignar, mover N días, cambiar ventana, cancelar con motivo.

**Vistas:**

- Calendario mes / semana / día con arrastrar y soltar.
- Línea de tiempo por cuadrilla (tipo Gantt) para ver la carga del día.
- Tabla con filtros guardados, ordenamiento, selección múltiple y virtualización.
- **Plano vivo por piso** (ver §5.5).

**Solicitudes ad hoc:** un jefe de servicio pide una desincrustación; entra a una cola del Coordinador, que la aprueba y programa en un clic.

**Festivos de Colombia:** calculados (Ley Emiliani + Semana Santa) con una librería mantenida o con una tabla administrable.

### 4.3 Ejecución en campo (móvil/tablet primero, funciona sin conexión)

- **Mi turno:** OD asignadas hoy, ordenadas por prioridad y ubicación, con el estado de sincronización siempre visible.
- **Escanear el QR** del activo para abrir su OD. Si el QR no corresponde a la OD seleccionada, avisar: evita limpiar o medir el activo equivocado. Alternativa manual: buscar por código.
- **Iniciar** (marca de tiempo) → checklist del protocolo → producto usado y lote → **fotos antes/después** (comprimidas en el cliente, guardadas en R2) → observaciones → **finalizar limpieza**.
- **Registrar novedad:** motivos de catálogo (habitación ocupada, paciente en aislamiento, equipo en uso, falta de insumos, acceso negado, otro). La OD queda lista para reprogramar con una fecha sugerida.
- **Sin conexión:** el flujo de campo completo funciona offline. Las acciones se guardan en una cola local (IndexedDB) y se sincronizan al volver la señal, con clave de idempotencia por acción. Se guardan dos tiempos: `captured_at` (dispositivo) y `received_at` (servidor). En caso de conflicto gana el servidor y se avisa al usuario.
- **Integridad de datos (ALCOA+):** no se permiten registros con fecha retroactiva mayor a X horas (configurable) sin justificación; todo registro es atribuible a un usuario autenticado.

### 4.4 Luminometría

- Por cada punto de la plantilla (versión congelada en la OD): **valor RLU** (entero), luminómetro (recordado entre lecturas), lote de hisopo y hora. Opcional: foto de la pantalla del luminómetro.
- **Captura rápida:** teclado numérico grande, avance automático al siguiente punto, foto de referencia del punto visible, deshacer la última lectura.
- **Evaluación automática** contra las bandas vigentes para ese **modelo de luminómetro** y esa **categoría de superficie**: `conforme` / `precaución` / `no conforme`. Calidad configura las bandas y quedan **versionadas** (cada OD guarda la versión usada).
- **Valores semilla de ejemplo** (marcados "EJEMPLO — validar con el Comité de Infecciones"):
  - Neogen/3M Clean-Trace: conforme ≤ 250 RLU; no conforme ≥ 251.
  - Hygiena, superficies cercanas al paciente: conforme ≤ 50; precaución 51–100; no conforme > 100.
  - Hygiena, áreas comunes: conforme ≤ 100; precaución 101–200; no conforme > 200.
- **Resultado de la OD:** conforme solo si todos los puntos son conformes. "Precaución" cuenta como conforme pero se resalta y se mide aparte (configurable). Si hay puntos no conformes → **reproceso solo de esos puntos** (nuevo intento: relimpieza + nueva lectura).
- **Historial del punto:** junto a cada lectura, una mini serie con las últimas mediciones de ese mismo punto en ese mismo activo.
- **Segregación de funciones** (configurable): quien ejecutó la limpieza no puede registrar la luminometría de esa OD.

### 4.5 Verificación biomédica

- **Bandeja del biomédico:** pendientes de su alcance, ordenadas por antigüedad, con alerta si superan X horas.
- **Checklist funcional configurable por tipo de equipo:** enciende, autodiagnóstico correcto, alarmas audibles, sin daño por químicos, cables y sensores íntegros, etiqueta de mantenimiento vigente.
- **Resultado:** `apto` / `apto con observaciones` / `no apto`. "No apto" marca el equipo **fuera de servicio**, notifica y bloquea la entrega hasta una nueva verificación.
- **Firma del biomédico:** confirmación con su sesión más PIN personal (reautenticación); firma manuscrita opcional.

### 4.6 Entrega y firma digital

- **Pantalla de entrega** pensada para girar la tablet hacia el receptor: resumen legible de lo hecho, lecturas con su resultado, verificación biomédica y fotos.
- **Identificación del receptor:**
  - Si es usuario del sistema: se identifica con su PIN personal (evidencia más fuerte).
  - Si no lo es: nombre, tipo y número de documento, cargo y servicio.
- **Firma manuscrita** en lienzo a pantalla completa (Pointer Events, suavizado del trazo, soporte de lápiz y presión si existe), botón "Limpiar" y texto de aceptación visible antes de firmar.
- **Evidencia guardada:** hora del servidor, usuario del dispositivo, IP, agente de usuario, geolocalización (opcional y con consentimiento), firma en **SVG y PNG** en R2 y **hash SHA-256** del JSON canónico de la OD completa junto con la firma.
- **Acta de entrega en PDF** con el mismo sistema de diseño de la app y un **código QR de verificación** que abre `/verificar/{código}`: página pública que confirma autenticidad, fecha y activo **sin exponer datos personales**.
- **Rechazo:** el receptor puede rechazar con motivo y la OD vuelve a reproceso.
- **Marco legal (Colombia):** Ley 527 de 1999 y Decreto 2364 de 2012 (compilado en el DUR 1074 de 2015). La firma electrónica es válida si es confiable y apropiada para su propósito. Incluye una pantalla de administración para publicar la **política interna de uso de firma electrónica** que apruebe la clínica, y muestra su versión vigente en cada acta.

### 4.7 Tablero de control

**Filtros globales:** periodo, sede, servicio, tipo de activo, cuadrilla. Todo indicador permite **profundizar**: indicador → lista de OD → detalle de la OD.

| Indicador | Cálculo |
|---|---|
| Cumplimiento del programa | OD cerradas ÷ OD programadas del periodo (excluye canceladas con causa justificada; mostrar ambas versiones) |
| Oportunidad | OD cerradas dentro de su ventana ÷ OD cerradas |
| Conformidad ATP al primer intento | OD con todos los puntos conformes en el intento 1 ÷ OD con luminometría |
| Conformidad por punto | Puntos conformes ÷ puntos medidos |
| RLU mediana y P90 | Por servicio, tipo de activo, punto y modelo de luminómetro (nunca mezclar marcas en un mismo cálculo) |
| Tasa de reproceso | OD con ≥ 1 reproceso ÷ OD con luminometría |
| Intentos hasta conformidad | Promedio de intentos por OD conforme |
| Tiempo de ejecución | Mediana (fin − inicio) frente al estándar del tipo de activo |
| Tiempo de ciclo | Mediana (firma − inicio) |
| Vencidas abiertas | Conteo y antigüedad (0–24 h, 1–3 días, > 3 días) |
| Cobertura | Activos con desincrustación vigente según su frecuencia ÷ activos que la requieren |
| Novedades | Pareto por motivo |
| Biomédica | Pendientes > X h; % de no aptos |
| Firmas pendientes | OD en PENDIENTE_ENTREGA > X h |
| Puntos calientes | Top 10 puntos con mayor tasa de no conformidad (con un n mínimo de lecturas para evitar ruido) |
| No conformidades aceptadas | Entregas excepcionales autorizadas por Calidad |

Cada indicador muestra su **meta** (configurable), el valor actual, la variación frente al periodo anterior y una mini tendencia.

**Visualizaciones obligatorias:**

- **Gráfico de control (p-chart)** semanal de conformidad al primer intento, con límites de control. Es el lenguaje de los comités de calidad.
- **Mapa de calor** servicio × semana.
- **Plano vivo por piso** coloreado por última luminometría o por estado.
- **Pareto** de novedades y de puntos calientes.
- Distribución de RLU por punto (box o strip plot) en escala logarítmica.
- Nada de tortas ni donas decorativas.

**Modo sala de situación:** pantalla completa, tema oscuro, autorrefresco y rotación entre vistas, para un monitor en la oficina de Calidad o del equipo de desincrustación.

**Rendimiento:** los indicadores se calculan sobre **tablas de agregados diarios** que actualizan colas y cron, no sobre datos crudos en cada carga.

### 4.8 Exportaciones e informes

- **Programación:** Excel (.xlsx con formato: encabezados, filtros, anchos, opción de una hoja por semana o por servicio), PDF imprimible (vista calendario y vista lista), CSV y calendario `.ics` por cuadrilla.
- **Resultados de luminometría:** dataset crudo para análisis (CSV / Excel).
- **Actas:** individual en PDF y paquete ZIP por periodo o servicio.
- **Informe mensual de gestión** en PDF para el Comité de Infecciones: indicadores, tendencias, puntos calientes, novedades y un espacio para acciones de mejora.
- Las exportaciones pesadas se generan en segundo plano (cola) y se notifican con un enlace firmado que expira.

### 4.9 Notificaciones

- Centro de notificaciones en la app + correo (Cloudflare Email Service). WhatsApp queda para una fase futura.
- Eventos: OD asignada, OD por vencer y vencida, luminometría no conforme, escalamiento, verificación biomédica pendiente, equipo no apto, firma pendiente, luminómetro o lote de hisopos por vencer, solicitud ad hoc nueva.
- **Resumen diario** al Coordinador a las 6:30 a. m. hora de Colombia (configurable).
- Cada usuario elige qué recibe y por qué canal.

### 4.10 Auditoría

- Bitácora **solo de inserción**: actor, acción, entidad, antes/después (diff JSON), hora, IP e id de solicitud.
- **Línea de tiempo por OD** y **hoja de vida de limpieza por activo** (todas sus OD, lecturas, fotos y entregas).
- El catálogo usa borrado lógico; los registros operativos nunca se borran.

### 4.11 Configuración

Bandas de RLU, frecuencias, motivos de novedad, protocolos, plantillas, metas de indicadores, festivos, turnos, máximo de reprocesos, segregación de funciones, fotos obligatorias sí/no, geolocalización sí/no, horas límite para alertas, ventana de registro retroactivo y textos legales. **Todo cambio de configuración queda versionado y auditado.**

### 4.12 Transversales

- **Búsqueda global** (Ctrl/Cmd + K) de activos, OD y usuarios por código o nombre.
- **Atajos de teclado** para el Coordinador en calendario y tabla.
- **Ayuda contextual** breve en cada pantalla y un manual de usuario dentro de la app.
- **Sin datos de pacientes.** La app no guarda nombres ni documentos de pacientes. Si hace falta, solo una marca de "aislamiento" y el tipo de precaución.

---

## 5. Dirección de diseño

> Requisito explícito del cliente: **un diseño espectacular pero funcional, que no parezca hecho con IA.** Esta sección es tan obligatoria como los requisitos funcionales.

### 5.1 Concepto: "instrumento de precisión"

La app debe sentirse como un **instrumento clínico calibrado**, no como una plantilla de SaaS. Referencias de espíritu (no de copia): interfaces de equipos de laboratorio, cuadernos de laboratorio, señalética suiza, el diseño industrial de Dieter Rams y las carátulas de instrumentos de medición. Densidad de información alta pero tranquila, jerarquía tipográfica clara, números protagonistas.

La metáfora de marca sale de la propia prueba: la luminometría funciona con **luciferasa**, la enzima de las luciérnagas. El acento de marca es un **verde luciferina**, usado poco y con intención, como un resaltador sobre papel de laboratorio.

### 5.2 Paleta (tokens en variables CSS)

Tema claro "papel y tinta" para el trabajo diario; tema oscuro para el modo sala de situación.

| Token | Valor | Uso |
|---|---|---|
| `--paper` | `#F3F1EC` | Fondo |
| `--paper-sunk` | `#E9E6DF` | Zonas hundidas, filas alternas |
| `--ink` | `#16181B` | Texto principal |
| `--graphite` | `#5B6068` | Texto secundario |
| `--rule` | `#D5D1C8` | Líneas de 1 px (en lugar de sombras) |
| `--luciferin` | `#D7F75B` | Acento de marca. **Solo como relleno** detrás de texto `--ink` (selección, foco, elemento activo, "en vivo"). Nunca como color de texto sobre papel |
| `--ok` | `#17714A` | Conforme |
| `--caution` | `#8A5700` | Precaución |
| `--fail` | `#C23A1A` | No conforme |
| `--info` | `#1F4E8C` | Enlaces e información |
| `--night` | `#0E1012` | Fondo del modo sala de situación |

Reglas: el estado **nunca** se comunica solo con color (siempre icono + texto). Verifica el contraste AA de cada combinación real y ajusta tonos si alguna falla.

### 5.3 Tipografía

- **Atkinson Hyperlegible Next** (UI y títulos) y **Atkinson Hyperlegible Mono** (RLU, códigos, horas, tablas numéricas), autoalojadas con Fontsource.
- Razón: se diseñaron para maximizar la distinción entre caracteres. En un entorno con guantes, reflejos, prisa y usuarios con distintos niveles de lectura, confundir `1` con `l` o `0` con `O` en un código de equipo es un error real.
- Números tabulares (`font-variant-numeric: tabular-nums`) en toda cifra que se compare.
- Escala tipográfica modular en tokens; títulos con tracking ligeramente negativo; etiquetas pequeñas en mayúsculas espaciadas.
- Si propones otra combinación, justifícala con criterios equivalentes.

### 5.4 Lenguaje visual

- Esquinas casi rectas (radio de 2–4 px). Líneas finas de 1 px para separar. Sombras solo para capas flotantes (menús, diálogos).
- Retícula base de 4 px. Alineaciones exactas. Tablas densas con buena altura de fila.
- Iconografía: un solo set de trazo uniforme (Phosphor, peso regular). Nunca mezclar sets.
- Movimiento corto y con propósito (120–220 ms, salida suave). Respetar `prefers-reduced-motion`.
- Microinteracción distintiva: al registrar una lectura, el número "asienta" como en un instrumento y el marcador se desliza sobre la escala de bandas. Al cerrar una OD, la celda del activo en el plano emite un pulso breve en `--luciferin`.

### 5.5 Componentes firma (deben quedar excelentes)

1. **Lectura:** valor RLU grande en mono; debajo, una escala horizontal con las tres bandas y un marcador; etiqueta de resultado con icono; mini serie histórica del punto.
2. **Plano vivo:** cada piso como retícula de habitaciones generada desde el catálogo (opción futura: subir el plano SVG real). Cada celda muestra estado y última lectura; al tocarla, el detalle; al hacer clic, la hoja de vida.
3. **Hoja de vida del activo:** línea de tiempo vertical, estilo cuaderno de laboratorio, con cada OD, lecturas, fotos, verificaciones y firmas.
4. **Calendario de programación** con densidad por día, no un calendario de librería con estilos por defecto.
5. **Pantalla de firma:** horizontal, lienzo amplio, resumen arriba, texto legal claro.
6. **Indicador:** cifra + meta + variación + mini tendencia o mini gráfico de control. Nada de "icono dentro de un círculo de color con +12 %".

### 5.6 Prohibido (huele a IA)

- Degradados morados o azules, glassmorphism, brillos neón por todas partes.
- Inter, Roboto, Poppins, Montserrat o Geist como tipografía principal.
- Tarjetas genéricas con sombra y `rounded-2xl` para todo.
- Emojis en la interfaz. Ilustraciones genéricas de stock.
- "¡Bienvenido de nuevo! 👋" o heros de marketing dentro de una app interna.
- El tema por defecto de shadcn/ui sin rediseñar. Recharts o Chart.js con sus colores por defecto.
- Tableros con diez donas. Gráficos de torta.
- Texto de relleno: toda pantalla de demo usa los datos semilla realistas (sección 11).
- Toasts para todo: la confirmación aparece en el lugar donde ocurrió la acción.

### 5.7 Contextos de uso y accesibilidad

- **Operario:** teléfono o tablet, a menudo con guantes. Objetivos táctiles ≥ 48 px, acciones principales en la zona del pulgar, sin gestos de precisión, alto contraste, legible bajo luz fuerte.
- **Receptor:** tablet girada, lectura rápida, firma cómoda.
- **Coordinador, Calidad y Gerencia:** escritorio, alta densidad, uso de teclado.
- **WCAG 2.2 AA:** contraste, foco visible (anillo `--luciferin` con borde `--ink`), navegación completa por teclado, etiquetas para lectores de pantalla y mensajes de error que dicen qué pasó y cómo resolverlo.

### 5.8 Textos de la interfaz

- Español de Colombia, profesional y directo. Botones en infinitivo ("Registrar lectura", "Firmar entrega"). Mensajes con trato de usted, cortos.
- Siempre los términos del glosario (§1.3).
- Formatos: fecha `dd/mm/aaaa`, hora de 24 h en registros, separador de miles con punto (`1.250 RLU`). Se muestra en `America/Bogota` y se guarda en UTC.
- Estados vacíos útiles: qué significa que esté vacío y qué hacer.

---

## 6. Arquitectura técnica

### 6.1 Principios

Una sola aplicación desplegada como **un Worker de Cloudflare con Static Assets** (SPA + API en el mismo despliegue). Tipos compartidos de punta a punta. Todo lo pesado se ejecuta en segundo plano.

### 6.2 Stack

| Capa | Elección |
|---|---|
| Runtime | Cloudflare Workers + Static Assets |
| CLI y configuración | **CLI `cf` 1.0** con `cloudflare.config.ts` (consulta la skill `cf-cli`). Si alguna pieza aún exige `wrangler.jsonc`, documenta la excepción en un ADR |
| Front-end | React + TypeScript estricto + Vite + `@cloudflare/vite-plugin` |
| Enrutamiento y datos | TanStack Router (rutas tipadas, división de código por rol) + TanStack Query |
| Tablas | TanStack Table con virtualización |
| Formularios | React Hook Form + Zod (esquemas compartidos con el servidor) |
| Estilos | Tailwind CSS v4 con **tokens propios** (§5.2), sin la paleta por defecto |
| Componentes accesibles | React Aria Components o Radix como primitivas sin estilo; el estilo es 100 % propio |
| Gráficos | visx / D3 con estilo propio |
| Arrastrar y soltar | dnd-kit |
| API | Hono + validación Zod + OpenAPI generado (`@hono/zod-openapi`) → cliente tipado |
| Base de datos | D1 (SQLite) con Drizzle ORM y migraciones versionadas |
| Archivos | R2 privado (fotos, firmas, PDF, exportaciones). Nunca binarios en D1 |
| Segundo plano | Queues (PDF, exportaciones, correos, importaciones grandes, agregados) |
| Tareas programadas | Cron Triggers (vencimientos, materialización de planes, agregados diarios, resumen diario) |
| PDF | **Browser Run** (antes Browser Rendering) para convertir HTML del sistema de diseño en PDF; `pdf-lib` como alternativa ligera |
| Excel | Generación en el cliente para descargas interactivas; en cola para lotes grandes. Verifica que la librería sea compatible con Workers |
| Correo | Cloudflare Email Service (binding `send_email`). Requiere dominio en el DNS de Cloudflare y plan Workers Paid |
| Autenticación | Ver §6.3 |
| Offline | PWA con service worker + IndexedDB (Dexie) como cola de salida |
| Tiempo real (fase posterior) | Durable Object por sede que difunde cambios por WebSocket al tablero y a la sala de situación. Mientras tanto, refresco cada 30 s |
| Observabilidad | Workers Logs con logs estructurados e id de solicitud |
| Pruebas | Vitest + `@cloudflare/vitest-pool-workers` (API), Testing Library (componentes), Playwright (E2E), axe (accesibilidad) |
| Calidad de código | ESLint + Prettier (o Biome), TypeScript `strict`, hooks de pre-commit, commits convencionales |

### 6.3 Autenticación y autorización

- **Opción A (recomendada):** **Cloudflare Access** delante de la app. Si la clínica usa Microsoft 365 o Google Workspace, se conecta su proveedor de identidad; mientras tanto, PIN de un solo uso por correo. El Worker valida el JWT de Access (`Cf-Access-Jwt-Assertion`) en cada solicitud y mapea el correo a un usuario con roles en D1.
- **Opción B (si Access no es viable):** autenticación propia sobre D1 (por ejemplo, Better Auth) con correo + contraseña y segundo factor TOTP para roles administrativos.
- **En ambas:** PIN personal de 6 dígitos (hash con PBKDF2 vía WebCrypto) para reautenticarse al firmar; bloqueo rápido de pantalla en tablets compartidas; la sesión del operario dura un turno.
- `/verificar/{código}` es la única ruta pública (con limitación de tasa).

### 6.4 Entornos y despliegue (GitHub + Cloudflare)

- **Entornos:** local, preview (por PR), staging y producción, cada uno con su propia D1, R2 y secretos.
- **GitHub Actions:**
  - En cada PR: instalar, typecheck, lint, pruebas, build, desplegar una **versión de preview** y comentar la URL en el PR.
  - Al fusionar en `main`: migraciones y despliegue a staging.
  - Al publicar un release/tag: despliegue a producción con **aprobación manual** (GitHub Environments).
- Protección de la rama `main`, Renovate o Dependabot, plantilla de PR con checklist y capturas.
- Secretos solo en GitHub Secrets y en los secretos del Worker. Nunca en el repositorio.

### 6.5 Seguridad y datos

- Referencia: OWASP ASVS nivel 2.
- Validación Zod en cliente **y** servidor; autorización por endpoint según rol y alcance.
- Cabeceras seguras y CSP estricta; limitación de tasa en endpoints sensibles.
- R2 privado; descargas con URL firmada de corta duración o servidas por el Worker tras verificar permisos.
- **Ley 1581 de 2012 (habeas data):** aviso de privacidad para personal y receptores, finalidad declarada, minimización de datos y política de retención configurable.
- **Respaldo:** D1 Time Travel (recuperación a cualquier minuto de los últimos 30 días en plan pago) + exportación programada semanal a R2.

---

## 7. Modelo de datos (punto de partida)

IDs como texto **UUIDv7 / ULID**. Tiempos en UTC (ISO 8601). Todas las tablas con `created_at`, `updated_at` y `created_by`. Refínalo con libertad, pero conserva los conceptos.

```text
sites(id, name, address, active)
floors(id, site_id, name, level)
units(id, floor_id, name, risk_level[critical|semicritical|noncritical], active)
asset_types(id, class[room|equipment], name, checkpoint_template_id, protocol_id,
            standard_minutes, suggested_frequency_days, requires_biomed_check)
assets(id, class, asset_type_id, unit_id, code, name, qr_token,
       serial, fixed_asset_number, brand, model, criticality,
       biomed_owner_id, status[active|out_of_service|retired], isolation_flag)

checkpoint_templates(id, name)
checkpoint_template_versions(id, template_id, version, published_at)
checkpoints(id, template_version_id, name,
            surface_category[near_patient|high_touch|environmental],
            reference_photo_key, sort_order)
protocols(id, name)
protocol_versions(id, protocol_id, version, steps_json, published_at)
threshold_sets(id, luminometer_model, surface_category, pass_max, caution_max,
               version, effective_from)

luminometers(id, brand, model, serial, last_verified_at, verification_due_at, active)
luminometer_daily_checks(id, luminometer_id, checked_by, result, checked_at)
swab_lots(id, brand, lot, expires_at)
products(id, name, active_ingredient, concentration, contact_time_min, sanitary_registration)

users(id, email, full_name, document_type, document_number, job_title, pin_hash, active)
roles(id, key)
user_roles(user_id, role_id, scope_site_id, scope_unit_id)
crews(id, name, site_id, shift, capacity_minutes)
crew_members(crew_id, user_id)

schedule_plans(id, name, selection_json, rrule, window_start, window_end,
               starts_on, ends_on, active)
schedule_batches(id, source[plan|import|bulk_edit], created_by, created_at, undone_at)
requests(id, asset_id, requested_by, reason, status, work_order_id)

work_orders(id, code, asset_id, kind[scheduled|terminal|isolation|outbreak|request],
            priority, scheduled_date, window_start, window_end, status, crew_id,
            assignee_id, plan_id, batch_id, attempt, versions_snapshot_json, closed_at)
executions(id, work_order_id, attempt, started_at, finished_at, executed_by,
           product_id, product_lot, checklist_json, notes, captured_at, received_at)
issues(id, work_order_id, reason_code, detail, reported_by, reported_at)
evidence_photos(id, work_order_id, attempt, kind[before|after|luminometer_screen],
                r2_key, sha256)
atp_readings(id, work_order_id, attempt, checkpoint_id, rlu, band[pass|caution|fail],
             threshold_set_id, luminometer_id, swab_lot_id, measured_by, measured_at,
             captured_at, received_at)
biomed_checks(id, work_order_id, checked_by, checklist_json,
              result[fit|fit_with_notes|unfit], notes, signed_at)
handovers(id, work_order_id, receiver_user_id, receiver_name, receiver_document,
          receiver_job_title, accepted, rejection_reason, signature_svg_key,
          signature_png_key, payload_sha256, ip, user_agent, geo, signed_at,
          certificate_pdf_key, verification_code, esign_policy_version)
addenda(id, work_order_id, reason, payload_json, signed_by, signed_at)
nonconformity_acceptances(id, work_order_id, accepted_by, justification, accepted_at)

notifications(id, user_id, kind, payload_json, read_at)
notification_prefs(user_id, kind, channel, enabled)
audit_log(id, actor_id, action, entity, entity_id, diff_json, ip, request_id, at)
holidays(date, name)
settings(key, value_json, version, changed_by, changed_at)
kpi_targets(kpi_key, unit_id, target, valid_from)
kpi_daily(date, unit_id, asset_type_id, crew_id, metric_key, value, numerator, denominator)
```

Índices mínimos: `work_orders(status, scheduled_date)`, `work_orders(asset_id, scheduled_date)`, `work_orders(assignee_id, scheduled_date)`, `atp_readings(checkpoint_id, measured_at)`, `audit_log(entity, entity_id)`.

---

## 8. API (convenciones)

- REST bajo `/api/v1`, esquemas Zod compartidos, OpenAPI generado y servido en `/api/docs` (solo administradores).
- Paginación por cursor, filtros por query string, ordenamiento explícito.
- Las mutaciones que vienen del modo offline llevan la cabecera `Idempotency-Key`.
- Errores en formato `application/problem+json` (RFC 9457), con mensaje en español para el usuario y código estable para la máquina.
- Las transiciones de estado son endpoints explícitos (`POST /work-orders/{id}/start`, `/finish-cleaning`, `/readings`, `/biomed-check`, `/handover`, `/reject`, `/escalation/authorize`, `/escalation/accept`), nunca un `PATCH status` genérico.

---

## 9. Estructura del repositorio

```text
/
├─ CLAUDE.md
├─ docs/
│  ├─ ESPECIFICACION.md          ← este documento
│  ├─ decisiones/                ← ADRs (0001-stack.md, 0002-auth.md, …)
│  └─ manual/                    ← manual de usuario por rol
├─ src/
│  ├─ client/
│  │  ├─ app/                    ← router, proveedores, layout por rol
│  │  ├─ design-system/          ← tokens.css, tipografía, componentes base
│  │  ├─ features/               ← catalog, scheduling, field, atp, biomed,
│  │  │                             handover, dashboard, reports, admin
│  │  └─ offline/                ← service worker, outbox, sync
│  ├─ worker/
│  │  ├─ routes/  services/  jobs/  pdf/  auth/
│  │  └─ index.ts
│  └─ shared/                    ← zod, tipos, máquina de estados, evaluación de bandas, KPIs
├─ db/                           ← schema, migraciones, seed
├─ tests/                        ← unit, integration, e2e
├─ cloudflare.config.ts
└─ .github/workflows/
```

---

## 10. Requisitos no funcionales

- **Rendimiento:** LCP < 2 s en un Android de gama media con 4G; JS inicial de las rutas de operario < 200 KB gzip; API p95 < 300 ms; tablero < 1,5 s con dos años de datos.
- **Navegadores:** Chrome Android y Safari iOS de los últimos dos años; Edge y Chrome de escritorio.
- **Disponibilidad:** sin ventanas de mantenimiento; migraciones compatibles hacia atrás.
- **Internacionalización:** solo es-CO, con los textos centralizados.
- **Retención:** configurable por la clínica; nunca borrado físico de registros operativos.

---

## 11. Datos semilla y demo

- Clínica ficticia "Clínica Demo" con 1 sede y 6 pisos. Servicios: Urgencias, UCI Adultos, UCI Neonatal, Cirugía, Hospitalización 3.er piso, Hospitalización 4.º piso, Ginecobstetricia, Pediatría y Oncología.
- ~140 habitaciones y ~220 equipos (monitores de signos vitales, bombas de infusión, ventiladores, desfibriladores, camas eléctricas, incubadoras, electrocardiógrafos, carros de paro).
- Puntos de control realistas. Habitaciones: baranda de cama, control de llamado de enfermería, mesa puente, mesa de noche, interruptor de luz, manija de puerta, grifería del lavamanos, descarga del sanitario, atril, control remoto. Equipos: teclado de la bomba de infusión, pantalla y perillas del monitor, panel del ventilador, palas y manijas del desfibrilador.
- **Seis meses de historia sintética** con distribuciones creíbles: RLU log-normal, algunos puntos calientes persistentes, mejora gradual tras una "capacitación", novedades, reprocesos y escalamientos, para que el tablero se vea vivo en las demos.
- Usuarios de ejemplo para cada rol.

---

## 12. Plan por fases

**Fase 0 · Fundaciones y dirección visual**

- Repo, CI/CD con previews, entornos, `cloudflare.config.ts`, D1 y R2, autenticación base, roles, layout por rol, bitácora de auditoría.
- Sistema de diseño: tokens, tipografía, componentes base y una página interna `/design` que muestre todo el sistema.
- **Dos prototipos navegables con datos semilla:** (a) captura de luminometría en móvil y (b) tablero en escritorio.
- ⛔ **Puerta de diseño:** detente aquí y espera mi aprobación visual antes de seguir.

**Fase 1 · Catálogo y programación**

- Catálogo completo + importación desde Excel + etiquetas QR.
- Programación manual, planes masivos con previsualización y deshacer lote, importación de programación, acciones masivas, calendario, línea de tiempo por cuadrilla y tabla.
- Exportación de la programación a Excel, PDF, CSV e ICS.

**Fase 2 · Ejecución y luminometría**

- Mi turno, escaneo QR, checklist, fotos, novedades.
- Luminometría con bandas versionadas, reproceso, escalamiento y segregación.
- PWA offline con cola de sincronización.

**Fase 3 · Verificación biomédica y entrega**

- Bandeja y checklist biomédico, firma del biomédico.
- Entrega con firma manuscrita, hash, acta PDF, verificación pública por QR, rechazo y adendas.

**Fase 4 · Tablero, informes y notificaciones**

- Todos los indicadores, gráfico de control, mapa de calor, plano vivo, Pareto, drill-down y modo sala de situación.
- Agregados diarios, informe mensual en PDF, notificaciones en la app y por correo, resumen diario.

**Fase 5 · Endurecimiento**

- E2E de los flujos críticos, auditoría de accesibilidad, presupuesto de rendimiento, revisión de seguridad, manual de usuario y pulido final con `/impeccable polish`.

**Fase 6 · Evolución (opcional)**

- Registro mensual de tasas de IAAS por servicio, visualizado junto a la conformidad ATP (rotulado como correlación, no causalidad).
- Frecuencia adaptativa: sugerir más frecuencia para activos con no conformidades repetidas.
- Integraciones: sistema de información hospitalaria (un alta dispara una desincrustación terminal), software de mantenimiento biomédico, activos fijos.
- Tiempo real con Durable Objects. Notificaciones por WhatsApp.
- **Camas desde el sistema del hospital** (pedido de Andrés, 17/12/2026; se revisa cuando la app esté lista): las camas están en un SQL Server de la red interna. Como un Worker no habla TDS, la propuesta es un agente pequeño dentro de la red que lea las camas con un usuario de solo lectura y las envíe a la API de la app (importación del catálogo por lote, con su clave de API y bitácora).

---

## 13. Definición de terminado (cada fase)

- [ ] Typecheck, lint y pruebas en verde; cobertura de la lógica de dominio (`src/shared`) ≥ 90 %.
- [ ] E2E de los flujos de la fase pasando contra la preview.
- [ ] Capturas en 390 / 820 / 1440 px revisadas con Playwright y adjuntas al PR.
- [ ] `/impeccable critique` y `/impeccable audit` sin hallazgos críticos pendientes.
- [ ] axe sin violaciones serias; navegación por teclado verificada.
- [ ] Migraciones aplicadas en staging; datos semilla actualizados.
- [ ] `CLAUDE.md`, ADRs y manual actualizados.
- [ ] Resumen para mí: qué se hizo, qué falta, riesgos y qué decisiones tomaste.

**Flujos E2E obligatorios:**

1. Plan masivo → previsualizar → confirmar → deshacer lote.
2. Ejecución sin conexión → sincronización.
3. Luminometría no conforme → reproceso → conforme.
4. Escalamiento → aceptación de Calidad.
5. Verificación biomédica "no apto" → reverificación.
6. Firma → acta PDF → verificación pública por QR.
7. Exportación de la programación a Excel.

---

## 14. Preguntas que debes hacerme antes de empezar

| # | Pregunta | Valor por defecto si no respondo |
|---|---|---|
| 1 | Nombre de la clínica, logo y colores corporativos. ¿Se imponen o entran como acento dentro de la dirección de §5? | "Clínica Demo"; dirección de §5 |
| 2 | ¿La clínica usa Microsoft 365 o Google Workspace? | Cloudflare Access con PIN de un solo uso por correo |
| 3 | ¿Qué marca y modelo de luminómetro usan y qué umbrales tiene aprobados el Comité de Infecciones? | Valores de ejemplo de §4.4 |
| 4 | ¿Quién toma la luminometría: el operario o Calidad? ¿Se exige segregación? | El operario, sin segregación (activable) |
| 5 | ¿El biomédico verifica también habitaciones o solo equipos? | Solo equipos |
| 6 | ¿El receptor tiene usuario en el sistema? | Mixto: PIN si es usuario, datos si no |
| 7 | ¿Hay dominio propio en Cloudflare y plan Workers Paid? | Asumir que sí; correo desactivado hasta confirmarlo |
| 8 | ¿Cuántas sedes, habitaciones, equipos y OD al mes? | 1 sede, 150 habitaciones, 250 equipos, 1.500 OD/mes |
| 9 | ¿Frecuencias actuales por servicio? | UCI cada 7 días, hospitalización cada 15, resto cada 30 (ejemplo) |
| 10 | ¿Pueden compartir el Excel actual de programación? | Exportación con columnas estándar |
| 11 | ¿Máximo de reprocesos antes de escalar? | 2 |
| 12 | ¿Política de retención y responsable del tratamiento de datos? | Retención indefinida configurable; responsable: la clínica |

---

## 15. Checklist final antes de decir "terminado"

- [ ] ¿Alguien que no sabe que lo hizo una IA creería que lo diseñó un estudio? Si dudas, vuelve a §5.6.
- [ ] ¿Un operario con guantes completa una OD con luminometría en menos de 3 minutos sin ayuda?
- [ ] ¿La coordinadora programa un mes completo de un servicio en menos de 2 minutos?
- [ ] ¿Cada número del tablero se puede abrir hasta llegar a las OD que lo componen?
- [ ] ¿Cada acta se puede verificar escaneando su QR?
- [ ] ¿Todo cambio deja rastro en la auditoría?
- [ ] ¿El flujo de campo funciona sin conexión?
- [ ] ¿Ningún dato de paciente quedó guardado?
