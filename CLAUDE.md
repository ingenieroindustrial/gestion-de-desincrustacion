# CLAUDE.md · Gestión de Desincrustación (Medical)

La fuente de verdad es [`docs/ESPECIFICACION.md`](docs/ESPECIFICACION.md). Las decisiones que la ajustan están en [`docs/decisiones/`](docs/decisiones/). Si un ADR contradice la especificación, gana el ADR.
Nombre del producto: **Gestión de Desincrustación**. No uses "Traza", el nombre clave de la especificación (ADR 0001).

## Producto
Aplicación para la clínica **Medical** que programa, ejecuta y verifica la **desincrustación** (limpieza profunda) de las **áreas** (habitaciones, espacios y equipos biomédicos, en una sola lista):
programación por ciclos de 45 días en los que entran todas las áreas, sin fecha por día (ADR 0046) → **Seguimiento Biomédica**: marcar lo realizado frente a la meta de 11 al día (móvil, sin conexión) →
la visita realizada entra sola en el informe → **Ronda actividades desincrustación**: equipos del área, luminometría Cumple/No cumple y tres firmas en pantalla → informe con el estilo del formato en papel, una hoja por área y día → Dashboard de indicadores.
Todo lo realiza un único equipo, **GRUPO ELITE** (`src/shared/team.ts`), que no usa la app ni se asigna (ADR 0028).

## Cómo trabajar
- Habla siempre en **español**. La interfaz va en español de Colombia; el código (identificadores, tablas, endpoints) en inglés.
- Trabaja **por fases** (§12): plan → aprobación de Andrés → implementación → Definición de terminado (§13).
- **Nunca hagas commits en `main`.** Usa una rama por funcionalidad (`feat/…`, `fix/…`, `docs/…`, `chore/…`), commits convencionales pequeños y **un PR por funcionalidad** con capturas.
- **Puerta de diseño de la Fase 0:** al terminar los prototipos de luminometría móvil y tablero de escritorio, detente y espera la aprobación visual.
- **No inventes reglas clínicas.** Umbrales RLU, frecuencias, protocolos, puntos de control, checklists y metas son configurables. Los valores sembrados se rotulan "EJEMPLO — validar con el Comité de Infecciones".
- Si algo de la especificación es inviable o hay una opción claramente mejor, avisa **antes** de cambiarlo y regístralo como ADR.
- Herramientas obligatorias:
  - Plugin Cloudflare: consulta `cf-cli`, `workers-best-practices`, `frameworks-on-cloudflare`, `cloudflare-app-bootstrap`, `cloudflare-email-service` y `cloudflare-one` antes de tocar infraestructura. No traduzcas comandos de Wrangler de memoria.
  - Skill Impeccable para toda la UI. Antes de cerrar una fase con UI, ejecuta `/impeccable critique` y `/impeccable audit`.
  - Playwright MCP (`.mcp.json`): revisa cada pantalla en 390, 820 y 1440 px y adjunta las capturas al PR.

## Stack (§6.2)
Un Worker de Cloudflare con Static Assets (SPA + API). CLI `cf` 1.0 con `cloudflare.config.ts`, sin Wrangler salvo una excepción documentada en un ADR.
React + TypeScript `strict` + Vite + `@cloudflare/vite-plugin` · TanStack Router/Query/Table · React Hook Form + Zod · Tailwind v4 con tokens propios ·
React Aria Components · visx/D3 · Hono + `@hono/zod-openapi` · D1 + Drizzle · R2 privado · Queues · Cron Triggers ·
Better Auth sobre D1 con usuario y contraseña (ADR 0002) · PWA + Dexie · Vitest + `@cloudflare/vitest-pool-workers`, Testing Library, Playwright, axe.

## Comandos
> Se crean en la Fase 0. Actualiza esta sección cuando cambien.

| Tarea | Comando |
|---|---|
| Instalar | `npm ci` |
| Desarrollo local | `npm run dev` (`cf dev`) |
| Typecheck | `npm run typecheck` |
| Lint y formato | `npm run lint` · `npm run format` |
| Pruebas unitarias e integración | `npm test` |
| Cobertura de `src/shared` | `npm run test:coverage` |
| E2E (siembra, levanta `cf dev` y corre Playwright) | `npm run e2e` |
| Build | `npm run build` (`cf build`) |
| Migración nueva | `npm run db:generate` (Drizzle) |
| Aplicar migraciones local | `npm run db:migrate:local` |
| Datos semilla | `npm run db:seed` |
| Preview | `cf previews deploy` (lo hace la CI en cada PR) |
| Usuarios de staging o preview | Acción manual «Usuarios del entorno» (`docs/manual/usuarios-entorno.md`) |
| Despliegue | Solo por CI: staging al fusionar en `main`, producción con tag y aprobación manual |

