/** Tipos de OD (§4.2) con su texto de interfaz. */
export const WORK_ORDER_KINDS = [
	"scheduled",
	"terminal",
	"isolation",
	"outbreak",
	"request",
] as const;
export type WorkOrderKind = (typeof WORK_ORDER_KINDS)[number];

export const WORK_ORDER_KIND_LABELS: Record<WorkOrderKind, string> = {
	scheduled: "Programada",
	terminal: "Terminal por alta",
	isolation: "Aislamiento",
	outbreak: "Brote",
	request: "Solicitud",
};

/** Órdenes puntuales, fuera del ciclo: las que se crean a mano (ADR 0046). */
export const URGENT_KINDS = ["terminal", "isolation", "outbreak", "request"] as const;

/** Origen de un lote de programación (ADR 0019 y 0020) con su texto de interfaz. */
export const BATCH_SOURCE_LABELS = {
	plan: "Plan masivo",
	monthly: "Programación mensual",
	import: "Importación",
	bulk_edit: "Acción masiva",
	cycle: "Ciclo",
} as const;
