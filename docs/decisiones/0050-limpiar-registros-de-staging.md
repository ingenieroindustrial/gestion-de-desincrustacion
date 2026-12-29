# 0050 · Limpiar los registros de staging

- **Estado:** propuesta (29/12/2026)
- **Origen:** Andrés pidió eliminar los registros de staging

## Decisión
1. La acción manual «Usuarios del entorno» suma dos opciones, solo para staging: `contar-registros` y `limpiar-registros`. El script rechaza cualquier otro entorno.
2. **Se borra la operación:** ciclos, lotes, órdenes, rondas con sus equipos, mediciones y firmas, indicadores, avisos y las tablas de las fases anteriores. El consecutivo de las órdenes vuelve a empezar.
3. **Se conserva la configuración:** catálogo, equipos por área, firmas registradas, usuarios, ajustes, histórico de visitas y bitácora. La limpieza queda anotada en la bitácora.
4. **Antes de borrar se guarda un respaldo completo** en el bucket privado de staging (`backups/d1/antes-de-limpiar-….sql.gz`). Si el respaldo falla, no se borra nada.
5. El borrado va en un solo lote: quita los disparadores que impiden borrar, vacía las tablas y los repone. La regla de no borrar registros operativos sigue intacta en la app y en producción.
