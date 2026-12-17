import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { WorkOrderKind } from "../../../shared/schemas/scheduling.ts";
import type { WorkOrderQuery } from "../../../shared/schemas/work-orders.ts";
import type { WorkOrderStatus } from "../../../shared/work-order/states.ts";
import { api } from "../../lib/api.ts";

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
	siteId: string;
	crewId: string | null;
	crewName: string | null;
	assigneeId: string | null;
	assigneeName: string | null;
}

interface OrderPage {
	items: OrderItem[];
	nextCursor: string | null;
	total: number | null;
}

export interface Assignees {
	crews: { id: string; name: string; siteId: string }[];
	operators: { id: string; fullName: string; crewIds: string[] }[];
}

export interface SavedFilter {
	id: string;
	name: string;
	query: Partial<WorkOrderQuery>;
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

export function useOrders(q: Partial<WorkOrderQuery>) {
	const search = toSearch(q);
	return useInfiniteQuery({
		queryKey: [...ORDERS_KEY, search],
		initialPageParam: null as string | null,
		queryFn: ({ pageParam }) =>
			api<OrderPage>(
				`/work-orders?${search}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
			),
		getNextPageParam: (last) => last.nextCursor,
	});
}

export function useAssignees() {
	return useQuery({
		queryKey: ["work-orders", "assignees"],
		queryFn: () => api<Assignees>("/work-orders/assignees"),
		staleTime: 60_000,
	});
}

export function useSavedFilters() {
	return useQuery({
		queryKey: ["saved-filters", "schedule"],
		queryFn: () => api<SavedFilter[]>("/saved-filters?view=schedule"),
	});
}
