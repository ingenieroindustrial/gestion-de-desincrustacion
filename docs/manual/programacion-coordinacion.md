# Programación y órdenes · Líder de desincrustación

Habitaciones y equipos se manejan igual: todo es un **área**. Las áreas de la sede entran juntas a un **ciclo** de mes y medio, y GRUPO ELITE las hace en cualquier día y orden (ADR 0046).

## Abrir el ciclo
![Programación por ciclos](img/prog-1440.webp)

1. Abre **Programación** y elige la sede.
2. Toca **Abrir ciclo**. La aplicación propone 45 días seguidos; puedes cambiar el inicio y el cierre. Antes de confirmar dice cuántas áreas al día hacen falta para terminar.
3. Confirma con **Abrir ciclo**. Entran todas las áreas del inventario, menos las marcadas «Solo a mano», y aparecen en Seguimiento.

**Abrir ciclo siguiente** aparece cuando el ciclo cierra o ya no le falta nada. Lo que quedó sin realizar pasa al nuevo, va primero en la lista y cuenta como no cumplido en el anterior.

## Ver qué se ha hecho y qué falta
Arriba están el avance del ciclo, lo realizado hoy frente a la meta de **11 al día** y si el ritmo alcanza para terminar a tiempo.

### Calendario
Muestra todos los días del ciclo, semana por semana (ADR 0049):
- **Días pasados:** cuántas áreas se realizaron frente a la meta. Verde, meta cumplida; naranja, por debajo.
- **Días que vienen:** cuántas áreas **previstas** harían falta para terminar a tiempo. Es una cantidad: ningún área tiene día asignado.
- **Fines de semana y festivos** van en gris. El **inicio** y el **cierre** del ciclo llevan la casilla azul con una bandera.

Toca un día para ver todas sus áreas y abrir su ronda. Desde hoy en adelante también puedes crear una **orden puntual para ese día**.

### Lista de áreas
Tiene tres vistas:
- **Pendientes:** de la que lleva más tiempo sin visita a la más reciente. **Quitar** la saca del ciclo con un motivo, que queda en la bitácora.
- **Realizadas:** con la fecha y quién la marcó. **Ronda** abre su registro.
- **Fuera del ciclo:** áreas nuevas, quitadas o «Solo a mano». **Agregar** las suma al ciclo abierto.

Filtra por piso, servicio o búsqueda. Con **Ciclo** consultas los anteriores. **Cambiar fecha de cierre** alarga o acorta el ciclo abierto.

### Anular un ciclo
Si el ciclo se abrió por error, toca **Anular ciclo** y escribe el motivo. Lo pueden hacer el Líder y el Administrador (ADR 0047). Lo pendiente sale de Seguimiento; lo ya realizado conserva su ronda, sus firmas y su informe. Un ciclo anulado no se recupera, y al abrir otro entran de nuevo todas las áreas.

La meta diaria orienta y no bloquea nada. El Administrador la cambia en **Configuración → Parámetros**.

## Inventario de áreas
![Inventario de áreas](img/inventario-1440.webp)

El ciclo sale de este inventario, que se abre desde **Programación**. Allí puedes **agregar**, **editar** o **quitar** un área. Quitar no borra: conserva la historia, y el Administrador la puede restaurar en Catálogo.

En **Parámetros** defines cómo entra cada área:
- **Incluir** en cada ciclo o **Solo a mano**.
- **Duración**, si es distinta a la de su tipo. Con ella se sugieren las horas de la ronda.

Para cambiar varias a la vez, márcalas y elige **Cambiar parámetros**. Rigen desde el siguiente ciclo.

## Órdenes puntuales
**Orden puntual**, en Programación, crea una visita con su propia fecha: alta, aislamiento, brote o solicitud. Va arriba en Seguimiento y no hace parte del ciclo.

## Historial
Cada apertura de ciclo o cambio en bloque queda como un lote. **Deshacer** cancela lo que sigue pendiente, no borra nada y devuelve al ciclo anterior lo que había pasado. Un lote se deshace una sola vez (ADR 0020).

## Exportar
**Exportar** saca el ciclo, o un rango de fechas límite, en Excel, CSV o impreso como lista o recorrido por servicio.

## Órdenes
![Órdenes](img/ordenes-1440.webp)

Solo la ve el Administrador (ADR 0038). **Órdenes** lista todo, con filtros por texto, estado, sede, servicio y fechas.
- Selecciona varias pendientes para **reprogramarlas** o **cancelarlas** en bloque.
- El código abre el detalle: avance, luminometría, visitas anteriores y bitácora.

El Líder también puede marcar visitas en [Seguimiento Biomédica](campo-biomedica.md) y llenar o firmar [rondas](ronda-e-informe.md).
