/**
 * Estados de la orden de desincrustación (OD), según §3 de la especificación.
 * VENCIDA no es un estado: es una marca derivada (ver `isOverdue`).
 */
export const WORK_ORDER_STATUSES = [
	"scheduled",
	"assigned",
	"in_progress",
	"pending_atp",
	"rework",
	"escalated",
	"pending_biomed",
	"unfit",
	"pending_handover",
	"closed",
	"not_executed",
	"cancelled",
] as const;

export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

/** Etiquetas de interfaz (es-CO) para cada estado. */
export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
	scheduled: "Programada",
	assigned: "Asignada",
	in_progress: "En ejecución",
	pending_atp: "Pendiente de luminometría",
	rework: "Reproceso",
	escalated: "Escalada",
	pending_biomed: "Pendiente de verificación biomédica",
	unfit: "No apto",
	pending_handover: "Pendiente de entrega",
	closed: "Cerrada",
	not_executed: "No ejecutada",
	cancelled: "Cancelada",
};

/** Estados finales: la OD ya no admite transiciones. */
export const TERMINAL_STATUSES: ReadonlySet<WorkOrderStatus> = new Set(["closed", "cancelled"]);
