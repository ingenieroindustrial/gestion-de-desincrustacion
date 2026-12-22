# 0026 · El Administrador actúa con todos los roles

- **Estado:** aceptada (22/12/2026). Ajusta §2 (roles)
- **Origen:** pedido de Andrés: «permítele al administrador del sistema aplicar acciones de absolutamente todos los roles»

## Contexto
Hasta ahora cada rol veía y hacía solo lo suyo. El Administrador no podía registrar en campo, firmar como receptor ni pedir una desincrustación sin que le asignaran esos roles uno por uno.

## Decisión
1. Al resolver la sesión, el servidor le suma al Administrador **todos los demás roles**, con el mismo alcance de su rol de Administrador (`effectiveRoles` en `src/worker/auth/session.ts`). Todas las validaciones de permisos del servidor lo reconocen así, sin tocar cada ruta.
2. En **Usuarios** se siguen mostrando y editando solo los roles asignados: el cambio no escribe nada en la base.
3. En el escritorio, quien tenga también el rol Biomédico ve **Mi turno** y **Entregas**, y la cola sin conexión se envía igual que en el celular.
4. La barra superior del Administrador muestra solo «Administrador».
5. La bitácora sigue registrando al Administrador como autor de lo que haga con cualquier rol.

## Consecuencias
- El Administrador puede registrar ejecuciones, lecturas ATP y entregas, y firmar como receptor con su PIN. Conviene darle este rol a muy pocas personas.
- La matriz de permisos (`tests/integration/seguridad.test.ts`) refleja la regla.
