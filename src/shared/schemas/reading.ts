import { z } from "zod";

/** Entrada de una lectura ATP desde el cliente (§4.4). Compartido con el servidor. */
export const atpReadingInputSchema = z.object({
	checkpointId: z.string().min(1, "Falta el punto de control."),
	rlu: z
		.number({ error: "Escriba el valor RLU como número." })
		.int("El valor RLU debe ser un número entero.")
		.min(0, "El valor RLU no puede ser negativo.")
		.max(9_999_999, "El valor RLU es demasiado alto. Revise la lectura."),
	luminometerId: z.string().min(1, "Seleccione el luminómetro."),
	swabLotId: z.string().min(1, "Seleccione el lote de hisopos."),
	capturedAt: z.iso.datetime({ offset: true, error: "La hora de captura no es válida." }),
});

export type AtpReadingInput = z.infer<typeof atpReadingInputSchema>;
