import { formatInteger, formatMonth } from "../../../shared/format.ts";
import type { MonthlyAsset, MonthlyItem } from "../../../shared/scheduling/monthly.ts";
import { type IsoWeekday, WEEKDAY_LABELS } from "../../../shared/scheduling/days.ts";
import {
	everyLabel,
	isDue,
	nextDueMonth,
	type ScheduleRule,
	WEEK_LABELS,
} from "../../../shared/scheduling/rules.ts";
import { isOverdue } from "../../../shared/work-order/overdue.ts";
import type { MonthAsset, MonthContext, MonthOrder } from "./api.ts";

export type EntryState = "none" | "skipped" | "proposed" | "scheduled" | "overdue" | "done";

/** Una habitación o un equipo en el mes: con su orden, con fecha propuesta, sin programar o fuera de la automática. */
export interface Entry {
	asset: MonthAsset;
	order: MonthOrder | null;
	date: string | null;
	state: EntryState;
}

export function buildEntries(
	context: Pick<MonthContext, "assets" | "orders" | "today" | "month">,
	proposal: readonly MonthlyItem[] | null,
): Entry[] {
	const proposed = new Map((proposal ?? []).map((i) => [i.assetId, i.date]));
	const orders = new Map<string, MonthOrder>();
	for (const o of context.orders) {
		const current = orders.get(o.assetId);
		// Con varias órdenes en el mes manda la que sigue pendiente.
		if (!current || (current.status !== "scheduled" && o.status === "scheduled"))
			orders.set(o.assetId, o);
	}
	return context.assets.map((asset) => {
		const order = orders.get(asset.id) ?? null;
		if (order)
			return {
				asset,
				order,
				date: order.date,
				state:
					order.status !== "scheduled"
						? "done"
						: isOverdue(order.status, order.date, context.today)
							? "overdue"
							: "scheduled",
			};
		const date = proposed.get(asset.id) ?? null;
		if (date) return { asset, order: null, date, state: "proposed" };
		const due = isDue(asset, lastPlanned(asset), asset.overdueSince !== null, context.month);
		return { asset, order: null, date, state: due ? "none" : "skipped" };
	});
}

const plural = (n: number, one: string, many: string) =>
	`${formatInteger(n)} ${n === 1 ? one : many}`;

/** `12 habitaciones y 3 equipos`. Omite la clase que no tiene ninguno. */
export function classCount(entries: readonly Entry[]): string {
	const rooms = entries.filter((e) => e.asset.class === "room").length;
	const equipment = entries.length - rooms;
	return [
		rooms > 0 && plural(rooms, "habitación", "habitaciones"),
		equipment > 0 && plural(equipment, "equipo", "equipos"),
	]
		.filter(Boolean)
		.join(" y ");
}

/**
 * Lo que sigue sin programar en un mes que ya tiene órdenes o propuesta (ADR 0042).
 * Si aún no se ha programado nada, no hay de qué avisar.
 */
export function pendingToSchedule(entries: readonly Entry[]): Entry[] {
	return entries.some((e) => e.date) ? entries.filter((e) => e.state === "none") : [];
}

/** Última visita o, si es posterior, la que ya está programada para un mes anterior. */
export function lastPlanned(asset: Pick<MonthAsset, "lastVisit" | "plannedBefore">): string | null {
	const { lastVisit, plannedBefore } = asset;
	return (plannedBefore ?? "") > (lastVisit ?? "") ? plannedBefore : lastVisit;
}

/** Por qué no entra en la propuesta automática de este mes. */
export function skipReason(asset: MonthAsset): string {
	if (!asset.included) return "Solo a mano";
	const next = nextDueMonth(asset, lastPlanned(asset));
	return next ? `Toca en ${formatMonth(next)}` : "No entra";
}

/** Sección de la lista para lo que no entra este mes: va de última. */
export const SKIPPED = "no-entra";

export function groupByDate(entries: readonly Entry[]): [string, Entry[]][] {
	const days = new Map<string, Entry[]>();
	for (const e of entries) {
		const key = e.date ?? (e.state === "skipped" ? SKIPPED : "");
		const list = days.get(key);
		if (list) list.push(e);
		else days.set(key, [e]);
	}
	return [...days].sort(([a], [b]) => a.localeCompare(b));
}

/** Minutos de cada día: todas las órdenes de la sede más lo propuesto, sin importar el filtro. */
export function loadByDay(
	orders: readonly MonthOrder[],
	entries: readonly Entry[],
): Record<string, number> {
	const load: Record<string, number> = {};
	const add = (date: string, minutes: number) => {
		load[date] = (load[date] ?? 0) + minutes;
	};
	for (const o of orders) add(o.date, o.minutes);
	for (const e of entries) if (e.state === "proposed" && e.date) add(e.date, e.asset.minutes);
	return load;
}

/** Lo que necesita el reparto automático de una habitación o un equipo. */
export function toMonthlyAsset(asset: MonthAsset): MonthlyAsset {
	return {
		id: asset.id,
		code: asset.code,
		floorLevel: asset.floorLevel,
		minutes: asset.minutes,
		lastVisit: asset.lastVisit,
		overdue: asset.overdueSince !== null,
		preferredWeek: asset.preferredWeek,
		preferredWeekday: asset.preferredWeekday,
		groupName: asset.groupName,
	};
}

/**
 * Lo propuesto sin guardar que puede cambiar de día para nivelar (ADR 0044): no se mueve lo que
 * la persona ubicó a mano ni lo que tiene semana, día o grupo en sus parámetros.
 */
export function movableEntries(
	entries: readonly Entry[],
	proposal: readonly MonthlyItem[],
): { asset: MonthlyAsset; date: string }[] {
	const byHand = new Set(proposal.filter((i) => i.byHand).map((i) => i.assetId));
	return entries.flatMap(({ asset, date, state }) =>
		state === "proposed" &&
		date &&
		!byHand.has(asset.id) &&
		!asset.preferredWeek &&
		!asset.preferredWeekday &&
		!asset.groupName
			? [{ asset: toMonthlyAsset(asset), date }]
			: [],
	);
}

/** Preferencia de fecha: «primera semana, martes». Vacío si va cualquier día hábil. */
export function dayPreference(rule: Pick<ScheduleRule, "preferredWeek" | "preferredWeekday">) {
	return [
		rule.preferredWeek && WEEK_LABELS[rule.preferredWeek]?.toLowerCase(),
		rule.preferredWeekday && WEEKDAY_LABELS[rule.preferredWeekday as IsoWeekday].toLowerCase(),
	]
		.filter(Boolean)
		.join(", ");
}

/** Los parámetros en una frase: «cada mes, primera semana, junto con UCI adultos». */
export function ruleSummary(rule: ScheduleRule): string {
	if (!rule.included) return "no se incluye; se programa a mano";
	return [
		everyLabel(rule.everyMonths).toLowerCase(),
		dayPreference(rule) || "cualquier día hábil",
		rule.groupName && `en el grupo ${rule.groupName}`,
	]
		.filter(Boolean)
		.join(", ");
}
