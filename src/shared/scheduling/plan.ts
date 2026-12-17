import { z } from "zod";
import { planSelectionSchema } from "../schemas/scheduling.ts";
import { hhmmSchema, isoDateSchema, minutesOfDay } from "../schemas/common.ts";
import { addDays } from "../schemas/work-orders.ts";
import {
	calendarDates,
	daysBetween,
	type IsoWeekday,
	isoWeekday,
	type Recurrence,
	recurrenceSchema,
} from "./recurrence.ts";

/**
 * Plan masivo (§4.2): genera las OD de una selección de activos con una recurrencia,
 * evita domingos y festivos según cada servicio, reparte la carga por cuadrilla y
 * detecta conflictos. Es puro: lo usan la previsualización del navegador y el servidor,
 * que regenera cada tramo desde la regla guardada (ADR 0019).
 */

/** Escrituras de D1 por OD: la fila, sus seis índices y el reparto del lote. */
export const WRITES_PER_ORDER = 9;
/** Cupo diario de escrituras de D1 en el plan Workers Free (ADR 0014). */
export const DAILY_WRITE_QUOTA = 100_000;
/** Si la configuración no lo define (ADR 0019, configurable). */
export const DEFAULT_MAX_BATCH_WRITE_SHARE = 0.5;
/** Vigencia máxima de un plan: los planes largos se parten en varios. */
export const PLAN_MAX_DAYS = 366;
/** Días que se busca hacia adelante (o atrás) un día permitido. */
const SHIFT_LIMIT = 7;

export const schedulePlanSchema = z
	.object({
		name: z
			.string({ error: "Escriba un nombre." })
			.trim()
			.min(3, "Use al menos 3 caracteres.")
			.max(80, "Use máximo 80 caracteres."),
		siteId: z.string({ error: "Elija la sede." }).min(1, "Elija la sede."),
		selection: planSelectionSchema,
		recurrence: recurrenceSchema,
		startsOn: isoDateSchema,
		endsOn: isoDateSchema,
		windowStart: hhmmSchema.nullable().default(null),
		windowEnd: hhmmSchema.nullable().default(null),
		distributeByCrew: z.boolean().default(true),
	})
	.superRefine((v, ctx) => {
		if (v.endsOn < v.startsOn)
			ctx.addIssue({
				code: "custom",
				path: ["endsOn"],
				message: "La fecha de fin debe ser igual o posterior a la de inicio.",
			});
		else if (daysBetween(v.startsOn, v.endsOn) >= PLAN_MAX_DAYS)
			ctx.addIssue({
				code: "custom",
				path: ["endsOn"],
				message: "Un plan cubre máximo un año. Divídalo en varios.",
			});
		if ((v.windowStart === null) !== (v.windowEnd === null))
			ctx.addIssue({
				code: "custom",
				path: ["windowEnd"],
				message: "Indique la hora de inicio y la de fin, o ninguna.",
			});
		else if (
			v.windowStart !== null &&
			v.windowEnd !== null &&
			minutesOfDay(v.windowEnd) <= minutesOfDay(v.windowStart)
		)
			ctx.addIssue({
				code: "custom",
				path: ["windowEnd"],
				message: "La hora de fin debe ser posterior a la de inicio.",
			});
	});
export type SchedulePlanInput = z.input<typeof schedulePlanSchema>;
export type SchedulePlan = z.infer<typeof schedulePlanSchema>;

export interface PlanAsset {
	id: string;
	code: string;
	unitId: string;
	minutes: number;
	/** Frecuencia configurada para su tipo y servicio (ADR 0009); `null` si no hay. */
	everyDays: number | null;
	status: "active" | "out_of_service" | "retired";
}
export interface PlanUnit {
	id: string;
	name: string;
	windowStart: string;
	windowEnd: string;
	skipSundays: boolean;
	skipHolidays: boolean;
}
export interface PlanCrew {
	id: string;
	name: string;
	capacityMinutes: number;
	workDays: IsoWeekday[];
}
/** Carga ya programada (OD activas) por día y cuadrilla; `crewId` nulo = sin cuadrilla. */
export interface ExistingLoad {
	date: string;
	crewId: string | null;
	minutes: number;
}
export interface PlanContext {
	assets: PlanAsset[];
	units: PlanUnit[];
	crews: PlanCrew[];
	holidays: string[];
	load: ExistingLoad[];
	/** Activos que ya tienen una OD vigente ese día. */
	taken: { assetId: string; date: string }[];
}
export interface PlanRules {
	recurrence: Recurrence;
	startsOn: string;
	endsOn: string;
	windowStart: string | null;
	windowEnd: string | null;
	distributeByCrew: boolean;
}

