import type { RoundState } from "../../../shared/round/schemas.ts";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { WorkOrderKind } from "../../../shared/schemas/scheduling.ts";
import type { AreaRule, CycleDates } from "../../../shared/scheduling/cycle.ts";
import type { WorkOrderQuery } from "../../../shared/schemas/work-orders.ts";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { api } from "../../lib/api.ts";
import { cachedApi } from "../../offline/cache.ts";

export interface OrderItem {
	id: string;
	code: string;
	status: WorkOrderStatus;
	kind: WorkOrderKind;
	priority: 1 | 2 | 3;
	scheduledDate: string;
	windowStart: string;
	windowEnd: string;
	notes: string | null;
	cancelReason: string | null;
	batchId: string | null;
	/** Orden de un ciclo: `scheduledDate` es su cierre. Nulo en las puntuales. */
	cycleId: string | null;
	lastVisit: string | null;
	assetId: string;
	assetCode: string;
	assetName: string;
	unitId: string;
	unitName: string;
	floorName: string;
	siteId: string;
	doneAt: string | null;
	doneByName: string | null;
	closedAt: string | null;
	/** Ronda de la orden: sin llenar, guardada o cerrada con firmas. */
	round: RoundState;
	signatures: number;
}

export interface OrderPage {
	items: OrderItem[];
	nextCursor: string | null;
	total: number | null;
	offlineCopy?: string;
}

/** Convierte los filtros en la query string de `GET /work-orders`. */
export function toSearch(q: Partial<WorkOrderQuery>): string {
	const p = new URLSearchParams();
	for (const [key, value] of Object.entries(q)) {
		if (value === undefined || value === "" || value === false) continue;
		if (Array.isArray(value)) {
			if (value.length) p.set(key, value.join(","));
		} else p.set(key, value === true ? "1" : String(value));
	}
	return p.toString();
}

export const ORDERS_KEY = ["work-orders"] as const;

/** Órdenes por páginas. Con `offline`, la última copia sigue disponible sin señal. */
export function useOrders(q: Partial<WorkOrderQuery>, { offline = false } = {}) {
	const search = toSearch(q);
	const read = offline ? cachedApi<OrderPage> : api<OrderPage>;
	return useInfiniteQuery({
		queryKey: [...ORDERS_KEY, search],
		initialPageParam: null as string | null,
		queryFn: ({ pageParam }) =>
			read(`/work-orders?${search}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`),
		getNextPageParam: (last) => last.nextCursor,
		...(offline ? { networkMode: "always" as const } : {}),
	});
}

export interface OrderSummary {
	today: string;
	counts: Record<
		"overdue" | "pending" | "urgent" | "doneToday" | "unsigned" | "unreviewed" | "unfilled",
		number
	>;
}

export function useOrderSummary(q: Partial<WorkOrderQuery>) {
	const search = toSearch(q);
	return useQuery({
		queryKey: [...ORDERS_KEY, "summary", search],
		queryFn: () => cachedApi<OrderSummary>(`/work-orders/summary?${search}`),
		networkMode: "always",
	});
}

// ── Ciclos (ADR 0046) ──────────────────────────────────────────────────

export interface CycleItem extends CycleDates {
	id: string;
	batchId: string;
	/** Áreas del ciclo, con las que no se hicieron antes del cierre. */
	total: number;
	done: number;
	pending: number;
}
export interface CycleProgress {
	siteId: string;
	today: string;
	/** Meta diaria y duración que se propone para un ciclo. */
	goal: number;
	days: number;
	/** Del más reciente al más antiguo. */
	cycles: CycleItem[];
	cycle: Omit<CycleItem, "pending" | "batchId"> | null;
	/** Todo lo realizado hoy, con las puntuales; `cycleDoneToday` solo cuenta las áreas del ciclo. */
	doneToday: number;
	cycleDoneToday: number;
	doneByDay: { date: string; n: number }[];
	holidays: string[];
}
export interface Area extends AreaRule {
	id: string;
	code: string;
	name: string;
	typeName: string;
	typeMinutes: number;
	unitId: string;
	unitName: string;
	floorId: string;
	floorName: string;
	floorLevel: number;
	lastVisit: string | null;
}
export interface CycleOrder {
	id: string;
	code: string;
	status: WorkOrderStatus;
	assetId: string;
	scheduledDate: string;
	doneAt: string | null;
	doneByName: string | null;
	notes: string | null;
	areaCode: string;
	areaName: string;
	unitId: string;
	unitName: string;
	floorId: string;
	floorName: string;
}
export interface CycleContext extends CycleProgress {
	areas: Area[];
	orders: CycleOrder[];
}

/** Ciclos, áreas y la orden de cada área en el ciclo elegido. */
export function useCycleContext(siteId: string, cycleId?: string) {
	return useQuery({
		queryKey: [...ORDERS_KEY, "cycle", siteId, cycleId ?? ""],
		queryFn: () =>
			api<CycleContext>(`/cycles/context?siteId=${siteId}${cycleId ? `&cycleId=${cycleId}` : ""}`),
		enabled: siteId !== "",
	});
}

/** Avance del ciclo en curso; la última copia sigue disponible sin señal. */
export function useCycleProgress(siteId: string | undefined) {
	return useQuery({
		queryKey: [...ORDERS_KEY, "progress", siteId ?? ""],
		queryFn: () => cachedApi<CycleProgress>(`/cycles/progress${siteId ? `?siteId=${siteId}` : ""}`),
		networkMode: "always",
	});
}

/** Una orden dentro del calendario del ciclo (ADR 0049). */
interface CalendarOrder {
	id: string;
	/** Día en que se realizó o, si sigue pendiente, su fecha. */
	date: string;
	kind: WorkOrderKind;
	areaCode: string;
	areaName: string;
	unitName: string;
	floorName: string;
}
export interface CalendarVisit extends CalendarOrder {
	inCycle: boolean;
	round: OrderItem["round"];
	signatures: number;
}
export type DatedOrder = CalendarOrder;
export interface UnitProgress {
	id: string;
	name: string;
	floorId: string;
	floorName: string;
	total: number;
	done: number;
}
export interface CalendarData extends CycleProgress {
	visits: CalendarVisit[];
	/** Pendientes con fecha propia, fuera del ciclo. */
	dated: DatedOrder[];
	units: UnitProgress[];
}

/** El ciclo día por día; la última copia sigue disponible sin señal. */
export function useCycleCalendar(siteId?: string, cycleId?: string) {
	const search = new URLSearchParams();
	if (siteId) search.set("siteId", siteId);
	if (cycleId) search.set("cycleId", cycleId);
	return useQuery({
		queryKey: [...ORDERS_KEY, "calendar", siteId ?? "", cycleId ?? ""],
		queryFn: () => cachedApi<CalendarData>(`/cycles/calendar?${search}`),
		networkMode: "always",
	});
}
