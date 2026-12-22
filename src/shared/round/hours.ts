import { isoWeekday } from "../scheduling/days.ts";

/** Jornada en que se hacen las visitas: lunes a viernes, de 7:00 a 17:00 (ADR 0031). */
export const WORK_START = "07:00";
export const WORK_END = "17:00";
export const WORK_HOURS_TEXT = "lunes a viernes, de 7:00 a 17:00";

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHhmm = (minutes: number) =>
	`${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * Horas con que empieza una ronda nueva: termina cuando se marcó la visita y empieza antes, según
 * la duración estándar del activo. Siempre caen dentro de la jornada; la persona las puede cambiar.
 */
export function autoTimes(
	markedAt: string,
	minutes: number,
): { startTime: string; endTime: string } {
	const open = toMinutes(WORK_START);
	const close = toMinutes(WORK_END);
	const length = Math.min(Math.max(1, Math.round(minutes)), close - open);
	const end = Math.min(close, Math.max(open + length, toMinutes(markedAt)));
	return { startTime: toHhmm(end - length), endTime: toHhmm(end) };
}

/** ¿La visita quedó por fuera de la jornada? Solo se avisa: pudo pasar de verdad. */
export const outsideWorkHours = (date: string, times: ReadonlyArray<string | null>): boolean =>
	isoWeekday(date) > 5 || times.some((t) => t && (t < WORK_START || t > WORK_END));
