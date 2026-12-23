# 0036 · Inventario de habitaciones e inventario de equipos

- **Estado:** aceptada (22/12/2026). Ajustada por el ADR 0046: un solo inventario de áreas. Amplía el ADR 0033 y ajusta el 0010
- **Origen:** pedido de Andrés: «En programación coloca algo como inventario de equipos y otro que sea inventario de habitaciones […] y que la programación esté asociada a esos dos inventarios»

## Decisión
1. **Programación** abre dos inventarios por sede: **habitaciones** y **equipos**. Reemplazan la pantalla «Parámetros».
2. En cada uno, quien programa agrega, edita y quita elementos, y define sus parámetros: incluir, frecuencia, semana, día, duración y grupo.
3. La programación del mes sale solo de esos dos inventarios. Lo que se agrega aparece en el mes y lo que se quita deja de salir.
4. Los inventarios usan los mismos registros del Catálogo. No hay dos listas que mantener.
5. **Permiso nuevo:** Coordinación y Biomédico pueden crear, editar y archivar habitaciones y equipos de su sede. Antes solo podía el Administrador. Sedes, pisos, servicios, tipos e importación desde Excel siguen siendo del Administrador.

## Consecuencias
- Quitar archiva: la historia se conserva y se puede restaurar en Catálogo. Las órdenes pendientes no se cancelan solas.
- Los equipos que están dentro de una habitación o fuera de servicio se ven aparte, porque no tienen orden propia (ADR 0018).
- Una habitación y un equipo quedan el mismo día si llevan el mismo nombre de grupo en los dos inventarios.
