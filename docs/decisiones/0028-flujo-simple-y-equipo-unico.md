# 0028 · Flujo simple: un equipo, dos estados que marcar y menos secciones

- **Estado:** aceptada (22/12/2026). Reemplaza los ADR 0011, 0021 y 0022. Ajusta §2, §3 y §4 de la especificación y los ADR 0005 y 0006
- **Origen:** pedido de Andrés: «elimina el concepto de cuadrilla, siempre será el mismo equipo», «mostrar opciones realizada, pendiente», «eliminemos la sección solicitudes y mi turno»

## Decisión
1. **Un solo equipo.** Todas las órdenes son de **GRUPO ELITE** (`src/shared/team.ts`). No se declara ni se asigna. Las tablas de cuadrillas se conservan sin uso.
2. **Estados de la OD:** PENDIENTE `scheduled`, REALIZADA `done`, CERRADA `closed` y CANCELADA `cancelled`. VENCIDA sigue siendo una marca derivada: pasó la fecha y está pendiente. La migración 0008 convierte los estados anteriores.
3. **Seguimiento Biomédica** agrupa lo pendiente en vencidas, para hoy, próximos 7 días y más adelante. Cada visita se marca **Realizada** o **Pendiente**, también sin señal. Se puede corregir el día y deshacer mientras la ronda no tenga firmas.
4. Marcar «Realizada» no exige la ronda. La orden queda con el aviso «Ronda sin llenar».
5. **Se retiran:** Solicitudes, Mi turno, Entregas, el escalamiento, los reprocesos y las fotos. Sus datos quedan en la base y no se borran.
6. **Roles que se asignan:** Administrador, Coordinación, Biomédico, Calidad y Gerencia. Operario, Verificador, Receptor y Solicitante siguen en la base, sin acceso a ninguna sección.
7. **Un solo menú para todos:** Tablero, Programación, Órdenes, Seguimiento Biomédica, Ronda actividades desincrustación, Informes, Catálogo, Usuarios y Configuración. Va a la izquierda en escritorio y abajo en el celular, y cada rol ve lo suyo.

## Consecuencias
- Los indicadores se redefinen: cumplimiento del programa, realizadas a tiempo, luminometría conforme a la primera, superficies conformes, rondas firmadas y cobertura del mes. Las metas sembradas siguen siendo EJEMPLO.
- Volver a un flujo con reprocesos o asignación exigiría un ADR nuevo.
