import type { WorkOrderStatus } from "./states.ts";

/** Fecha de hoy (AAAA-MM-DD) en Bogotá: UTC−5 todo el año. */
export function todayInBogota(now: Date = new Date()): string {
	return new Date(now.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);
}

/** Días de calendario entre dos fechas AAAA-MM-DD (positivo si `b` es posterior). */
const days = (a: string, b: string) =>
	Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/**
 * VENCIDA es una marca derivada: pasó la fecha programada y la OD sigue pendiente (ADR 0028).
 */
export function isOverdue(status: WorkOrderStatus, scheduledDate: string, today: string): boolean {
	return status === "scheduled" && scheduledDate < today;
}

/** «Vencida hace 3 días», «Hoy», «Mañana», «En 5 días». */
export function dueLabel(scheduledDate: string, today: string): string {
	const d = days(today, scheduledDate);
	if (d === 0) return "Hoy";
	if (d === 1) return "Mañana";
	if (d > 1) return `En ${d} días`;
	return d === -1 ? "Vencida hace 1 día" : `Vencida hace ${-d} días`;
}
