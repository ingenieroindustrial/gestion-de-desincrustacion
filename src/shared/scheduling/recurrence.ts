import { z } from "zod";
import { addDays } from "../schemas/work-orders.ts";

/**
 * Recurrencia de un plan masivo (§4.2), guardada como un subconjunto de RRULE (RFC 5545).
 * Módulo propio: la librería `rrule` no se publica desde 2023.
 *
 * - `rules`: cada activo usa la frecuencia configurada para su tipo y servicio (ADR 0009).
 * - `interval`: cada N días.
 * - `weekly`: ciertos días de la semana, cada K semanas.
 * - `monthly`: un día del mes (1 a 28, para que exista en todos los meses).
 */

export const ISO_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export type IsoWeekday = (typeof ISO_WEEKDAYS)[number];
export const WEEKDAY_LABELS: Record<IsoWeekday, string> = {
	1: "Lunes",
	2: "Martes",
	3: "Miércoles",
	4: "Jueves",
	5: "Viernes",
	6: "Sábado",
	7: "Domingo",
};
const BYDAY: Record<IsoWeekday, string> = {
	1: "MO",
	2: "TU",
	3: "WE",
	4: "TH",
	5: "FR",
	6: "SA",
	7: "SU",
};

const weekday = z.union(
	ISO_WEEKDAYS.map((d) => z.literal(d)) as [
		z.ZodLiteral<1>,
		z.ZodLiteral<2>,
		...z.ZodLiteral<IsoWeekday>[],
	],
);

export const recurrenceSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("rules") }),
	z.object({
		kind: z.literal("interval"),
		everyDays: z
			.number({ error: "Indique cada cuántos días." })
			.int("Use un número entero.")
			.min(1, "Use al menos 1 día.")
			.max(365, "Use máximo 365 días."),
	}),
	z.object({
		kind: z.literal("weekly"),
		weekdays: z.array(weekday).min(1, "Elija al menos un día.").max(7),
		everyWeeks: z.number().int().min(1, "Use al menos 1 semana.").max(8, "Use máximo 8 semanas."),
	}),
	z.object({
		kind: z.literal("monthly"),
		monthDay: z
			.number({ error: "Indique el día del mes." })
			.int("Use un número entero.")
			.min(1, "Use un día entre 1 y 28.")
			.max(28, "Use un día entre 1 y 28."),
	}),
]);
export type Recurrence = z.infer<typeof recurrenceSchema>;

/** Marca propia (permitida por RFC 5545 como `X-`) para «según la frecuencia configurada». */
const RULES_RRULE = "FREQ=DAILY;X-SOURCE=FREQUENCY_RULES";

export function toRrule(r: Recurrence): string {
	switch (r.kind) {
		case "rules":
			return RULES_RRULE;
		case "interval":
			return `FREQ=DAILY;INTERVAL=${r.everyDays}`;
		case "weekly":
			return `FREQ=WEEKLY;INTERVAL=${r.everyWeeks};BYDAY=${[...new Set(r.weekdays)]
				.sort((a, b) => a - b)
				.map((d) => BYDAY[d])
				.join(",")}`;
		case "monthly":
			return `FREQ=MONTHLY;BYMONTHDAY=${r.monthDay}`;
	}
}

/** Lee una RRULE escrita por `toRrule`; `null` si no es del subconjunto soportado. */
export function fromRrule(rrule: string): Recurrence | null {
	if (rrule === RULES_RRULE) return { kind: "rules" };
	const parts = new Map(
		rrule.split(";").map((p) => {
			const [k = "", v = ""] = p.split("=");
			return [k, v] as const;
		}),
	);
	const freq = parts.get("FREQ");
	const interval = Number(parts.get("INTERVAL") ?? "1");
	let candidate: unknown = null;
	if (freq === "DAILY") candidate = { kind: "interval", everyDays: interval };
	if (freq === "WEEKLY") {
		const codes = (parts.get("BYDAY") ?? "").split(",");
		const days = ISO_WEEKDAYS.filter((d) => codes.includes(BYDAY[d]));
		candidate = { kind: "weekly", weekdays: days, everyWeeks: interval };
	}
	if (freq === "MONTHLY")
		candidate = { kind: "monthly", monthDay: Number(parts.get("BYMONTHDAY")) };
	const parsed = recurrenceSchema.safeParse(candidate);
	return parsed.success ? parsed.data : null;
}

/** Día ISO de la semana (1 = lunes … 7 = domingo) de una fecha AAAA-MM-DD. */
export function isoWeekday(date: string): IsoWeekday {
	const d = new Date(`${date}T12:00:00Z`).getUTCDay();
	return (d === 0 ? 7 : d) as IsoWeekday;
}

/** Días entre dos fechas AAAA-MM-DD (b − a). */
export function daysBetween(a: string, b: string): number {
	return Math.round(
		(new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 86_400_000,
	);
}

/**
 * Fechas nominales de una recurrencia de calendario (semanal o mensual) entre dos fechas.
 * Las recurrencias por intervalo dependen del desfase de cada activo: ver `plan.ts`.
 */
export function calendarDates(
	r: Extract<Recurrence, { kind: "weekly" | "monthly" }>,
	startsOn: string,
	endsOn: string,
): string[] {
	const out: string[] = [];
	if (r.kind === "monthly") {
		let y = Number(startsOn.slice(0, 4));
		let m = Number(startsOn.slice(5, 7));
		for (;;) {
			const date = `${y}-${String(m).padStart(2, "0")}-${String(r.monthDay).padStart(2, "0")}`;
			if (date > endsOn) break;
			if (date >= startsOn) out.push(date);
			m += 1;
			if (m > 12) {
				m = 1;
				y += 1;
			}
		}
		return out;
	}
	const days = new Set<number>(r.weekdays);
	const weekStart = addDays(startsOn, 1 - isoWeekday(startsOn));
	for (let d = startsOn; d <= endsOn; d = addDays(d, 1)) {
		const week = Math.floor(daysBetween(weekStart, d) / 7);
		if (week % r.everyWeeks === 0 && days.has(isoWeekday(d))) out.push(d);
	}
	return out;
}

/** Meses AAAA-MM que toca un rango; cada uno es un tramo del lote (ADR 0019). */
export function monthsBetween(from: string, to: string): string[] {
	const out: string[] = [];
	let y = Number(from.slice(0, 4));
	let m = Number(from.slice(5, 7));
	const last = to.slice(0, 7);
	for (;;) {
		const key = `${y}-${String(m).padStart(2, "0")}`;
		if (key > last) break;
		out.push(key);
		m += 1;
		if (m > 12) {
			m = 1;
			y += 1;
		}
	}
	return out;
}

/** Primer y último día de un mes AAAA-MM recortados a un rango. */
export function monthRange(month: string, from: string, to: string): { from: string; to: string } {
	const [y, m] = month.split("-").map(Number) as [number, number];
	const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
	const start = `${month}-01`;
	const end = `${month}-${String(lastDay).padStart(2, "0")}`;
	return { from: start < from ? from : start, to: end > to ? to : end };
}
