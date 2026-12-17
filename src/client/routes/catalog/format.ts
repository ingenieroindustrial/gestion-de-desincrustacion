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

/** Días hábiles «1,2,3» como texto corto: «Lun a Mié». */
const DAY_NAMES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
export function formatWorkDays(value: string): string {
	const days = value
		.split(",")
		.map(Number)
		.filter((d) => d >= 1 && d <= 7)
		.sort((a, b) => a - b);
	if (days.length === 7) return "Todos los días";
	const contiguous = days.every((d, i) => i === 0 || d === (days[i - 1] ?? 0) + 1);
	if (contiguous && days.length > 2)
		return `${DAY_NAMES[(days[0] ?? 1) - 1]} a ${DAY_NAMES[(days.at(-1) ?? 1) - 1]}`;
	return days.map((d) => DAY_NAMES[d - 1]).join(", ");
}
