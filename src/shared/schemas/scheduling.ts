import { z } from "zod";

/** Activos que abarca un plan masivo (§4.2, paso 1). Al menos un criterio es obligatorio. */
export const planSelectionSchema = z
	.object({
		classes: z.array(z.enum(["room", "equipment"])).default([]),
		unitIds: z.array(z.string().min(1)).default([]),
		assetTypeIds: z.array(z.string().min(1)).default([]),
		riskLevels: z.array(z.enum(["critical", "semicritical", "noncritical"])).default([]),
		assetIds: z.array(z.string().min(1)).default([]),
	})
	.refine(
		(s) =>
			s.classes.length +
				s.unitIds.length +
				s.assetTypeIds.length +
				s.riskLevels.length +
				s.assetIds.length >
			0,
		"Elija al menos un criterio para seleccionar los activos.",
	);

export type PlanSelection = z.infer<typeof planSelectionSchema>;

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

/** Origen de un lote de programación (ADR 0019 y 0020) con su texto de interfaz. */
export const BATCH_SOURCE_LABELS = {
	plan: "Plan masivo",
	import: "Importación",
	bulk_edit: "Acción masiva",
} as const;
