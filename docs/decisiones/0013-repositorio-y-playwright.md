# 0013 · Commit inicial en main y MCP de Playwright

- **Estado:** aceptada (16/12/2026)
- **Origen:** autorización de Andrés

## Decisión
- Excepción única: un commit inicial directo en `main` (README, especificación, logo y `.mcp.json`) para que el repositorio tenga base. Todo lo demás entra por rama y PR.
- El MCP de Playwright se declara en `.mcp.json` (headless, Chrome del entorno) para que las sesiones en la nube lo carguen. Mientras no esté cargado, las capturas de 390 / 820 / 1440 px se toman con la librería de Playwright.
