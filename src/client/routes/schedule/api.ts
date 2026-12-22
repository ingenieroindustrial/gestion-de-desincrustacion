import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { WorkOrderKind } from "../../../shared/schemas/scheduling.ts";
import type { ScheduleRule } from "../../../shared/scheduling/rules.ts";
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
	assetId: string;
	assetCode: string;
	assetName: string;
	assetClass: "room" | "equipment";
	unitId: string;
	unitName: string;
	floorName: string;
	siteId: string;
	doneAt: string | null;
	doneByName: string | null;
	closedAt: string | null;
	/** Ronda de la orden: sin llenar, guardada o cerrada con firmas. */
	round: "none" | "draft" | "signed";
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
		| "overdue"
		| "today"
		| "week"
		| "later"
		| "doneToday"
		| "doneMonth"
		| "month"
		| "unsigned"
		| "unfilled",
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

// ── Programación mensual (ADR 0027) ────────────────────────────────────

export interface MonthAsset extends ScheduleRule {
	id: string;
	code: string;
	name: string;
	class: "room" | "equipment";
	unitId: string;
	unitName: string;
	floorId: string;
	floorName: string;
	floorLevel: number;
	minutes: number;
	/** Duración del tipo de activo; `minutes` ya trae la propia si la tiene. */
	typeMinutes: number;
	lastVisit: string | null;
	overdueSince: string | null;
	plannedBefore: string | null;
}
export interface MonthOrder {
	id: string;
	code: string;
	status: WorkOrderStatus;
	date: string;
	assetId: string;
	/** Duración de la visita: la propia del activo o la de su tipo. */
	minutes: number;
}
export interface MonthContext {
	month: string;
	today: string;
	assets: MonthAsset[];
	orders: MonthOrder[];
	holidays: { date: string; name: string }[];
	maxBatchWriteShare: number;
}

export function useMonth(siteId: string, month: string) {
	return useQuery({
		queryKey: [...ORDERS_KEY, "month", siteId, month],
		queryFn: () => api<MonthContext>(`/monthly/context?siteId=${siteId}&month=${month}`),
		enabled: siteId !== "",
	});
}
