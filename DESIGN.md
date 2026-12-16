# Sistema de diseño · Gestión de Desincrustación

Fuente de verdad visual. Resume §5 de la especificación con la paleta azul de la ADR 0001. La referencia viva es la página `/design`.

## Concepto
Un instrumento clínico calibrado: papel y tinta en azul, números protagonistas, densidad alta pero tranquila. La interfaz es de operación, así que la marca vive en los detalles: el filete azul de 4 px, la tipografía y las cifras en mono.

## Tokens (`src/client/styles/app.css`)
- **Color:** `paper`, `paper-sunk`, `paper-raised`, `ink`, `graphite`, `rule` (decorativo), `control` (bordes de controles, ≥ 3:1), `brand`, `brand-strong`, `on-brand`, `highlight` (solo relleno detrás de tinta), `ok`, `caution` y `fail` con sus `-wash`, `on-status`. Tema `night` (sala de situación) con `data-theme="night"` en `<html>`.
- **Tipografía:** Atkinson Hyperlegible Next (UI) y Mono (RLU, códigos, horas, tablas), con `tabular-nums` en toda cifra comparable. Escala: `2xs` 12, `xs` 13, `sm` 14, `base` 16, `lg` 18, `xl` 22, `2xl` 28, `3xl` 36, `display` 72.
- **Forma:** retícula de 4 px, radios de 2, 3 y 4 px, líneas de 1 px. La sombra `float` solo se usa en capas flotantes.
- **Movimiento:** 120, 180 y 220 ms con `ease-settle`. Se respeta `prefers-reduced-motion`.

## Reglas
- El estado nunca se comunica solo con color: siempre icono (Phosphor regular) y texto.
- Foco: anillo `highlight` con borde `ink`.
- En campo: objetivos ≥ 56 px y la acción principal a todo el ancho, abajo. En escritorio: 36 px, densidad y teclado.
- Mensajes en línea junto a la acción, sin toasts.
- Formatos es-CO en `src/shared/format.ts`: `1.250 RLU`, `dd/mm/aaaa`, 24 h en Bogotá, espacio sin corte antes de las unidades.
- Prohibido: degradados, glassmorphism, tarjetas con sombra para todo, emojis, donas o tortas, colores por defecto de librerías de gráficos.

## Componentes (`src/client/ui/`)
`AppBar`, `Button` (primary, secondary, quiet y danger; tamaños field y desk), `Field`, `Segmented`, `StatusTag`, `OrderStateBadge`, `Reading` y `BandScale` (componente firma de lectura), `Sparkline`, `Indicator` (componente firma de indicador), `Message` y `EmptyState`.
