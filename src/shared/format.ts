/**
 * Formatos de interfaz (§5.8): español de Colombia, miles con punto, fechas
 * dd/mm/aaaa y hora de 24 h en America/Bogota. Se guarda en UTC.
 */
export const TIME_ZONE = "America/Bogota";
const LOCALE = "es-CO";

const integer = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0, useGrouping: "always" });
const dateFormat = new Intl.DateTimeFormat(LOCALE, {
	timeZone: TIME_ZONE,
	day: "2-digit",
	month: "2-digit",
	year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat(LOCALE, {
	timeZone: TIME_ZONE,
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

/** `1250` → `1.250`. */
export function formatInteger(value: number): string {
	return integer.format(value);
}

/** `1250` → `1.250 RLU` (espacio sin corte para que la unidad no quede sola). */
export function formatRlu(value: number): string {
	return `${formatInteger(value)}\u00a0RLU`;
}

/** `0.873` → `87,3 %`. */
export function formatPercent(value: number, fractionDigits = 1): string {
	return `${new Intl.NumberFormat(LOCALE, {
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: fractionDigits,
	}).format(value * 100)}\u00a0%`;
}

/** Diferencia en puntos porcentuales con signo: `0.021` → `+2,1 pp`. */
export function formatPointDelta(value: number, fractionDigits = 1): string {
	const sign = value > 0 ? "+" : value < 0 ? "−" : "±";
	return `${sign}${new Intl.NumberFormat(LOCALE, {
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: fractionDigits,
	}).format(Math.abs(value) * 100)}\u00a0pp`;
}

function parts(format: Intl.DateTimeFormat, value: Date | string) {
	const date = typeof value === "string" ? new Date(value) : value;
	return Object.fromEntries(format.formatToParts(date).map((p) => [p.type, p.value]));
}

/** Fecha `dd/mm/aaaa` en Bogotá. */
export function formatDate(value: Date | string): string {
	const p = parts(dateFormat, value);
	return `${p.day}/${p.month}/${p.year}`;
}

/** Hora `HH:mm` (24 h) en Bogotá. */
export function formatTime(value: Date | string): string {
	const p = parts(timeFormat, value);
	return `${p.hour}:${p.minute}`;
}

export function formatDateTime(value: Date | string): string {
	return `${formatDate(value)} ${formatTime(value)}`;
}

/** Fecha de calendario `AAAA-MM-DD` → `dd/mm/aaaa`, sin pasar por zonas horarias. */
export function formatIsoDay(date: string): string {
	return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

const MONTHS = [
	"enero",
	"febrero",
	"marzo",
	"abril",
	"mayo",
	"junio",
	"julio",
	"agosto",
	"septiembre",
	"octubre",
	"noviembre",
	"diciembre",
];

/** Mes `AAAA-MM` → `enero de 2027`. */
export function formatMonth(month: string): string {
	return `${MONTHS[Number(month.slice(5, 7)) - 1] ?? ""} de ${month.slice(0, 4)}`;
}
