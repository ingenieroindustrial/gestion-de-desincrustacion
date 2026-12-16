import { describe, expect, it } from "vite-plus/test";
import {
	BAND_LABELS,
	InvalidReadingError,
	InvalidThresholdError,
	type ThresholdSet,
	evaluateAttempt,
	evaluateReading,
	findThresholdSet,
	markerPosition,
} from "../../../src/shared/bands/evaluate.ts";

// Valores de EJEMPLO de §4.4 (no son reglas clínicas: solo datos de prueba).
const twoBands = { passMax: 250, cautionMax: null };
const threeBands = { passMax: 50, cautionMax: 100 };

describe("evaluación de lecturas ATP", () => {
	it("clasifica con dos bandas (sin precaución)", () => {
		expect(evaluateReading(0, twoBands)).toBe("pass");
		expect(evaluateReading(250, twoBands)).toBe("pass");
		expect(evaluateReading(251, twoBands)).toBe("fail");
	});
	it("clasifica con tres bandas, límites inclusivos", () => {
		expect(evaluateReading(50, threeBands)).toBe("pass");
		expect(evaluateReading(51, threeBands)).toBe("caution");
		expect(evaluateReading(100, threeBands)).toBe("caution");
		expect(evaluateReading(101, threeBands)).toBe("fail");
		expect(evaluateReading(48_000, threeBands)).toBe("fail");
	});
	it("rechaza lecturas no enteras o negativas", () => {
		expect(() => evaluateReading(-1, threeBands)).toThrow(InvalidReadingError);
		expect(() => evaluateReading(12.5, threeBands)).toThrow(InvalidReadingError);
		expect(() => evaluateReading(Number.NaN, threeBands)).toThrow(InvalidReadingError);
	});
	it("rechaza bandas mal configuradas", () => {
		expect(() => evaluateReading(10, { passMax: -1, cautionMax: null })).toThrow(
			InvalidThresholdError,
		);
		expect(() => evaluateReading(10, { passMax: 1.5, cautionMax: null })).toThrow(
			InvalidThresholdError,
		);
		expect(() => evaluateReading(10, { passMax: 100, cautionMax: 100 })).toThrow(
			InvalidThresholdError,
		);
		expect(() => evaluateReading(10, { passMax: 100, cautionMax: 150.5 })).toThrow(
			InvalidThresholdError,
		);
	});
	it("tiene etiquetas en español", () => {
		expect(BAND_LABELS).toEqual({ pass: "Conforme", caution: "Precaución", fail: "No conforme" });
	});
});

describe("búsqueda de bandas vigentes", () => {
	const base = { passMax: 50, cautionMax: 100, isExample: true } as const;
	const sets: ThresholdSet[] = [
		{ ...base, id: "a", luminometerModel: "Hygiena", surfaceCategory: "near_patient", version: 1 },
		{ ...base, id: "b", luminometerModel: "Hygiena", surfaceCategory: "near_patient", version: 2 },
		{ ...base, id: "c", luminometerModel: "Neogen", surfaceCategory: "near_patient", version: 5 },
	];
	it("elige la versión más reciente del mismo modelo y categoría", () => {
		expect(findThresholdSet(sets, "Hygiena", "near_patient")?.id).toBe("b");
	});
	it("nunca mezcla marcas ni categorías", () => {
		expect(findThresholdSet(sets, "Hygiena", "environmental")).toBeUndefined();
		expect(findThresholdSet(sets, "Kikkoman", "near_patient")).toBeUndefined();
	});
});

describe("resultado de un intento", () => {
	const readings = [
		{ checkpointId: "baranda", band: "pass" as const },
		{ checkpointId: "mesa", band: "caution" as const },
		{ checkpointId: "manija", band: "fail" as const },
	];
	it("reprocesa solo los puntos no conformes", () => {
		const r = evaluateAttempt(readings, { cautionCountsAsPass: true });
		expect(r).toEqual({
			allConforming: false,
			failingCheckpointIds: ["manija"],
			cautionCheckpointIds: ["mesa"],
		});
	});
	it("puede tratar precaución como no conforme si así se configura", () => {
		expect(evaluateAttempt(readings, { cautionCountsAsPass: false }).failingCheckpointIds).toEqual([
			"mesa",
			"manija",
		]);
	});
	it("es conforme solo si todos los puntos lo son", () => {
		expect(
			evaluateAttempt(
				[
					{ checkpointId: "a", band: "pass" },
					{ checkpointId: "b", band: "caution" },
				],
				{ cautionCountsAsPass: true },
			).allConforming,
		).toBe(true);
	});
	it("sin lecturas no hay conformidad", () => {
		expect(evaluateAttempt([], { cautionCountsAsPass: true }).allConforming).toBe(false);
	});
});

describe("posición del marcador en la escala logarítmica", () => {
	it("está entre 0 y 1 y crece con el RLU", () => {
		expect(markerPosition(0, threeBands)).toBe(0);
		const a = markerPosition(50, threeBands);
		const b = markerPosition(100, threeBands);
		expect(a).toBeGreaterThan(0);
		expect(b).toBeGreaterThan(a);
		expect(markerPosition(1_000_000, threeBands)).toBe(1);
	});
	it("usa el límite conforme cuando no hay banda de precaución", () => {
		expect(markerPosition(1000, twoBands)).toBeCloseTo(1, 1);
	});
});
