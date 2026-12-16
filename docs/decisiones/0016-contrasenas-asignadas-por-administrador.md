# 0016 · El Administrador asigna y ve las contraseñas al guardarlas

- **Estado:** aceptada (16/12/2026). Complementa las ADR 0002 y 0015
- **Origen:** Andrés pidió que el Administrador pueda conocer y asignar las contraseñas, y eligió «Asignarla y verla al guardarla» en la tarjeta de decisión del 16/12/2026

## Contexto
Para «conocer» las contraseñas en cualquier momento habría que guardarlas cifradas de forma reversible. Eso contradice OWASP ASVS (V2.4: contraseñas con hash de una vía) y el deber de seguridad de la Ley 1581 de 2012: quien obtenga la base y la clave de cifrado leería las contraseñas de todos, que además suelen repetirse en otros servicios.

## Decisión
- Al crear un usuario o al asignar una contraseña, el Administrador la **escribe o la genera** en la pantalla. La respuesta de la API la devuelve y la pantalla la muestra con un botón para copiarla.
- Se sigue guardando solo el hash PBKDF2. Cerrado el aviso, no se puede volver a consultar; el Administrador puede asignar otra cuando quiera.
- Para cada usuario, el Administrador decide si debe **cambiarla en el primer ingreso**. Si no lo indica, se usa `auth.force_password_change`.
- La bitácora registra quién asignó la contraseña, si fue generada y si se exige el cambio, **nunca la contraseña**.
- Asignar una contraseña cierra las sesiones abiertas de la persona y desbloquea la cuenta.

## Consecuencias
- Se cumple lo que pidió Andrés (control total del Administrador) sin guardar contraseñas legibles.
- Si alguien olvida su contraseña, el Administrador le asigna una nueva; no hay recuperación por correo (ADR 0014).
