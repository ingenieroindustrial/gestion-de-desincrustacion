# 0007 · Dominio en Cloudflare y plan Workers Paid

- **Estado:** aceptada por valor por defecto (16/12/2026)
- **Origen:** pregunta 7 de §14, sin respuesta

## Decisión
Se asume que existe dominio propio en Cloudflare y plan Workers Paid. El **envío de correo queda desactivado** (bandera de configuración) hasta confirmarlo; las notificaciones funcionan en la app.

## Consecuencias
- Para desplegar previews y staging se necesita una cuenta de Cloudflare y un token de API en GitHub Secrets.
- Browser Run (PDF), Queues y D1 Time Travel de 30 días requieren plan pago.
