import { WORK_END, WORK_START } from "../round/hours.ts";

const hour = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Tope del día (ADR 0044): la suma de todas las visitas cabe en la jornada de 7:00 a 17:00. */
export const DAY_MAX_MINUTES = hour(WORK_END) - hour(WORK_START);

/** `150` → `2 h 30 min`. */
export function hours(minutes: number): string {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	return [h > 0 && `${h} h`, (m > 0 || h === 0) && `${m} min`].filter(Boolean).join(" ");
}

/** Por qué no cabe una visita más ese día, o `undefined` si cabe. */
export function dayOverflow(current: number, added: number): string | undefined {
	const total = current + added;
	return total > DAY_MAX_MINUTES
		? `Ese día quedaría con ${hours(total)} de actividades y el máximo es ${hours(DAY_MAX_MINUTES)}.`
		: undefined;
}