export interface PlannedOrder {
	assetId: string;
	date: string;
	crewId: string | null;
	windowStart: string;
	windowEnd: string;
	minutes: number;
	/** La fecha nominal caía en un día excluido y se corrió. */
	moved: boolean;
}
export const CONFLICT_KINDS = [
	"already_scheduled",
	"out_of_service",
	"no_frequency",
	"no_allowed_day",
] as const;
export type ConflictKind = (typeof CONFLICT_KINDS)[number];
export const CONFLICT_LABELS: Record<ConflictKind, string> = {
	already_scheduled: "Ya tiene una orden ese día",
	out_of_service: "Fuera de servicio o de baja",
	no_frequency: "Sin frecuencia configurada",
	no_allowed_day: "Sin un día permitido cerca",
};
export interface PlanConflict {
	assetId: string;
	assetCode: string;
	date: string | null;
	kind: ConflictKind;
}
export interface CrewDayLoad {
	crewId: string;
	minutes: number;
	capacity: number;
}
export interface DayLoad {
	date: string;
	/** Minutos ya programados más los del plan. */
	minutes: number;
	plannedMinutes: number;
	plannedOrders: number;
	capacity: number;
	overloaded: boolean;
	crews: CrewDayLoad[];
}
export interface PlanResult {
	orders: PlannedOrder[];
	conflicts: PlanConflict[];
	days: DayLoad[];
	moved: number;
	/** Ocurrencias que al correrse cayeron en otra del mismo activo y se unieron. */
	merged: number;
}

function excluded(unit: PlanUnit | undefined, date: string, holidays: Set<string>): boolean {
	if (!unit) return false;
	return (unit.skipSundays && isoWeekday(date) === 7) || (unit.skipHolidays && holidays.has(date));
}

/** Corre una fecha al siguiente día permitido (o al anterior si se sale del plan). */
function allowedDay(
	unit: PlanUnit | undefined,
	date: string,
	rules: PlanRules,
	holidays: Set<string>,
): string | null {
	if (!excluded(unit, date, holidays)) return date;
	for (let i = 1; i <= SHIFT_LIMIT; i++) {
		const next = addDays(date, i);
		if (next > rules.endsOn) break;
		if (!excluded(unit, next, holidays)) return next;
	}
	for (let i = 1; i <= SHIFT_LIMIT; i++) {
		const prev = addDays(date, -i);
		if (prev < rules.startsOn) break;
		if (!excluded(unit, prev, holidays)) return prev;
	}
	return null;
}

/**
 * Desfase de cada activo en las recurrencias por intervalo: reparte los primeros días para
 * que la carga no se amontone el día de inicio. Depende solo de la selección y la regla,
 * así que el navegador y cada tramo del servidor obtienen el mismo resultado.
 */
function intervalOffsets(
	assets: PlanAsset[],
	everyDays: (a: PlanAsset) => number | null,
	units: Map<string, PlanUnit>,
	rules: PlanRules,
	holidays: Set<string>,
): Map<string, number> {
	const span = daysBetween(rules.startsOn, rules.endsOn);
	const load = new Map<number, number>();
	const offsets = new Map<string, number>();
	const ordered = [...assets].sort((a, b) => b.minutes - a.minutes || a.id.localeCompare(b.id));
	for (const a of ordered) {
		const n = everyDays(a);
		if (!n) continue;
		const unit = units.get(a.unitId);
		let best = 0;
		let bestScore = Number.POSITIVE_INFINITY;
		for (let o = 0; o < Math.min(n, span + 1); o++) {
			const date = addDays(rules.startsOn, o);
			// Un día excluido pesa más que cualquier carga: se prefiere un día permitido.
			const score = (load.get(o) ?? 0) + (excluded(unit, date, holidays) ? 1e9 : 0);
			if (score < bestScore) {
				best = o;
				bestScore = score;
			}
		}
		offsets.set(a.id, best);
		load.set(best, (load.get(best) ?? 0) + a.minutes);
	}
	return offsets;
}

/**
 * Genera el plan. Con `range` devuelve solo las OD y días de ese tramo; el reparto por
 * cuadrilla de un día depende solo de ese día, así que un tramo coincide con el plan completo.
 */
