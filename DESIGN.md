# Sistema de diseño · Gestión de Desincrustación

Fuente de verdad visual. Resume §5 de la especificación con la paleta azul de la ADR 0001. La referencia viva es la página `/design`.

## Concepto
Un instrumento clínico calibrado: papel y tinta en azul, números protagonistas, densidad alta pero tranquila. La interfaz es de operación, así que la marca vive en los detalles: el azul Medical, la tipografía y las cifras en mono.

## Tokens (`src/client/styles/app.css`)
- **Color:** `paper`, `paper-sunk`, `paper-raised`, `ink`, `graphite`, `rule` (decorativo), `control` (bordes de controles, ≥ 3:1), `brand`, `brand-strong`, `on-brand`, `highlight` (solo relleno detrás de tinta), `ok`, `caution`, `pending` (lo pendiente en Seguimiento, con `pending-bright` para la franja) y `fail` con sus `-wash`, `on-status`. Tema `night` con `data-theme="night"` en `<html>`.
- **Tipografía:** Atkinson Hyperlegible Next (UI) y Mono (RLU, códigos, horas, tablas), con `tabular-nums` en toda cifra comparable. Escala: `2xs` 12, `xs` 13, `sm` 14, `base` 16, `lg` 18, `xl` 22, `2xl` 28, `3xl` 36, `display` 72.
- **Forma:** retícula de 4 px, radios de 10 px en controles, 14 px en bloques y 20 px en superficies, líneas de 1 px.
- **Vidrio líquido (ADR 0032):** todo flota sobre un fondo con luz (`body::before` y `.ambient`: tres focos suaves con `--light-1`, `--light-2` y `--light-3`).
  - `.surface`: tarjetas, tablas y formularios. Vidrio claro sin desenfoque, canto iluminado (`--rim`) y sombra `--shadow-raised`. Con `.lift` se eleva 4 px al pasar el puntero.
  - `.glass`: lo que pasa por encima del contenido (barra superior, menú lateral, barra inferior de teléfono y tableta, y barras de acciones). Desenfoca 20 px; el texto va en tinta. Las barras fijas llevan detrás el fondo de la página (`.dock`), para que nada se lea debajo (ADR 0037).
  - `.controls`: filas de filtros o botones; por debajo de 1.024 px, columnas iguales a todo el ancho. `.stack`: tablas que en teléfono son tarjetas (ADR 0037).
  - `.drop`: la opción elegida dentro de un vidrio. Las ventanas (`Dialog`) usan `--glass-sheet`.
  - Con `prefers-reduced-transparency` todo queda opaco y el fondo, liso.
- **Relieve:** `--shadow-control` en botones y selectores, `--shadow-pressed` al pulsar y `--shadow-float` en capas flotantes.
- **Movimiento (ADR 0030):** 120, 180 y 220 ms con `ease-settle` en controles. Entradas `rise` (340 ms, escalonadas con `--i`), `pop`, `draw`, `grow-x`, `grow-y` y salida `leaving`; ninguna pasa de 620 ms. Con `prefers-reduced-motion` todo queda en 1 ms y sin retraso.

- **Zero (ADR 0040 y 0041):** la mascota va en el ingreso y en el encabezado de cada módulo, con una pose por módulo sin repetir. Máximo una en pantalla, siempre quieta antes de 5 s y nunca encima del contenido.

## Reglas
- El estado nunca se comunica solo con color: siempre icono (Phosphor regular) y texto.
- Foco: anillo `highlight` con borde `ink`.
- En campo: objetivos ≥ 48 px y la acción principal a todo el ancho, abajo. En escritorio: 36 px, densidad y teclado.
- Mensajes en línea junto a la acción, sin toasts.
- Formatos es-CO en `src/shared/format.ts`: `1.250 RLU`, `dd/mm/aaaa`, 24 h en Bogotá, espacio sin corte antes de las unidades.
- Prohibido: desenfoque (`backdrop-filter`) en tarjetas o filas de una lista, campos de texto y firmas translúcidos, texto `graphite` dentro de `.glass`, sombras de colores, emojis, donas o tortas (salvo `ProgressRing` para un solo avance), degradados fuera del fondo, del material de vidrio y del brillo de carga, colores por defecto de librerías de gráficos.

## Componentes (`src/client/ui/`)
`AppBar`, `Button` (primary, secondary, quiet y danger; tamaños field y desk), `Field`, `Select`, `Segmented`, `Dialog`, `MeetsTag`, `OrderStateBadge`, `RoundBadge`, `OutboxBar`, `CountUp`, `ProgressRing`, `DrawnCheck` y `SkeletonList` (`motion.tsx`), `Sparkline`, `Indicator` (componente firma de indicador), `Message` y `EmptyState`. La hoja del formato es `RoundSheet` (`src/client/routes/round/`).
