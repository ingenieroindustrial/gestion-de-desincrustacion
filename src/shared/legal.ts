/** Textos legales de la aplicación (ADR 0034): pie de página y «Aviso legal». */
export const LEGAL_NOTICE =
	"Aplicación de uso interno, solo para personal autorizado de la clínica. Las firmas electrónicas se rigen por la Ley 527 de 1999 y el Decreto 2364 de 2012. Los datos personales se tratan según la Ley 1581 de 2012. No registres datos de pacientes.";

export interface LegalSection {
	title: string;
	paragraphs: readonly string[];
}

/** La política de firma vigente se muestra aparte, tal como está publicada. */
export const LEGAL_SECTIONS: readonly LegalSection[] = [
	{
		title: "Uso de la aplicación",
		paragraphs: [
			"Gestión de Desincrustación es una herramienta interna para programar, registrar y verificar la desincrustación de las áreas y los equipos biomédicos de la clínica. Solo la usa el personal que autoriza la clínica.",
			"El usuario y la contraseña son personales. Cada quien responde por lo que registra con su cuenta.",
		],
	},
	{
		title: "Datos personales",
		paragraphs: [
			"Se tratan según la Ley 1581 de 2012 y el Decreto 1377 de 2013, compilado en el Decreto Único Reglamentario 1074 de 2015.",
			"La aplicación guarda el nombre, el cargo, el usuario y, de quienes firman, la firma manuscrita y el documento si lo escriben. Se usan para dejar constancia de quién realizó, recibió y revisó cada visita.",
			"Puedes pedir que tus datos se consulten, actualicen o corrijan. Dirige la solicitud a la clínica, que es la responsable del tratamiento.",
		],
	},
	{
		title: "Datos de pacientes",
		paragraphs: [
			"La aplicación no necesita ni guarda datos de pacientes. No los escribas en notas, observaciones ni nombres de equipos.",
		],
	},
	{
		title: "Trazabilidad",
		paragraphs: [
			"Los cambios importantes quedan en una bitácora con fecha, hora y usuario, y esa bitácora no se puede modificar. Una ronda firmada queda cerrada: lo que se corrija después se agrega como adenda.",
		],
	},
];
