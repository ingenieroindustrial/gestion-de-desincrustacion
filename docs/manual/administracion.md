# Administración · Administrador

## Usuarios
**Administración → Usuarios.**
1. **Crear usuario:** nombre completo, cargo (opcional), usuario (opcional; si lo dejas vacío se genera) y roles. Si el rol trabaja en una sede o un servicio, elige su alcance.
2. Al guardar aparece la **contraseña temporal** una sola vez. Entrégala a la persona; deberá cambiarla en su primer ingreso (ADR 0016).
3. Para cambiar la contraseña de alguien, abre el usuario y usa **Guardar contraseña**. Sus sesiones abiertas se cierran.
4. **Desbloquear** libera una cuenta bloqueada por intentos fallidos. **Desactivar** impide el ingreso sin borrar su historia.

## Catálogo
**Catálogo** reúne sedes, pisos, servicios, tipos de área, áreas, plantillas de puntos, protocolos, luminómetros, lotes de hisopos y productos.
- Nada se borra: **Archivar** retira un elemento de la operación y conserva su historia.
- Las plantillas de puntos y los protocolos tienen versiones. **Guardar versión nueva** no cambia las órdenes que ya se crearon.

### Importar áreas desde Excel
**Catálogo → Importar.**
1. **Descarga la plantilla** y llénala: una fila por área, sea un espacio o un equipo. Los equipos que están dentro de otra área llevan su código en la columna «Dentro de (código)» (ADR 0018).
2. **Carga el archivo.** La revisión se hace en tu navegador y muestra el **resultado por fila**: filas nuevas, actualizadas y con error. Corrige los errores en el Excel y vuelve a cargarlo.
3. Confirma. Los servicios y tipos de área que el archivo nombra deben existir antes en el catálogo.

### Etiquetas QR
**Catálogo → Etiquetas** genera las etiquetas para imprimir. Cada una abre la orden vigente del área al escanearla.

## Configuración
**Administración → Configuración.**
- **Parámetros:** límite de luminometría (50 RLU), meta diaria (11), días del ciclo (45), avisos, hora del resumen diario y reglas de ingreso. Cada cambio crea una versión con historial.
- **Metas** de los indicadores del Dashboard.
- **Festivos:** días que no cuentan como hábiles al calcular el ritmo del ciclo.

Los valores sembrados dicen «EJEMPLO — validar con el Comité de Infecciones». Cámbialos cuando el Comité apruebe los definitivos.

## Política de firma
**Configuración → Texto de la firma** guarda el texto que aceptan quienes entregan, reciben y revisan. Cada cambio es una versión nueva y cada firma queda ligada a la versión vigente (ADR 0029). Todos lo pueden leer en **Aviso legal**, enlazado al pie de cada pantalla (ADR 0034).
