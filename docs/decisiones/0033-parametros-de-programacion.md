# 0033 · Parámetros de la programación automática

- **Estado:** aceptada (22/12/2026). **Reemplazada por el ADR 0046**. Amplía el ADR 0027
- **Origen:** pedido de Andrés: «El coordinador o quien programe debe poder parametrizar habitaciones y equipos para que estos se asocien en la programación automática»

## Decisión
1. **Programación › Parámetros** muestra las habitaciones y los equipos de la sede. Se cambian uno por uno o varios a la vez. Pueden hacerlo Coordinación, Biomédico y el Administrador.
2. Parámetros de cada uno:
   - **Incluir** o **Solo a mano**: lo segundo nunca entra al generar el mes.
   - **Frecuencia**: cada mes (por defecto) o cada 2, 3, 4, 6 o 12 meses, contados desde la última visita.
   - **Semana y día preferidos**: si ese día es festivo o ya pasó, se conserva la semana; si tampoco se puede, el día de la semana.
   - **Duración propia**: si está vacía, usa la del tipo de activo.
   - **Grupo**: las habitaciones y los equipos con el mismo nombre de grupo quedan el mismo día, cada uno con su orden.
3. Primero se ubica lo que tiene grupo, semana o día. El resto completa la carga del mes como en el ADR 0027.
4. Lo vencido entra aunque su frecuencia todavía no toque, salvo que esté en «Solo a mano».
5. Los parámetros viven en `schedule_rules`. Sin fila valen los valores por defecto, así que nada cambia para quien no los use. Cada cambio queda en la bitácora.

## Consecuencias
- Los cambios rigen desde la siguiente generación; las órdenes ya programadas no se mueven.
- Un equipo ubicado dentro de una habitación sigue yendo en la visita de esa habitación (ADR 0018) y no tiene parámetros propios.
- **Cobertura del mes** cuenta como al día a quien tuvo su visita dentro de su frecuencia, y no cuenta lo que va a mano.
- Las frecuencias son una decisión de la clínica. La aplicación no sugiere ninguna.
