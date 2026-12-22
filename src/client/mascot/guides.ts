import type { Pose } from "./poses.ts";

export interface GuideStep {
	title: string;
	text: string;
	pose: Pose;
}

/** Lo que Zero explica en cada módulo (ADR 0040): tres pasos cortos, en el orden del trabajo. */
export const GUIDES = {
	dashboard: [
		{
			title: "Así va el mes",
			text: "Aquí ve cuántas visitas programadas ya se realizaron, cuáles están vencidas y qué rondas faltan por firmar.",
			pose: "thumbs",
		},
		{
			title: "Cada cifra se puede abrir",
			text: "Filtre por periodo, sede, servicio o tipo de activo. «Ver órdenes» muestra la lista que forma cada indicador.",
			pose: "clipboard",
		},
		{
			title: "Para un televisor o una reunión",
			text: "«Abrir sala de situación» deja lo principal en pantalla oscura y cambia de vista sola.",
			pose: "squeegee",
		},
	],
	schedule: [
		{
			title: "Yo propongo las fechas",
			text: "Elija la sede y el mes, y toque «Generar programación». Sale una visita por cada habitación y equipo que toque ese mes, en días hábiles.",
			pose: "clipboard",
		},
		{
			title: "Usted ajusta",
			text: "Toque una fila para cambiar su fecha. También puede agregar o quitar habitaciones y equipos.",
			pose: "spray",
		},
		{
			title: "Nada se guarda hasta confirmar",
			text: "Revise la propuesta y toque «Confirmar programación». Desde ahí las visitas aparecen en Seguimiento.",
			pose: "thumbs",
		},
	],
	inventory: [
		{
			title: "De aquí sale la programación",
			text: "Están las habitaciones y los equipos de la clínica. Lo que falte en esta lista no se programa solo.",
			pose: "clipboard",
		},
		{
			title: "Mantenga la lista al día",
			text: "Agregue, edite o quite lo que cambie. Quitar no borra la historia: el Administrador puede restaurarlo.",
			pose: "recycle",
		},
		{
			title: "Cada uno con sus parámetros",
			text: "Defina la frecuencia, la semana, el día y el grupo que debe ir el mismo día. Rigen desde la próxima programación.",
			pose: "thumbs",
		},
	],
	orders: [
		{
			title: "Todo lo programado, en una lista",
			text: "Busque por habitación o equipo y filtre por estado, sede, servicio o fechas.",
			pose: "squeegee",
		},
		{
			title: "Varias a la vez",
			text: "Marque las visitas pendientes que necesite y reprográmelas o cancélelas juntas.",
			pose: "clipboard",
		},
		{
			title: "El código abre el detalle",
			text: "Ahí están el avance, la luminometría, las visitas anteriores y la bitácora de cambios.",
			pose: "thumbs",
		},
	],
	followUp: [
		{
			title: "Lo que toca hacer",
			text: "En rojo lo vencido, en naranja lo pendiente y en verde lo realizado. Empiece por lo vencido.",
			pose: "mop",
		},
		{
			title: "Un toque y queda marcada",
			text: "Al terminar la visita, toque «Realizada». Entra sola en el informe de rondas. Si se equivocó, puede deshacerlo.",
			pose: "kneel",
		},
		{
			title: "También funciona sin señal",
			text: "Lo que marque queda en el teléfono con el aviso «Por enviar» y sale solo al volver la conexión.",
			pose: "thumbs",
		},
	],
	round: [
		{
			title: "El formato en papel, en la pantalla",
			text: "Elija la visita y registre los equipos revisados, su estado físico y si funcionan.",
			pose: "clipboard",
		},
		{
			title: "Mida con el luminómetro",
			text: "Escriba la superficie y el valor en RLU. La aplicación propone «Cumple» o «No cumple» y usted lo confirma.",
			pose: "spray",
		},
		{
			title: "Tres firmas y listo",
			text: "Firman quien entrega, quien recibe y quien revisa. Con entrega y recibido, la orden queda cerrada.",
			pose: "celebrate",
		},
	],
	roundReport: [
		{
			title: "Una hoja por servicio y día",
			text: "Cada visita realizada entra sola aquí, en el día en que se hizo.",
			pose: "clipboard",
		},
		{
			title: "Complete lo que falta",
			text: "«Sin luminometría» reúne las visitas sin medición. Regístrela y vuelva al informe.",
			pose: "spray",
		},
		{
			title: "Firme una vez e imprima",
			text: "La firma de la hoja vale para todas las visitas de ese servicio en el día. Después puede imprimirla o guardarla en PDF.",
			pose: "thumbs",
		},
	],
	reports: [
		{
			title: "El informe del mes",
			text: "Elija el mes y la sede. Reúne los indicadores, los servicios y las visitas sin realizar.",
			pose: "clipboard",
		},
		{
			title: "Cuente qué se va a mejorar",
			text: "Registre las acciones de mejora antes de imprimir: salen en el mismo informe.",
			pose: "squeegee",
		},
		{
			title: "Lleve los datos a Excel",
			text: "En exportaciones descargue la luminometría de las fechas que elija.",
			pose: "thumbs",
		},
	],
	catalog: [
		{
			title: "La base de todo",
			text: "Sedes, pisos, servicios, habitaciones, equipos, protocolos y productos se definen aquí.",
			pose: "recycle",
		},
		{
			title: "Nada se borra",
			text: "«Archivar» retira un elemento de la operación y conserva su historia.",
			pose: "clipboard",
		},
		{
			title: "Cargue muchos de una vez",
			text: "«Importar» recibe un archivo de Excel y «Etiquetas» prepara los códigos QR para imprimir.",
			pose: "thumbs",
		},
	],
	users: [
		{
			title: "Quién entra a la aplicación",
			text: "Cree cada usuario con su nombre y sus roles. El rol decide qué módulos ve.",
			pose: "thumbs",
		},
		{
			title: "La contraseña se ve una sola vez",
			text: "Al guardar aparece la contraseña temporal. Entréguela a la persona, que la cambia en su primer ingreso.",
			pose: "clipboard",
		},
		{
			title: "Bloqueos y retiros",
			text: "«Desbloquear» libera una cuenta por intentos fallidos. «Desactivar» impide el ingreso sin borrar la historia.",
			pose: "squeegee",
		},
	],
	settings: [
		{
			title: "Las reglas de la clínica",
			text: "Aquí están el límite de luminometría, los avisos y las reglas de ingreso.",
			pose: "kneel",
		},
		{
			title: "Las metas del tablero",
			text: "Las que dicen «EJEMPLO» esperan la aprobación del Comité de Infecciones. Cámbielas cuando las definan.",
			pose: "clipboard",
		},
		{
			title: "Cada cambio deja huella",
			text: "Los parámetros guardan su historial. En «Festivos» marque los días en que no se programan visitas.",
			pose: "thumbs",
		},
	],
} as const satisfies Record<string, readonly GuideStep[]>;
