import type { MonthlyItem } from "../../../shared/scheduling/monthly.ts";
import { isOverdue } from "../../../shared/work-order/overdue.ts";
import type { MonthAsset, MonthContext, MonthOrder } from "./api.ts";

export type EntryState = "none" | "proposed" | "scheduled" | "overdue" | "done";

/** Una habitación o un equipo en el mes: con su orden, con fecha propuesta o sin programar. */
export interface Entry {
	asset: MonthAsset;
	order: MonthOrder | null;
	date: string | null;
	state: EntryState;
}

export function buildEntries(
	context: Pick<MonthContext, "assets" | "orders" | "today">,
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
		return { asset, order: null, date, state: date ? "proposed" : "none" };
	});
}

export function groupByDate(entries: readonly Entry[]): [string, Entry[]][] {
	const days = new Map<string, Entry[]>();
	for (const e of entries) {
		const key = e.date ?? "";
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
