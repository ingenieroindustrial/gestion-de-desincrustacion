import { describe, expect, it } from "vite-plus/test";
import { atpReadingInputSchema } from "../../../src/shared/schemas/reading.ts";

const valid = {
	checkpointId: "cp-1",
	rlu: 120,
	luminometerId: "lum-1",
	swabLotId: "lot-1",
	capturedAt: "2026-12-16T10:30:00-05:00",
};

describe("esquema de lectura ATP", () => {
	it("acepta una lectura válida", () => {
		expect(atpReadingInputSchema.parse(valid)).toEqual(valid);
	});
	it("explica en español por qué rechaza un RLU", () => {
		const r = atpReadingInputSchema.safeParse({ ...valid, rlu: 12.5 });
		expect(r.success).toBe(false);
		expect(r.error?.issues[0]?.message).toBe("El valor RLU debe ser un número entero.");
		expect(atpReadingInputSchema.safeParse({ ...valid, rlu: -3 }).error?.issues[0]?.message).toBe(
			"El valor RLU no puede ser negativo.",
		);
	});
	it("exige luminómetro, lote y hora válidos", () => {
		expect(atpReadingInputSchema.safeParse({ ...valid, luminometerId: "" }).success).toBe(false);
		expect(atpReadingInputSchema.safeParse({ ...valid, capturedAt: "ayer" }).success).toBe(false);
	});
});
