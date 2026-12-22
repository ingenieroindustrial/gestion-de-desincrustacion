# 0043 · Salida a producción

- **Estado:** propuesta en el PR de salida (22/12/2026). Ajusta los ADR 0014 y 0025
- **Origen:** Andrés pidió pasar la app a producción al cerrar la configuración de staging

## Decisión
1. **Producción abre con la configuración de staging:** catálogo, histórico de visitas, parámetros, ajustes y usuarios con su contraseña. No pasan órdenes, rondas, firmas, lotes, avisos, sesiones ni bitácora.
2. **La copia corre dentro de la acción «Producción»,** solo si la base no se ha cargado y no tiene órdenes. Deja una marca en la bitácora. Los registros de la acción muestran conteos, nunca datos.
3. **El respaldo nocturno deja de usar el entorno `production` de GitHub,** porque cada noche quedaba esperando una aprobación. Desplegar a producción sigue exigiéndola.
4. **El humo corre contra producción** después de cada despliegue.

## Pendiente
- El simulacro de restauración se hace con el primer respaldo nocturno.
