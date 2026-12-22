export interface GuideStep {
	title: string;
	text: string;
}

/** Lo que Zero explica en cada módulo (ADR 0040): tres pasos cortos, en el orden del trabajo. */
export const GUIDES = {
	dashboard: [
		{
			title: "Así va el mes",
			text: "Aquí ve cuántas visitas programadas ya se realizaron, cuáles están vencidas y qué rondas faltan por firmar.",
		},
		{
			title: "Cada cifra se puede abrir",
			text: "Filtre por periodo, sede, servicio o tipo de activo. «Ver órdenes» muestra la lista que forma cada indicador.",
		},
		{
			title: "Dónde poner la atención",
			text: "Más abajo están las superficies que más fallan, cada servicio por semana y el plano con el estado de cada habitación.",
		},
	],
	schedule: [
		{
			title: "Yo propongo las fechas",
			text: "Elija la sede y el mes, y toque «Generar programación». Sale una visita por cada habitación y equipo que toque ese mes, en días hábiles.",
		},
		{
			title: "Usted ajusta",
			text: "Toque una fila para cambiar su fecha. También puede agregar o quitar habitaciones y equipos.",
		},
		{
			title: "Nada se guarda hasta confirmar",
			text: "Revise la propuesta y toque «Confirmar programación». Desde ahí las visitas aparecen en Seguimiento.",
		},
	],
	inventory: [
		{
			title: "De aquí sale la programación",
			text: "Están las habitaciones y los equipos de la clínica. Lo que falte en esta lista no se programa solo.",
		},
		{
			title: "Mantenga la lista al día",
			text: "Agregue, edite o quite lo que cambie. Quitar no borra la historia: el Administrador puede restaurarlo.",
		},
		{
			title: "Cada uno con sus parámetros",
			text: "Defina la frecuencia, la semana, el día y el grupo que debe ir el mismo día. Rigen desde la próxima programación.",
		},
	],
	orders: [
		{
			title: "Todo lo programado, en una lista",
			text: "Busque por habitación o equipo y filtre por estado, sede, servicio o fechas.",
		},
		{
			title: "Varias a la vez",
			text: "Marque las visitas pendientes que necesite y reprográmelas o cancélelas juntas.",
		},
		{
			title: "El código abre el detalle",
			text: "Ahí están el avance, la luminometría, las visitas anteriores y la bitácora de cambios.",
		},
	],
	followUp: [
		{
			title: "Lo que toca hacer",
			text: "En rojo lo vencido, en naranja lo pendiente y en verde lo realizado. Empiece por lo vencido.",
		},
		{
			title: "Un toque y queda marcada",
			text: "Al terminar la visita, toque «Realizada». Entra sola en el informe de rondas. Si se equivocó, puede deshacerlo.",
		},
		{
			title: "También funciona sin señal",
			text: "Lo que marque queda en el teléfono con el aviso «Por enviar» y sale solo al volver la conexión.",
		},
	],
	round: [
		{
			title: "El formato en papel, en la pantalla",
			text: "Elija la visita y registre los equipos revisados, su estado físico y si funcionan.",
		},
		{
			title: "Mida con el luminómetro",
			text: "Escriba la superficie y el valor en RLU. La aplicación propone «Cumple» o «No cumple» y usted lo confirma.",
		},
		{
			title: "Tres firmas y listo",
			text: "Firman quien entrega, quien recibe y quien revisa. Con entrega y recibido, la orden queda cerrada.",
		},
	],
	roundReport: [
		{
			title: "Una hoja por servicio y día",
			text: "Cada visita realizada entra sola aquí, en el día en que se hizo.",
		},
		{
			title: "Complete lo que falta",
			text: "«Sin luminometría» reúne las visitas sin medición. Regístrela y vuelva al informe.",
		},
		{
			title: "Firme una vez e imprima",
			text: "La firma de la hoja vale para todas las visitas de ese servicio en el día. Después puede imprimirla o guardarla en PDF.",
		},
	],
	reports: [
		{
			title: "El informe del mes",
			text: "Elija el mes y la sede. Reúne los indicadores, los servicios y las visitas sin realizar.",
		},
		{
			title: "Cuente qué se va a mejorar",
			text: "Registre las acciones de mejora antes de imprimir: salen en el mismo informe.",
		},
		{
			title: "Lleve los datos a Excel",
			text: "En exportaciones descargue la luminometría de las fechas que elija.",
		},
	],
	catalog: [
		{
			title: "La base de todo",
			text: "Sedes, pisos, servicios, habitaciones, equipos, protocolos y productos se definen aquí.",
		},
		{
			title: "Nada se borra",
			text: "«Archivar» retira un elemento de la operación y conserva su historia.",
		},
		{
			title: "Cargue muchos de una vez",
			text: "«Importar» recibe un archivo de Excel y «Etiquetas» prepara los códigos QR para imprimir.",
		},
	],
	users: [
		{
			title: "Quién entra a la aplicación",
			text: "Cree cada usuario con su nombre y sus roles. El rol decide qué módulos ve.",
		},
		{
			title: "La contraseña se ve una sola vez",
			text: "Al guardar aparece la contraseña temporal. Entréguela a la persona, que la cambia en su primer ingreso.",
		},
		{
			title: "Bloqueos y retiros",
			text: "«Desbloquear» libera una cuenta por intentos fallidos. «Desactivar» impide el ingreso sin borrar la historia.",
		},
	],
	settings: [
		{
			title: "Las reglas de la clínica",
			text: "Aquí están el límite de luminometría, los avisos y las reglas de ingreso.",
		},
		{
			title: "Las metas del Dashboard",
			text: "Las que dicen «EJEMPLO» esperan la aprobación del Comité de Infecciones. Cámbielas cuando las definan.",
		},
		{
			title: "Cada cambio deja huella",
			text: "Los parámetros guardan su historial. En «Festivos» marque los días en que no se programan visitas.",
		},
	],
} as const satisfies Record<string, readonly GuideStep[]>;
