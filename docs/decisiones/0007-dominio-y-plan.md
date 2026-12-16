# 0007 · Sin dominio propio y plan gratuito de Workers

- **Estado:** aceptada (16/12/2026). Reemplaza el valor por defecto inicial
- **Origen:** pregunta 7 de §14. Respuesta de Andrés: "ningún dominio, ya que solo utilizaremos las funciones gratuitas de Cloudflare por Workers"

## Decisión
- La app se publica en un subdominio `*.workers.dev` del plan **Workers Free**. No hay dominio propio.
- Las adaptaciones que esto obliga están en el ADR 0014.
