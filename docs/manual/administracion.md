# Administración · Administrador

## Usuarios
**Administración → Usuarios.**
1. **Crear usuario:** nombre completo, cargo (opcional), usuario (opcional; si lo deja vacío se genera) y roles. Si el rol trabaja en una sede o un servicio, elija su alcance.
2. Al guardar aparece la **contraseña temporal** una sola vez. Entréguela a la persona; deberá cambiarla en su primer ingreso (ADR 0016).
3. Para cambiar la contraseña de alguien, abra el usuario y use **Guardar contraseña**. Sus sesiones abiertas se cierran.
4. **Desbloquear** libera una cuenta bloqueada por intentos fallidos. **Desactivar** impide el ingreso sin borrar su historia.

## Catálogo
**Catálogo** reúne sedes, pisos, servicios, tipos de activo, activos, plantillas de puntos, protocolos, luminómetros, lotes de hisopos y productos.
- Nada se borra: **Archivar** retira un elemento de la operación y conserva su historia.
- Las plantillas de puntos y los protocolos tienen versiones. **Guardar versión nueva** no cambia las órdenes que ya se crearon.

### Importar activos desde Excel
**Catálogo → Importar.**
1. **Descargue la plantilla** y llénela: una fila por habitación, área o equipo. Los equipos que están dentro de una habitación llevan el código de la habitación en la columna de ubicación (ADR 0018).
2. **Cargue el archivo.** La revisión se hace en su navegador y muestra el **resultado por fila**: filas nuevas, actualizadas y con error. Corrija los errores en el Excel y vuelva a cargarlo.
3. Confirme. Los servicios y tipos de activo que el archivo nombra deben existir antes en el catálogo.

### Etiquetas QR
**Catálogo → Etiquetas** genera las etiquetas para imprimir. Cada una abre la orden vigente del activo al escanearla.

## Configuración
**Administración → Configuración.**
- **Parámetros:** límite de luminometría (vacío mientras el Comité no lo apruebe), avisos, hora del resumen diario y reglas de ingreso. Cada cambio crea una versión con historial.
- **Metas** de los indicadores del tablero.
- **Festivos:** días en que la programación mensual no propone visitas.

Los valores sembrados dicen «EJEMPLO — validar con el Comité de Infecciones». Cámbielos cuando el Comité apruebe los definitivos.

## Política de firma
**Configuración → Texto de la firma** guarda el texto que aceptan quienes entregan, reciben y revisan. Cada cambio es una versión nueva y cada firma queda ligada a la versión vigente (ADR 0029). El texto sembrado es «EJEMPLO — validar con el área jurídica».
