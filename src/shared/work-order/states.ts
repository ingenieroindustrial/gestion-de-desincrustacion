/**
 * Estados de la orden de desincrustación (OD), simplificados en el ADR 0028:
 * pendiente → realizada → cerrada (ronda firmada). VENCIDA no es un estado:
 * es una marca derivada (ver `isOverdue`).
 */
export const WORK_ORDER_STATUSES = ["scheduled", "done", "closed", "cancelled"] as const;

export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

/** Etiquetas de interfaz (es-CO) para cada estado. */
export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
	scheduled: "Pendiente",
	done: "Realizada",
	closed: "Cerrada",
	cancelled: "Cancelada",
};

/** Estados finales: la OD ya no admite transiciones. */
export const TERMINAL_STATUSES: ReadonlySet<WorkOrderStatus> = new Set(["closed", "cancelled"]);

/** La OD se puede mover, editar o cancelar: todavía no se ha realizado. */
export const isPending = (status: WorkOrderStatus) => status === "scheduled";

/** Motivo de cancelación de una vencida que pasó a la programación del mes siguiente (ADR 0027). */
export const CARRIED_OVER = "carried_over";
/** Motivo de cancelación de las OD de un lote deshecho (ADR 0020). */
export const BATCH_UNDONE = "batch_undone";

/** Texto de un motivo de cancelación; los automáticos llevan un texto propio. */
export function cancelReasonLabel(reason: string | null): string {
	if (reason === CARRIED_OVER) return "No se realizó y pasó a la programación del mes siguiente";
	if (reason === BATCH_UNDONE) return "Se deshizo la programación";
	return reason ?? "";
}
