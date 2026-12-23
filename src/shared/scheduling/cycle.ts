import { z } from "zod";
import { isoDateSchema } from "../schemas/common.ts";
import { addDays } from "../schemas/work-orders.ts";
import { isoWeekday } from "./days.ts";

/**
 * Ciclos de programación (ADR 0046). Todas las áreas de la sede entran a un ciclo común y se
 * realizan en cualquier día y orden antes del cierre. Módulo puro: lo usan cliente y servidor.
 */

/** Mes y medio. Configurable en `scheduling.cycle_days`. */
export const DEFAULT_CYCLE_DAYS = 45;
/** Meta de desincrustaciones al día. Configurable en `scheduling.daily_goal`. */
export const DEFAULT_DAILY_GOAL = 11;
/** Duración máxima de un ciclo. */
export const CYCLE_MAX_DAYS = 180;
/** Cuántos días antes o después de hoy puede empezar un ciclo. */
export const CYCLE_START_WINDOW = 60;

export interface CycleDates {
	startsOn: string;
	endsOn: string;
}

const daysBetween = (a: string, b: string) =>
	Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** Último día de un ciclo de `days` días de calendario, contando el primero. */
export const cycleEnd = (startsOn: string, days: number = DEFAULT_CYCLE_DAYS): string =>
	addDays(startsOn, days - 1);

/** Días de calendario del ciclo, contando el primero y el último. */
export const cycleLength = ({ startsOn, endsOn }: CycleDates): number =>
	daysBetween(startsOn, endsOn) + 1;

/** Días hábiles entre dos fechas, inclusive: lunes a viernes, sin festivos. */
export function workingDaysBetween(
	from: string,
	to: string,
	holidays: ReadonlySet<string> = new Set(),
): string[] {
	const out: string[] = [];
	for (let d = from; d <= to; d = addDays(d, 1))
		if (isoWeekday(d) <= 5 && !holidays.has(d)) out.push(d);
	return out;
}

export interface PaceInput {
	cycle: CycleDates;
	/** Áreas del ciclo y cuántas ya se realizaron. */
	total: number;
	done: number;
	/** Cuántas de las áreas del ciclo se realizaron hoy. */
	doneToday: number;
	goal: number;
	today: string;
	holidays?: ReadonlySet<string>;
}

export type CycleState = "upcoming" | "open" | "ended" | "complete";

export interface CyclePace {
	state: CycleState;
	remaining: number;
	/** Días hábiles que quedan, contando hoy si lo es. */
	daysLeft: number;
	/** Áreas por día hábil para terminar a tiempo, hacia arriba; `null` sin días hábiles. */
	perDay: number | null;
	/** ¿Alcanza cumpliendo la meta diaria? */
	onTrack: boolean;
}

/** Avance del ciclo y ritmo que hace falta para terminarlo antes del cierre. */
export function cyclePace(input: PaceInput): CyclePace {
	const { cycle, total, done, today, goal } = input;
	const remaining = Math.max(0, total - done);
	const from = today > cycle.startsOn ? today : cycle.startsOn;
	const daysLeft = workingDaysBetween(from, cycle.endsOn, input.holidays).length;
	// Lo de hoy vuelve a la cuenta de hoy: así el ritmo no cambia a medida que se avanza.
	const pending = remaining + (from === today ? input.doneToday : 0);
	const perDay = remaining === 0 ? 0 : daysLeft === 0 ? null : Math.ceil(pending / daysLeft);
	const state: CycleState =
		total > 0 && remaining === 0
			? "complete"
			: today > cycle.endsOn
				? "ended"
				: today < cycle.startsOn
					? "upcoming"
					: "open";
	return { state, remaining, daysLeft, perDay, onTrack: perDay !== null && perDay <= goal };
}

/** ¿Se puede abrir otro ciclo? Solo si el último ya cerró o no le queda nada pendiente. */
export function canOpenCycle(
	last: (CycleDates & { pending: number }) | null,
	today: string,
): boolean {
	return last === null || last.pending === 0 || last.endsOn < today;
}

/** Fecha de inicio que se propone: hoy, o el día siguiente al último cierre si aún no llega. */
export function proposedStart(
	last: (CycleDates & { pending: number }) | null,
	today: string,
): string {
	if (last === null || last.endsOn < today) return today;
	return last.startsOn < today ? today : addDays(last.startsOn, 1);
}

const siteId = z.string({ error: "Elige la sede." }).min(1, "Elige la sede.");

export const openCycleSchema = z
	.object({ siteId, startsOn: isoDateSchema, endsOn: isoDateSchema })
	.refine((v) => v.endsOn >= v.startsOn, {
		message: "El cierre debe ser posterior al inicio.",
		path: ["endsOn"],
	})
	.refine((v) => cycleLength(v) <= CYCLE_MAX_DAYS, {
		message: `Un ciclo dura máximo ${CYCLE_MAX_DAYS} días.`,
		path: ["endsOn"],
	});
export type OpenCycle = z.infer<typeof openCycleSchema>;

/** Roles que pueden anular un ciclo (ADR 0047). */
export const CYCLE_CANCEL_ROLES = ["coordinator", "admin"] as const;
export const canCancelCycle = (roles: readonly string[]) =>
	CYCLE_CANCEL_ROLES.some((r) => roles.includes(r));

export const cancelCycleSchema = z.object({
	reason: z
		.string({ error: "Escribe el motivo." })
		.trim()
		.min(3, "Escribe el motivo.")
		.max(300, "Usa máximo 300 caracteres."),
});

export const updateCycleSchema = z.object({ endsOn: isoDateSchema });

/** Cuántas áreas caben en una sola solicitud. */
export const AREAS_MAX = 500;
const assetIds = z
	.array(z.string().min(1))
	.min(1, "Elige al menos un área.")
	.max(AREAS_MAX, `Cambia máximo ${AREAS_MAX} a la vez.`);

export const addAreasSchema = z.object({ assetIds });

/** Parámetros de un área. Sin guardar nada, entra al ciclo con la duración de su tipo. */
export interface AreaRule {
	/** Falso: no entra sola al abrir un ciclo; se agrega a mano. */
	included: boolean;
	/** Minutos propios; nulo usa la duración del tipo. Sugiere las horas de la ronda. */
	ownMinutes: number | null;
}

export const areaRulesSchema = z.object({
	siteId,
	assetIds,
	rule: z
		.object({
			included: z.boolean(),
			ownMinutes: z
				.number({ error: "Escribe los minutos." })
				.int("Usa minutos enteros.")
				.min(5, "Escribe mínimo 5 minutos.")
				.max(600, "Escribe máximo 600 minutos.")
				.nullable(),
		})
		.partial()
		.refine((r) => Object.values(r).some((v) => v !== undefined), "No hay cambios por guardar."),
});
export type AreaRulesInput = z.input<typeof areaRulesSchema>;
