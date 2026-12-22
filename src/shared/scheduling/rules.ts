import { z } from "zod";
import type { MonthlyAsset } from "./monthly.ts";

/**
 * Parámetros de la programación automática por habitación o equipo (ADR 0033). Quien no
 * tiene parámetros usa estos valores: una visita cada mes, cualquier día hábil y sin grupo.
 */
export interface ScheduleRule {
	/** Falso: solo se programa a mano. */
	included: boolean;
	everyMonths: number;
	/** 1 a 4: días 1–7, 8–14, 15–21 y del 22 en adelante. */
	preferredWeek: number | null;
	/** 1 lunes … 5 viernes. */
	preferredWeekday: number | null;
	/** Minutos propios; nulo usa la duración del tipo de activo. */
	ownMinutes: number | null;
	/** Lo que comparte grupo se programa el mismo día. */
	groupName: string | null;
}

export const DEFAULT_RULE: ScheduleRule = {
	included: true,
	everyMonths: 1,
	preferredWeek: null,
	preferredWeekday: null,
	ownMinutes: null,
	groupName: null,
};

export const EVERY_MONTHS = [1, 2, 3, 4, 6, 12] as const;

export const everyLabel = (n: number): string => (n === 1 ? "Cada mes" : `Cada ${n} meses`);

export const WEEK_LABELS: Record<number, string> = {
	1: "Primera semana",
	2: "Segunda semana",
	3: "Tercera semana",
	4: "Del 22 en adelante",
};

export const weekOfMonth = (date: string): number =>
	Math.min(4, Math.ceil(Number(date.slice(8)) / 7));

/** «UCI  lunes» y «uci lunes» son el mismo grupo. */
export const groupKey = (name: string | null): string | null =>
	name?.trim().replace(/\s+/g, " ").toLocaleLowerCase("es") || null;

const monthNumber = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

/** Primer mes (AAAA-MM) en el que vuelve a tocar; nulo si toca siempre. */
export function nextDueMonth(
	rule: Pick<ScheduleRule, "everyMonths">,
	lastVisit: string | null,
): string | null {
	if (rule.everyMonths <= 1 || !lastVisit) return null;
	const n = monthNumber(lastVisit) + rule.everyMonths - 1;
	return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
}

/** Decide si entra en la propuesta del mes. Lo vencido entra siempre que esté incluido. */
export function isDue(
	rule: Pick<ScheduleRule, "included" | "everyMonths">,
	lastVisit: string | null,
	overdue: boolean,
	month: string,
): boolean {
	if (!rule.included) return false;
	const next = nextDueMonth(rule, lastVisit);
	return overdue || next === null || next <= month;
}

/** Días que cumplen la preferencia. Si ninguno sirve (festivos), se cede primero el día y luego la semana. */
export function preferredDays(
	asset: Pick<MonthlyAsset, "preferredWeek" | "preferredWeekday">,
	days: readonly string[],
	weekdayOf: (date: string) => number,
): readonly string[] {
	const { preferredWeek: week, preferredWeekday: weekday } = asset;
	const inWeek = (d: string) => !week || weekOfMonth(d) === week;
	const onDay = (d: string) => !weekday || weekdayOf(d) === weekday;
	for (const fits of [(d: string) => inWeek(d) && onDay(d), inWeek, onDay]) {
		const found = days.filter(fits);
		if (found.length > 0) return found;
	}
	return days;
}

export const RULES_MAX_ASSETS = 500;

/** Cambio de parámetros para uno o varios activos: solo se guardan los campos enviados. */
export const scheduleRulesSchema = z.object({
	siteId: z.string({ error: "Elija la sede." }).min(1, "Elija la sede."),
	assetIds: z
		.array(z.string().min(1))
		.min(1, "Elija al menos una habitación o un equipo.")
		.max(RULES_MAX_ASSETS, `Cambie máximo ${RULES_MAX_ASSETS} a la vez.`),
	rule: z
		.object({
			included: z.boolean(),
			everyMonths: z.number().int().min(1).max(12, "Elija máximo 12 meses."),
			preferredWeek: z.number().int().min(1).max(4).nullable(),
			preferredWeekday: z.number().int().min(1).max(5).nullable(),
			ownMinutes: z
				.number({ error: "Escriba los minutos." })
				.int("Use minutos enteros.")
				.min(5, "Escriba mínimo 5 minutos.")
				.max(600, "Escriba máximo 600 minutos.")
				.nullable(),
			groupName: z
				.string()
				.trim()
				.max(60, "Use máximo 60 caracteres.")
				.transform((v) => v.replace(/\s+/g, " ") || null)
				.nullable(),
		})
		.partial()
		.refine((r) => Object.values(r).some((v) => v !== undefined), "No hay cambios por guardar."),
});
export type ScheduleRulesInput = z.input<typeof scheduleRulesSchema>;
export type ScheduleRulePatch = ScheduleRulesInput["rule"];
