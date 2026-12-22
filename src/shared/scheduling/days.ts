import { addDays } from "../schemas/work-orders.ts";

/** Días y semanas de calendario (AAAA-MM-DD), sin zonas horarias. */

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

/** Lunes de la semana de una fecha. */
export const weekStart = (date: string) => addDays(date, 1 - isoWeekday(date));

/** Los siete días (lunes a domingo) de la semana de una fecha. */
export function weekDates(date: string): string[] {
	const start = weekStart(date);
	return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Semanas completas (lunes a domingo) que cubren un mes AAAA-MM. */
export function monthGrid(month: string): string[][] {
	const weeks: string[][] = [];
	for (let start = weekStart(`${month}-01`); start.slice(0, 7) <= month; start = addDays(start, 7))
		weeks.push(weekDates(start));
	return weeks;
}
