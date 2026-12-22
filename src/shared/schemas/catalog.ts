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

/** Clave de configuración del tope de escrituras por lote (§4.11, ADR 0019). */
export const MAX_BATCH_WRITE_SHARE_KEY = "scheduling.max_batch_write_share";