## Estructura (§9)
```
docs/            ESPECIFICACION.md · decisiones/ (ADR) · manual/ · marca/
src/client/      app/ · design-system/ · features/ · offline/
src/worker/      routes/ · services/ · jobs/ · pdf/ · auth/ · index.ts
src/shared/      zod, tipos, máquina de estados, ciclos, ronda, KPI (módulos puros, cobertura ≥ 90 %)
db/              schema, migraciones, seed
tests/           unit · integration · e2e
```

## Convenciones
- IDs UUIDv7 en texto. Tiempos en UTC (ISO 8601); se muestran en `America/Bogota`.
- Formatos de UI: fecha `dd/mm/aaaa`, hora de 24 h, miles con punto (`1.250 RLU`).
- La máquina de estados de la OD vive en `src/shared/` y la usan cliente y servidor. Las transiciones son endpoints explícitos, nunca un `PATCH status`.
- La autorización por rol y alcance (sede/servicio) siempre se valida en el servidor.
- Errores de API en `application/problem+json`, con mensaje en español y código estable.
- Las mutaciones offline llevan `Idempotency-Key`; se guardan `captured_at` y `received_at`.
- Una OD CERRADA es inmutable: las correcciones van como adenda. La bitácora es solo de inserción. El catálogo usa borrado lógico (`active = 0`).
- Toda consulta operativa sobre `work_orders` filtra `staged = 0`: las OD de un lote en preparación no existen para la operación (ADR 0019).
- Plan Workers Free (ADR 0014): máximo 10 ms de CPU por solicitud; lo pesado va a Queues o al navegador. Vigila `rows_read` de D1.
- El histórico de visitas y el catálogo real de la clínica nunca se suben al repositorio, que es público.
- No se guardan datos de pacientes. Los binarios van a R2, nunca a D1. Nunca subas secretos al repositorio.
- Textos de UI centralizados. Botones en infinitivo, trato de tú (ADR 0042), sin emojis ni toasts para todo.

## Diseño (§5 + ADR 0001)
"Instrumento de precisión" con la marca Medical: blanco frío, tinta azul marino y azul claro como resaltador.
Tokens: `--paper #FAFBFD`, `--paper-sunk #EDF1F6`, `--ink #0F2340`, `--graphite #4D5A6C`, `--rule #D3DBE6`, `--brand #21529C`,
`--highlight #CFE3FA` (solo relleno detrás de `--ink`), `--ok #17714A`, `--caution #8A5700`, `--fail #C23A1A`, `--night #0B1626`.
Tipografía: Atkinson Hyperlegible Next y Mono (Fontsource), con `tabular-nums`. Radios de 10 px en controles y 20 px en superficies, líneas de 1 px, retícula de 4 px, iconos Phosphor regular.
Vidrio líquido (ADR 0032): fondo con luz, `.surface` translúcida sin desenfoque y `.glass` solo en lo que pasa sobre el contenido (barras, menú); campos de texto y firmas, opacos.
Respeta la lista de prohibiciones de `DESIGN.md`. El estado nunca se comunica solo con color. WCAG 2.2 AA. Objetivos táctiles ≥ 48 px en las vistas de campo.

## Glosario (UI → código)
| UI | Código | UI | Código |
|---|---|---|---|
| Desincrustación | `deep_clean` | Ronda | `round` |
| Orden de desincrustación (OD) | `work_order` | Firma de la ronda | `round_signature` |
| Área (antes habitación o equipo) | `asset` | Medición de luminometría | `round_reading` |
| Superficie / punto de control | `checkpoint` | Equipo revisado | `round_equipment` |
| Plantilla de puntos | `checkpoint_template` | Visita histórica | `visit_history` |
| Protocolo | `protocol` | Adenda | `addendum` |
| Servicio | `unit` | Lote de programación | `schedule_batch` |
| Ciclo | `cycle` | Meta diaria | `scheduling.daily_goal` |
| Equipos por área | `equipment_group` | Firma registrada | `signer` |

Estados de la OD (ADR 0028): PENDIENTE `scheduled` · REALIZADA `done` · CERRADA `closed` · CANCELADA `cancelled` (`carried_over` si pasó al ciclo siguiente). VENCIDA (`overdue`) es una marca derivada, no un estado.

