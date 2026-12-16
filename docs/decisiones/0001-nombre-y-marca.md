# 0001 · Nombre, marca y paleta

- **Estado:** aceptada (16/12/2026)
- **Origen:** pregunta 1 de §14, respondida por Andrés

## Contexto
La especificación usa el nombre clave "Traza", que Andrés descartó, y la paleta "papel y tinta" con acento verde luciferina (§5.2). La clínica es **Medical** y su identidad usa azules con blanco (logo: cruz azul `#21529C`, ver `docs/marca/logo-medical.gif`).

## Decisión
- Nombre del producto: **Gestión de Desincrustación** (clínica Medical). Reemplaza el nombre clave "Traza" de la especificación en la interfaz, el código, los documentos y las actas.
- Opción elegida por Andrés: **"Azul como marca, mismo sistema"**. Se conserva todo el lenguaje de §5 (tipografía Atkinson, retícula de 4 px, líneas de 1 px, colores de estado, componentes firma) y solo se sustituye la paleta base:

| Token | Antes (§5.2) | Ahora | Uso |
|---|---|---|---|
| `--paper` | `#F3F1EC` | `#FAFBFD` | Fondo (blanco frío, no blanco puro para evitar deslumbramiento) |
| `--paper-sunk` | `#E9E6DF` | `#EDF1F6` | Zonas hundidas, filas alternas |
| `--ink` | `#16181B` | `#0F2340` | Texto principal (azul marino) |
| `--graphite` | `#5B6068` | `#4D5A6C` | Texto secundario |
| `--rule` | `#D5D1C8` | `#D3DBE6` | Líneas de 1 px |
| `--brand` | — | `#21529C` | Azul del logo: barra superior, logo, actas, enlaces |
| `--highlight` (antes `--luciferin`) | `#D7F75B` | `#CFE3FA` | Azul claro, **solo como relleno** detrás de `--ink`: selección, foco, activo, "en vivo" |
| `--info` | `#1F4E8C` | = `--brand` | Enlaces siempre subrayados para no confundirse con texto de marca |
| `--ok` / `--caution` / `--fail` | sin cambio | sin cambio | Estados |
| `--night` | `#0E1012` | `#0B1626` | Modo sala de situación |

Contraste medido (WCAG): ink/paper 15,2:1 · graphite/paper 6,8:1 · brand/paper 7,4:1 · ink/highlight 12,0:1 · fail/paper-sunk 4,7:1. El anillo de foco lleva borde `--ink` porque `--highlight` sobre papel no llega a 3:1.

## Consecuencias
- El pulso de cierre de OD y los elementos "en vivo" usan `--highlight` en vez del verde.
- Se prohíben degradados azules (§5.6 sigue vigente): el azul se usa plano.
- La paleta se valida otra vez en la puerta de diseño de la Fase 0.
