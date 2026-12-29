export interface GuideStep {
	title: string;
	text: string;
}

/** Lo que Zero explica en cada módulo (ADR 0040): tres pasos cortos, en el orden del trabajo. */
export const GUIDES = {
	dashboard: [
		{
			title: "Así va el ciclo",
			text: "Aquí ves cuántas áreas llevas, si cumples la meta de cada día, qué está vencido y qué rondas faltan por firmar.",
		},
		{
			title: "Cada cifra se puede abrir",
			text: "Filtra por periodo, sede, servicio o tipo de área. «Ver órdenes» muestra la lista que forma cada indicador.",
		},
		{
			title: "Dónde poner la atención",
			text: "Más abajo están las superficies que más fallan, cada servicio por semana y el plano con el estado de cada área.",
		},
	],
	schedule: [
		{
			title: "Abre el ciclo",
			text: "Todas las áreas de la sede entran juntas y tienen mes y medio. Yo propongo las fechas y tú las puedes cambiar.",
		},
		{
			title: "Cualquier área, cualquier día",
			text: "No hay que asignar fechas. El calendario muestra lo hecho cada día y cuántas harían falta en los que vienen.",
		},
		{
			title: "Ajusta lo que haga falta",
			text: "Agrega o quita áreas, cambia la fecha de cierre y crea una orden puntual para lo que no puede esperar.",
		},
	],
	inventory: [
		{
			title: "De aquí sale la programación",
			text: "Están todas las áreas de la clínica. Lo que falte en esta lista no entra al ciclo.",
		},
		{
			title: "Mantén la lista al día",
			text: "Agrega, edita o quita lo que cambie. Quitar no borra la historia: el Administrador puede restaurarlo.",
		},
		{
			title: "Decide qué entra solo",
			text: "«Solo a mano» deja un área por fuera de los ciclos hasta que la agregues. También puedes cambiar su duración.",
		},
	],
	orders: [
		{
			title: "Todo lo programado, en una lista",
			text: "Busca por área y filtra por estado, sede, servicio o fechas.",
		},
		{
			title: "Varias a la vez",
			text: "Marca las órdenes pendientes que necesites y cancélalas juntas. Las puntuales también se pueden mover.",
		},
		{
			title: "El código abre el detalle",
			text: "Ahí están el avance, la luminometría, las visitas anteriores y la bitácora de cambios.",
		},
	],
	followUp: [
		{
			title: "Lo que falta del ciclo",
			text: "Primero lo puntual y lo vencido; después, las áreas que llevan más tiempo sin visita. En «Calendario» ves cómo va todo el ciclo.",
		},
		{
			title: "Un toque y queda marcada",
			text: "Al terminar la visita, toca «Realizada» y se agregará automáticamente al informe de rondas. Si te equivocaste, puedes deshacerlo.",
		},
		{
			title: "También funciona sin señal",
			text: "Lo que marques queda en el teléfono con el aviso «Por enviar» y se envía automáticamente al volver la conexión.",
		},
	],
	round: [
		{
			title: "El formato en papel, en la pantalla",
			text: "Toca «Llenar aquí» y registra el estado físico y funcional de cada equipo, sin salir de la lista.",
		},
		{
			title: "Mide con el luminómetro",
			text: "Escribe la superficie y el valor en RLU. La aplicación propone «Cumple» o «No cumple» y tú lo confirmas.",
		},
		{
			title: "Tres firmas y listo",
			text: "Firman quien entrega, quien recibe y quien revisa. Con entrega y recibido queda «Por revisar»; con las tres pasa a «Firmadas».",
		},
	],
	roundReport: [
		{
			title: "Una hoja por área y día",
			text: "Cada visita realizada se agrega automáticamente aquí, en el día en que se hizo.",
		},
		{
			title: "Completa lo que falta",
			text: "«Sin luminometría» reúne las visitas sin medición. Regístrala y vuelve al informe.",
		},
		{
			title: "Firma una vez e imprime",
			text: "La firma de la hoja vale para el área y los equipos que están en ella. Después puedes descargarla en PDF o imprimirla.",
		},
	],
	reports: [
		{
			title: "El informe del mes",
			text: "Elige el mes y la sede. Reúne los indicadores, los servicios y las visitas sin realizar.",
		},
		{
			title: "Cuenta qué se va a mejorar",
			text: "Registra las acciones de mejora antes de imprimir: salen en el mismo informe.",
		},
		{
			title: "Lleva los datos a Excel",
			text: "En exportaciones descarga la luminometría de las fechas que elijas.",
		},
	],
	catalog: [
		{
			title: "La base de todo",
			text: "Sedes, pisos, servicios, áreas, protocolos y productos se definen aquí.",
		},
		{
			title: "Nada se borra",
			text: "«Archivar» retira un elemento de la operación y conserva su historia.",
		},
		{
			title: "Carga muchos de una vez",
			text: "«Importar» recibe un archivo de Excel y «Etiquetas» prepara los códigos QR para imprimir.",
		},
	],
	users: [
		{
			title: "Quién entra a la aplicación",
			text: "Crea cada usuario con su nombre y sus roles. El rol decide qué módulos ve.",
		},
		{
			title: "La contraseña se ve una sola vez",
			text: "Al guardar aparece la contraseña temporal. Entrégala a la persona, que la cambia en su primer ingreso.",
		},
		{
			title: "Bloqueos y retiros",
			text: "«Desbloquear» libera una cuenta por intentos fallidos. «Desactivar» impide el ingreso sin borrar la historia.",
		},
	],
	settings: [
		{
			title: "Las reglas de la clínica",
			text: "Aquí están la meta diaria, la duración del ciclo, el límite de luminometría, los avisos y las reglas de ingreso.",
		},
		{
			title: "Las metas del Dashboard",
			text: "Las que dicen «EJEMPLO» esperan la aprobación del Comité de Infecciones. Cámbialas cuando las definan.",
		},
		{
			title: "Cada cambio deja huella",
			text: "Los parámetros guardan su historial. En «Festivos» marca los días que no cuentan como hábiles.",
		},
	],
} as const satisfies Record<string, readonly GuideStep[]>;
