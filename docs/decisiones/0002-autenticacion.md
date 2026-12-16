# 0002 · Autenticación con Cloudflare Access y Microsoft 365

- **Estado:** aceptada con dependencia externa (16/12/2026)
- **Origen:** pregunta 2 de §14. Respuesta: Microsoft 365, dominio `clinicamedical.com.co`

## Contexto
§6.3 recomienda Cloudflare Access delante de la app, conectado al proveedor de identidad de la clínica. Conectar Microsoft Entra ID exige que TI registre una aplicación y entregue *Application (client) ID*, *Directory (tenant) ID* y un *client secret*. Aún no se ha confirmado quién lo hace.

## Decisión
- Opción A de §6.3: Cloudflare Access + validación del JWT `Cf-Access-Jwt-Assertion` en el Worker en cada solicitud; el correo se mapea a un usuario con roles en D1.
- Mientras TI no registre la aplicación: **PIN de un solo uso por correo**, con política limitada a `@clinicamedical.com.co`.
- Cuando TI entregue los datos, se conecta Entra ID sin cambios en la app.
- En local y en pruebas se usa un validador de JWT simulado; nunca un "bypass" en entornos desplegados.
- `/verificar/{código}` queda fuera de Access (ruta pública con limitación de tasa).

## Consecuencias
- Requiere acceso de administrador a Cloudflare Zero Trust para crear la aplicación de Access.
- Los receptores sin cuenta firman desde la sesión del operario (ver 0006).
