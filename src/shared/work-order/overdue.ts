import type { WorkOrderStatus } from "./states.ts";
import { TERMINAL_STATUSES } from "./states.ts";

/**
 * VENCIDA es una marca derivada: la ventana terminó y la OD no está cerrada ni cancelada.
 * `windowEnd` y `now` en UTC (ISO 8601 o Date).
 */
export function isOverdue(
	status: WorkOrderStatus,
	windowEnd: string | Date,
	now: string | Date,
): boolean {
	if (TERMINAL_STATUSES.has(status)) return false;
	return new Date(now).getTime() > new Date(windowEnd).getTime();
}

export type OverdueAgeBucket = "0-24h" | "1-3d" | ">3d";

/** Antigüedad de una OD vencida en los tramos del tablero (§4.7). */
export function overdueAgeBucket(windowEnd: string | Date, now: string | Date): OverdueAgeBucket {
	const hours = (new Date(now).getTime() - new Date(windowEnd).getTime()) / 3_600_000;
	if (hours <= 24) return "0-24h";
	if (hours <= 72) return "1-3d";
	return ">3d";
}
