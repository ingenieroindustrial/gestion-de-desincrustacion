import { z } from "zod";

/**
 * Paso de un protocolo (§4.1). `check` se marca como hecho; `yes_no` es una pregunta
 * que, si se responde «no», puede exigir el motivo (formato de ronda, ADR 0018).
 */
export const protocolStepSchema = z
	.object({
		id: z.string().min(1),
		text: z.string().trim().min(3, "Escriba el paso.").max(200, "El paso es demasiado largo."),
		kind: z.enum(["check", "yes_no"]),
		required: z.boolean(),
		reasonWhenNo: z.boolean().default(false),
	})
	.refine((s) => s.kind === "yes_no" || !s.reasonWhenNo, {
		message: "Solo una pregunta de sí o no puede pedir motivo.",
		path: ["reasonWhenNo"],
	});

export const protocolStepsSchema = z
	.array(protocolStepSchema)
	.min(1, "El protocolo necesita al menos un paso.")
	.refine((steps) => new Set(steps.map((s) => s.id)).size === steps.length, "Hay pasos repetidos.");

export type ProtocolStep = z.infer<typeof protocolStepSchema>;

/** Opciones configurables de estado de un equipo dentro de la OD de la habitación (ADR 0018). */
export const equipmentStateOptionsSchema = z
	.array(z.string().trim().min(1).max(40))
	.min(2, "Configure al menos dos opciones.")
	.refine(
		(xs) => new Set(xs.map((x) => x.toLowerCase())).size === xs.length,
		"Hay opciones repetidas.",
	);

/** Claves de configuración que usa la Fase 1 (§4.11). */
export const SCHEDULING_SETTING_KEYS = {
	physicalStates: "equipment.physical_states",
	functionalStates: "equipment.functional_states",
	maxBatchWriteShare: "scheduling.max_batch_write_share",
} as const;
