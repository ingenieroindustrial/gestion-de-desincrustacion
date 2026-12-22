# 0017 · Profundidad sutil en escritorio, campo plano

- **Estado:** aceptada (16/12/2026). Ajusta la sección 5.6 de la especificación y la ADR 0001
- **Reemplazada por:** 0032 (22/12/2026)
- **Origen:** Andrés pidió «efectos 3D o liquid glass en todos los elementos» y eligió «Profundidad sutil, campo plano» en la tarjeta de decisión del 16/12/2026

## Contexto
La sección 5.6 prohíbe el glassmorphism y las tarjetas con sombra para todo. Aplicar vidrio y 3D a todos los elementos tendría tres costos:
1. **Contraste:** el texto sobre vidrio cambia según lo que haya detrás y baja de 4,5:1 con facilidad, sobre todo bajo luz fuerte en piso.
2. **Uso con guantes:** los bordes difusos hacen más difícil apuntar y saber qué se puede tocar.
3. **Rendimiento:** `backdrop-filter` en muchos elementos hace lentos los Android de gama media, y la especificación pide LCP < 2 s en ellos.

## Decisión
- **Escritorio:** indicadores, paneles y formularios son superficies en relieve suave (`.surface`, radio de 8 px, `--shadow-raised`). La barra superior es fija y de vidrio esmerilado (`.glass`); con `prefers-reduced-transparency` se vuelve opaca.
- **Controles:** los botones tienen relieve (`--shadow-control`) y se hunden al pulsarlos (`--shadow-pressed`).
- **Campo:** las pantallas siguen opacas y de alto contraste. El teclado numérico tiene teclas con relieve y hundimiento (`--shadow-key`), porque la respuesta táctil ayuda con guantes.
- Ambos temas (día y sala de situación) tienen sus propios valores de sombra.

## Consecuencias
- Se mantiene WCAG 2.2 AA: axe-core no encuentra violaciones en las pantallas revisadas.
- Cualquier vidrio nuevo fuera de la barra de escritorio necesita una ADR.
