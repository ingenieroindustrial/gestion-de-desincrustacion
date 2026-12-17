import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { bogotaHhmm } from "../../../../shared/schemas/work-orders.ts";
import { queryClient } from "../../../auth/session.ts";
import { api } from "../../../lib/api.ts";
import { type Assignees, ORDERS_KEY, type OrderItem } from "../api.ts";

/** Orden del calendario: la fila de la programación con sus minutos estándar. */
export interface CalendarOrder extends OrderItem {
	minutes: number;
}

export interface CalendarCrew {
	id: string;
	name: string;
	capacityMinutes: number;
	workDays: string;
	/** Turno HH:MM de Bogotá. */
	shiftStart: string;
	shiftEnd: string;
}

export interface CalendarData {
	from: string;
	to: string;
	items: CalendarOrder[];
	truncated: boolean;
	crews: CalendarCrew[];
}

export const CALENDAR_KEY = [...ORDERS_KEY, "calendar"] as const;

export function useCalendar(siteId: string, from: string, to: string, crewId = "") {
	const p = new URLSearchParams({ siteId, from, to });
	if (crewId) p.set("crewId", crewId);
	return useQuery({
		queryKey: [...CALENDAR_KEY, p.toString()],
		queryFn: () => api<CalendarData>(`/schedule/calendar?${p.toString()}`),
		enabled: Boolean(siteId),
		placeholderData: keepPreviousData,
	});
}

/** Destino de un movimiento: fecha, ventana HH:MM de Bogotá y cuadrilla. */
export interface MoveTarget {
	date: string;
	start: string;
	end: string;
	crewId: string | null;
}

export const targetOf = (o: CalendarOrder): MoveTarget => ({
	date: o.scheduledDate,
	start: bogotaHhmm(o.windowStart),
	end: bogotaHhmm(o.windowEnd),
	crewId: o.crewId,
});

/**
 * Mueve una orden: la fecha y la ventana con `PATCH` y la cuadrilla con la transición
 * de asignar (nunca un `PATCH status`). Conserva al operario si es de la nueva cuadrilla.
 */
export async function moveOrder(
	order: CalendarOrder,
	target: MoveTarget,
	assignees: Assignees | undefined,
): Promise<boolean> {
	const from = targetOf(order);
	let changed = false;
	const patch: Record<string, string> = {};
	if (target.date !== from.date) patch.scheduledDate = target.date;
	if (target.start !== from.start) patch.windowStart = target.start;
	if (target.end !== from.end) patch.windowEnd = target.end;
	if (Object.keys(patch).length > 0) {
		await api(`/work-orders/${order.id}`, { method: "PATCH", body: patch });
		changed = true;
	}
	if (target.crewId && target.crewId !== from.crewId) {
		const operator = assignees?.operators.find((op) => op.id === order.assigneeId);
		const keep = operator?.crewIds.includes(target.crewId) ? order.assigneeId : null;
		await api(`/work-orders/${order.id}/assign`, {
			method: "POST",
			body: { crewId: target.crewId, assigneeId: keep },
		});
		changed = true;
	}
	if (changed) await queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
	return changed;
}
