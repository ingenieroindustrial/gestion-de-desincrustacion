import { formatInteger, formatIsoDay } from "../../../shared/format.ts";
import { type CycleDates, type CyclePace, cyclePace } from "../../../shared/scheduling/cycle.ts";
import type { CycleProgress } from "./api.ts";

/** «04/01/2027 al 17/02/2027». */
export const cycleRange = ({ startsOn, endsOn }: CycleDates) =>
	`${formatIsoDay(startsOn)} al ${formatIsoDay(endsOn)}`;

export const areaCount = (n: number) => `${formatInteger(n)} ${n === 1 ? "área" : "áreas"}`;

const dayCount = (n: number) =>
	`${n === 1 ? "queda" : "quedan"} ${formatInteger(n)} ${n === 1 ? "día hábil" : "días hábiles"}`;

/** Ritmo del ciclo que trae el avance; nulo si la sede no tiene ciclo. */
export function paceOf(progress: CycleProgress): CyclePace | null {
	const { cycle, goal, today } = progress;
	return (
		cycle &&
		cyclePace({
			cycle,
			total: cycle.total,
			done: cycle.done,
			doneToday: progress.cycleDoneToday,
			goal,
			today,
			holidays: new Set(progress.holidays),
		})
	);
}

/** Cómo va el ciclo, en una frase, y si pide atención. */
export function paceText(pace: CyclePace, progress: CycleProgress) {
	const { remaining, daysLeft, perDay, onTrack } = pace;
	const { goal, cycle } = progress;
	const missing = `${remaining === 1 ? "Falta" : "Faltan"} ${areaCount(remaining)}`;
	if (pace.state === "complete")
		return { text: "Todas las áreas quedaron realizadas.", late: false };
	if (pace.state === "ended")
		return { text: `El ciclo cerró y ${missing.toLowerCase()} por realizar.`, late: true };
	if (pace.state === "upcoming")
		return { text: `Empieza el ${formatIsoDay(cycle?.startsOn ?? progress.today)}.`, late: false };
	if (perDay === null)
		return { text: `${missing} y ya no quedan días hábiles antes del cierre.`, late: true };
	const need = `${missing} y ${dayCount(daysLeft)}`;
	return onTrack
		? { text: `${need}: con ${formatInteger(perDay)} al día se termina a tiempo.`, late: false }
		: {
				text: `${need}: hacen falta ${formatInteger(perDay)} al día, más que la meta de ${formatInteger(goal)}.`,
				late: true,
			};
}
