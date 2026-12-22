import { formatMonth } from "../../../shared/format.ts";
import type { MonthlyItem } from "../../../shared/scheduling/monthly.ts";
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

/** `150` → `2 h 30 min`. */
export function hours(minutes: number): string {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	return [h > 0 && `${h} h`, (m > 0 || h === 0) && `${m} min`].filter(Boolean).join(" ");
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
