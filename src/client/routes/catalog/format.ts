/** Fecha de calendario (AAAA-MM-DD) en Bogotá de un instante ISO. */
export function bogotaDate(iso: string): string {
	return new Intl.DateTimeFormat("en-CA", {
		timeZone: "America/Bogota",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(new Date(iso));
}

/** Medianoche de Bogotá (UTC−5, sin horario de verano) de una fecha AAAA-MM-DD. */
export function fromBogotaDate(date: string): string {
	return `${date}T00:00:00-05:00`;
}