export function buildPlan(
	rules: PlanRules,
	ctx: PlanContext,
	range: { from: string; to: string } = { from: rules.startsOn, to: rules.endsOn },
): PlanResult {
	const holidays = new Set(ctx.holidays);
	const units = new Map(ctx.units.map((u) => [u.id, u]));
	const taken = new Set(ctx.taken.map((t) => `${t.assetId}|${t.date}`));
	const conflicts: PlanConflict[] = [];
	const occurrences: Omit<PlannedOrder, "crewId">[] = [];
	let moved = 0;
	let merged = 0;

	const everyDays = (a: PlanAsset) =>
		rules.recurrence.kind === "interval"
			? rules.recurrence.everyDays
			: rules.recurrence.kind === "rules"
				? a.everyDays
				: null;
	const eligible = ctx.assets.filter((a) => {
		if (a.status !== "active") {
			conflicts.push({ assetId: a.id, assetCode: a.code, date: null, kind: "out_of_service" });
			return false;
		}
		if (rules.recurrence.kind === "rules" && !a.everyDays) {
			conflicts.push({ assetId: a.id, assetCode: a.code, date: null, kind: "no_frequency" });
			return false;
		}
		return true;
	});
	const offsets =
		rules.recurrence.kind === "interval" || rules.recurrence.kind === "rules"
			? intervalOffsets(eligible, everyDays, units, rules, holidays)
			: new Map<string, number>();
	const calendar =
		rules.recurrence.kind === "weekly" || rules.recurrence.kind === "monthly"
			? calendarDates(rules.recurrence, rules.startsOn, rules.endsOn)
			: [];

	for (const a of eligible) {
		const unit = units.get(a.unitId);
		const windowStart = rules.windowStart ?? unit?.windowStart ?? "07:00";
		const windowEnd = rules.windowEnd ?? unit?.windowEnd ?? "19:00";
		const nominal: string[] = [];
		const n = everyDays(a);
		if (n) {
			for (
				let d = addDays(rules.startsOn, offsets.get(a.id) ?? 0);
				d <= rules.endsOn;
				d = addDays(d, n)
			)
				nominal.push(d);
		} else {
			nominal.push(...calendar);
		}
		const seen = new Set<string>();
		for (const d of nominal) {
			const date = allowedDay(unit, d, rules, holidays);
			if (date === null) {
				if (d >= range.from && d <= range.to)
					conflicts.push({ assetId: a.id, assetCode: a.code, date: d, kind: "no_allowed_day" });
				continue;
			}
			if (seen.has(date)) {
				merged += 1;
				continue;
			}
			seen.add(date);
			if (date < range.from || date > range.to) continue;
			if (taken.has(`${a.id}|${date}`)) {
				conflicts.push({ assetId: a.id, assetCode: a.code, date, kind: "already_scheduled" });
				continue;
			}
			if (date !== d) moved += 1;
			occurrences.push({
				assetId: a.id,
				date,
				windowStart,
				windowEnd,
				minutes: a.minutes,
				moved: date !== d,
			});
		}
	}

	// Carga existente por día y cuadrilla.
	const existing = new Map<string, Map<string | null, number>>();
	for (const l of ctx.load) {
		if (l.date < range.from || l.date > range.to) continue;
		const day = existing.get(l.date) ?? new Map<string | null, number>();
		day.set(l.crewId, (day.get(l.crewId) ?? 0) + l.minutes);
		existing.set(l.date, day);
	}
	const byDay = new Map<string, Omit<PlannedOrder, "crewId">[]>();
	for (const o of occurrences) {
		const list = byDay.get(o.date) ?? [];
		list.push(o);
		byDay.set(o.date, list);
	}

	const orders: PlannedOrder[] = [];
	const days: DayLoad[] = [];
	const crews = [...ctx.crews].sort((a, b) => a.id.localeCompare(b.id));
	for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
		const wd = isoWeekday(date);
		const working = crews.filter((c) => c.workDays.includes(wd));
		const dayExisting = existing.get(date) ?? new Map<string | null, number>();
		const crewMinutes = new Map(working.map((c) => [c.id, dayExisting.get(c.id) ?? 0]));
		const list = (byDay.get(date) ?? []).sort(
			(a, b) => b.minutes - a.minutes || a.assetId.localeCompare(b.assetId),
		);
		for (const o of list) {
			let crewId: string | null = null;
			if (rules.distributeByCrew && working.length > 0) {
				let bestRemaining = Number.NEGATIVE_INFINITY;
				for (const c of working) {
					const remaining = c.capacityMinutes - (crewMinutes.get(c.id) ?? 0);
					if (remaining > bestRemaining) {
						bestRemaining = remaining;
						crewId = c.id;
					}
				}
				if (crewId) crewMinutes.set(crewId, (crewMinutes.get(crewId) ?? 0) + o.minutes);
			}
			orders.push({ ...o, crewId });
		}
		const plannedMinutes = list.reduce((s, o) => s + o.minutes, 0);
		let existingMinutes = 0;
		for (const m of dayExisting.values()) existingMinutes += m;
		const capacity = working.reduce((s, c) => s + c.capacityMinutes, 0);
		const minutes = existingMinutes + plannedMinutes;
		days.push({
			date,
			minutes,
			plannedMinutes,
			plannedOrders: list.length,
			capacity,
			overloaded: minutes > capacity,
			crews: working.map((c) => ({
				crewId: c.id,
				minutes: crewMinutes.get(c.id) ?? 0,
				capacity: c.capacityMinutes,
			})),
		});
	}
	return { orders, conflicts, days, moved, merged };
}

/** Costo en escrituras de D1 de un lote y si supera la parte permitida del cupo diario. */
export function writeBudget(orderCount: number, share: number = DEFAULT_MAX_BATCH_WRITE_SHARE) {
	const writes = orderCount * WRITES_PER_ORDER;
	const limit = Math.floor(DAILY_WRITE_QUOTA * share);
	return { writes, limit, quota: DAILY_WRITE_QUOTA, blocked: writes > limit };
}
