import type { Area, CycleContext, CycleOrder } from "./api.ts";

export type EntryState = "pending" | "done" | "out";

type EntryArea = Pick<
	Area,
	"id" | "code" | "name" | "unitId" | "unitName" | "floorId" | "floorName" | "lastVisit"
>;

export interface AreaEntry {
	area: EntryArea;
	order: CycleOrder | null;
	/** Pendiente incluye lo que pasó al ciclo siguiente sin realizarse. */
	state: EntryState;
}

const areaOf = (o: CycleOrder): EntryArea => ({
	id: o.assetId,
	code: o.areaCode,
	name: o.areaName,
	unitId: o.unitId,
	unitName: o.unitName,
	floorId: o.floorId,
	floorName: o.floorName,
	lastVisit: null,
});

/**
 * Cada área con su orden en el ciclo. Un área que ya no está en el inventario conserva la suya.
 * Lo pendiente va de lo más antiguo a lo más reciente; lo realizado, al revés.
 */
export function areaEntries({
	areas,
	orders,
}: Pick<CycleContext, "areas" | "orders">): AreaEntry[] {
	const byId = new Map(areas.map((a) => [a.id, a]));
	// Si se volvió a crear la orden de un área, manda la vigente sobre la que pasó de ciclo.
	const current = new Map<string, CycleOrder>();
	for (const o of orders) {
		const other = current.get(o.assetId);
		if (!other || other.status === "cancelled") current.set(o.assetId, o);
	}
	const entries: AreaEntry[] = [...current.values()].map((order) => ({
		area: byId.get(order.assetId) ?? areaOf(order),
		order,
		state: order.status === "done" || order.status === "closed" ? "done" : "pending",
	}));
	for (const area of areas)
		if (!current.has(area.id)) entries.push({ area, order: null, state: "out" });
	const byCode = (a: AreaEntry, b: AreaEntry) => a.area.code.localeCompare(b.area.code, "es");
	return entries.sort((a, b) =>
		a.state === "done" && b.state === "done"
			? (b.order?.doneAt ?? "").localeCompare(a.order?.doneAt ?? "") || byCode(a, b)
			: (a.area.lastVisit ?? "").localeCompare(b.area.lastVisit ?? "") || byCode(a, b),
	);
}
