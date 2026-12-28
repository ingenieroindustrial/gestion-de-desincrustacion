/** Días de calendario (AAAA-MM-DD), sin zonas horarias. */
import { addDays } from "../schemas/work-orders.ts";

export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const WEEKDAY_LABELS: Record<IsoWeekday, string> = {
	1: "Lunes",
	2: "Martes",
	3: "Miércoles",
	4: "Jueves",
	5: "Viernes",
	6: "Sábado",
	7: "Domingo",
};

/** Día ISO de la semana (1 = lunes … 7 = domingo). */
export function isoWeekday(date: string): IsoWeekday {
	const d = new Date(`${date}T12:00:00Z`).getUTCDay();
	return (d === 0 ? 7 : d) as IsoWeekday;
}

/** Primer y último día de un mes AAAA-MM. */
export function monthRange(month: string): { from: string; to: string } {
	const [y, m] = month.split("-").map(Number) as [number, number];
	const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
	return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/** Semanas completas, de lunes a domingo, que cubren el rango. */
export function weeksBetween(from: string, to: string): string[][] {
	const weeks: string[][] = [];
	for (let monday = addDays(from, 1 - isoWeekday(from)); monday <= to; monday = addDays(monday, 7))
		weeks.push(Array.from({ length: 7 }, (_, i) => addDays(monday, i)));
	return weeks;
}

/** Meses AAAA-MM entre dos fechas, inclusive. */
export function monthsBetween(from: string, to: string): string[] {
	const months = [from.slice(0, 7)];
	for (let last = months[0] as string; last < to.slice(0, 7);) {
		last = addDays(monthRange(last).to, 1).slice(0, 7);
		months.push(last);
	}
	return months;
}
