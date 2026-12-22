# Sistema de diseño · Gestión de Desincrustación

Fuente de verdad visual. Resume §5 de la especificación con la paleta azul de la ADR 0001. La referencia viva es la página `/design`.

## Concepto
Un instrumento clínico calibrado: papel y tinta en azul, números protagonistas, densidad alta pero tranquila. La interfaz es de operación, así que la marca vive en los detalles: el filete azul de 4 px, la tipografía y las cifras en mono.

## Tokens (`src/client/styles/app.css`)
- **Color:** `paper`, `paper-sunk`, `paper-raised`, `ink`, `graphite`, `rule` (decorativo), `control` (bordes de controles, ≥ 3:1), `brand`, `brand-strong`, `on-brand`, `highlight` (solo relleno detrás de tinta), `ok`, `caution`, `pending` (lo pendiente en Seguimiento, con `pending-bright` para la franja) y `fail` con sus `-wash`, `on-status`. Tema `night` (sala de situación) con `data-theme="night"` en `<html>`.
- **Tipografía:** Atkinson Hyperlegible Next (UI) y Mono (RLU, códigos, horas, tablas), con `tabular-nums` en toda cifra comparable. Escala: `2xs` 12, `xs` 13, `sm` 14, `base` 16, `lg` 18, `xl` 22, `2xl` 28, `3xl` 36, `display` 72.
- **Forma:** retícula de 4 px, radios de 2, 3 y 4 px en controles y de 8 px en superficies, líneas de 1 px.
- **Profundidad (ADR 0017):** relieve sutil con `--shadow-raised` (superficies `.surface`), `--shadow-control` (botones), `--shadow-key` (teclas del teclado numérico) y `--shadow-pressed` (estado pulsado). Vidrio esmerilado `.glass` solo en la barra superior de escritorio; se vuelve opaca con `prefers-reduced-transparency`. Las pantallas de campo siguen opacas y de alto contraste. La sombra `float` sigue reservada a capas flotantes.
- **Movimiento (ADR 0030):** 120, 180 y 220 ms con `ease-settle` en controles. Entradas `rise` (340 ms, escalonadas con `--i`), `pop`, `draw`, `grow-x`, `grow-y` y salida `leaving`; ninguna pasa de 620 ms. Con `prefers-reduced-motion` todo queda en 1 ms y sin retraso.

## Reglas
- El estado nunca se comunica solo con color: siempre icono (Phosphor regular) y texto.
- Foco: anillo `highlight` con borde `ink`.
- En campo: objetivos ≥ 48 px y la acción principal a todo el ancho, abajo. En escritorio: 36 px, densidad y teclado.
- Mensajes en línea junto a la acción, sin toasts.
- Formatos es-CO en `src/shared/format.ts`: `1.250 RLU`, `dd/mm/aaaa`, 24 h en Bogotá, espacio sin corte antes de las unidades.
- Prohibido: glassmorphism fuera de la barra de escritorio, texto sobre vidrio en campo, sombras fuertes o de colores, emojis, donas o tortas (salvo `ProgressRing` para un solo avance), degradados fuera del brillo de carga, colores por defecto de librerías de gráficos.

## Componentes (`src/client/ui/`)
`AppBar`, `Button` (primary, secondary, quiet y danger; tamaños field y desk), `Field`, `Select`, `Segmented`, `Dialog`, `MeetsTag`, `OrderStateBadge`, `RoundBadge`, `OutboxBar`, `CountUp`, `ProgressRing`, `DrawnCheck` y `SkeletonList` (`motion.tsx`), `Sparkline`, `Indicator` (componente firma de indicador), `Message` y `EmptyState`. La hoja del formato es `RoundSheet` (`src/client/routes/round/`).