## Decisiones vigentes (resumen)
0001 nombre y paleta azul · 0002 usuario y contraseña generados, gestionados por el Administrador, sin Zero Trust ni MFA por ahora · 0003 (reemplazado por 0029) ·
0004 (reemplazado) · 0005 biomédico también en habitaciones · 0006 receptor mixto · 0007 sin dominio, plan Workers Free en workers.dev ·
0008 dos sedes (Kennedy y Santa Ana), 1.500 OD/mes · 0009 frecuencias de ejemplo · 0010 plantilla estándar de programación · 0011 (reemplazado por 0028) ·
0012 retención indefinida · 0013 commit inicial y Playwright MCP · 0014 plan gratuito de Workers (CPU 10 ms, sin correo, PDF limitados, respaldo por GitHub Actions) ·
0015 ingreso propio con WebCrypto en lugar de Better Auth · 0016 el Administrador asigna y ve la contraseña al guardarla · 0017 (reemplazado por 0032) ·
0018 los equipos de una habitación van en la OD de la habitación · 0019 plan masivo confirmado por tramos (`staged`) · 0020 deshacer lote cancela sin borrar · 0021 y 0022 (reemplazados por 0028) · 0023 firma manuscrita con hash SHA-256 (la entrega y el acta, reemplazadas por 0029) · 0024 tablero con agregados por marcas y un cron de 15 min, informe imprimible, exportaciones en el navegador y notificaciones solo en la app. · 0025 endurecimiento: E2E en Chromium y WebKit, humo contra lo desplegado, presupuesto de JS, límite de ingreso por IP, fotos verificadas por firma y matriz de permisos. · 0026 el Administrador actúa con todos los roles. · 0027 (reemplazado por 0046). · 0028 equipo único GRUPO ELITE, estados simples, Seguimiento Biomédica y secciones retiradas (Solicitudes, Mi turno, Entregas). · 0029 ronda con luminometría Cumple/No cumple, tres firmas e informe del formato en papel; lo realizado entra solo al informe. · 0030 movimiento corto y con motivo; anillo de avance permitido. · 0031 una hoja de informe por servicio y día, firmada una sola vez; hora automática dentro de la jornada (lunes a viernes, 7:00 a 17:00); naranja, rojo y verde en Seguimiento. · 0032 vidrio líquido y superficies flotantes. · 0033 (reemplazado por 0046). · 0034 jornada de 7:00 a 17:00 para toda orden (servicios 24 horas), límite de 50 RLU, política de firma aprobada, nota legal al pie y solo Kennedy por ahora. · 0035 los equipos de la ronda se eligen entre los realizados el mismo día; no se escriben a mano. · 0036 inventario de áreas en Programación, que Coordinación y Biomédico pueden editar. · 0037 en celular y tableta (menos de 1.024 px) navegación abajo, filtros y botones en columnas iguales (`.controls`), tablas como tarjetas (`.stack`) y contraseña visible a pedido. · 0038 Órdenes, Informes, Catálogo, Usuarios y Configuración solo para el Administrador. · 0039 el rol «Coordinación de desincrustación» se llama «Líder de desincrustación» (código `coordinator`). · 0040 Zero, la mascota, explica cada módulo en tres pasos (`guide` en `PageHeader`, textos en `src/client/mascot/guides.ts`), se mueve menos de 5 s y solo aparece por sí mismo la primera vez. · 0041 el Tablero se llama Dashboard (`/dashboard`), sin sala de situación; en celular y tableta el menú va Dashboard, Programación, Seguimiento y Ronda; Zero está en el encabezado de cada módulo con una pose propia (`MODULE_POSE`). · 0042 trato de tú en la app y el manual. · 0043 salida a producción con la configuración de staging, sin órdenes de prueba; respaldo nocturno sin aprobación manual. · 0044 (reemplazado por 0046). · 0045 la ronda se llena desde la lista («Llenar aquí») y se firma una vez por área; el informe es por fecha de realización y área, con sus equipos (reemplaza la hoja por servicio del 0031). · 0046 habitaciones y equipos son «áreas» en una sola lista; ciclo común de 45 días por sede que abre el Líder, sin fecha por día; meta de 11 al día que no bloquea; un área solo vence al cierre del ciclo y pasa primero al siguiente; las órdenes puntuales conservan su fecha. · 0047 el Líder y el Administrador anulan el ciclo más reciente con un motivo, sin borrar lo realizado; cada hoja del informe lleva el encabezado institucional del formato (`src/shared/round/format.ts`). · 0048 cada área tiene un grupo de equipos (`equipment_groups`) que la ronda trae y mide, con otra unidad de cualquiera; quien entrega y quien revisa firman eligiendo su nombre (`signers`) y quien recibe firma a mano; la ubicación específica y el SN / Activo empiezan en blanco y son opcionales; un área que es un equipo no se agrega a sí misma; hay tercera medición si las dos primeras no cumplen; el Excel con firmas y áreas reales no va al repositorio. · 0049 calendario del ciclo con todos sus días, en Programación (vista inicial, con las áreas de cada día) y en Seguimiento (con ritmo y avance por servicio); los días que faltan muestran una cantidad prevista, nunca áreas asignadas. · 0050 la ronda queda «Por revisar» con entrega y recibido y solo pasa a «Firmadas» con las tres firmas; la orden se cierra con las dos primeras, como antes. · 0051 «Descargar PDF» arma el informe en el navegador desde la hoja en pantalla (`sheet-pdf.ts`); el pie de cada hoja es el institucional (Vigilado Supersalud, protección de datos, COPIA CONTROLADA). · 0052 en «Revisado por» solo firman, de la lista, las personas marcadas en Configuración › Firmas (`signers.can_review`); los filtros de la ronda dicen qué firma falta.
