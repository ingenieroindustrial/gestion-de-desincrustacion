/**
 * Evaluación de lecturas ATP contra bandas configurables (§4.4).
 * No hay umbrales fijos en el código: siempre llegan desde un `ThresholdSet`
 * versionado, definido por Calidad / Comité de Infecciones.
 */
export const SURFACE_CATEGORIES = ["near_patient", "high_touch", "environmental"] as const;
export type SurfaceCategory = (typeof SURFACE_CATEGORIES)[number];

export type Band = "pass" | "caution" | "fail";

export const BAND_LABELS: Record<Band, string> = {
	pass: "Conforme",
	caution: "Precaución",
	fail: "No conforme",
};

export interface ThresholdSet {
	id: string;
	luminometerModel: string;
	surfaceCategory: SurfaceCategory;
	/** RLU máximo conforme (inclusive). */
	passMax: number;
	/** RLU máximo en precaución (inclusive). `null` si el modelo no usa banda de precaución. */
	cautionMax: number | null;
	version: number;
	/** true si son valores de ejemplo pendientes de validación por el Comité. */
	isExample: boolean;
}

export class InvalidThresholdError extends Error {}
export class InvalidReadingError extends Error {}

export function assertValidThresholds(t: Pick<ThresholdSet, "passMax" | "cautionMax">): void {
	if (!Number.isInteger(t.passMax) || t.passMax < 0) {
		throw new InvalidThresholdError("El límite conforme debe ser un entero mayor o igual a 0.");
	}
	if (t.cautionMax !== null && (!Number.isInteger(t.cautionMax) || t.cautionMax <= t.passMax)) {
		throw new InvalidThresholdError(
			"El límite de precaución debe ser un entero mayor que el límite conforme.",
		);
	}
}

/** Clasifica un valor RLU (entero ≥ 0) en su banda. */
export function evaluateReading(
	rlu: number,
	thresholds: Pick<ThresholdSet, "passMax" | "cautionMax">,
): Band {
	if (!Number.isInteger(rlu) || rlu < 0) {
		throw new InvalidReadingError("La lectura RLU debe ser un número entero mayor o igual a 0.");
	}
	assertValidThresholds(thresholds);
	if (rlu <= thresholds.passMax) return "pass";
	if (thresholds.cautionMax !== null && rlu <= thresholds.cautionMax) return "caution";
	return "fail";
}

/** Busca la banda vigente para un modelo y categoría (nunca mezcla marcas). */
export function findThresholdSet(
	sets: ReadonlyArray<ThresholdSet>,
	luminometerModel: string,
	surfaceCategory: SurfaceCategory,
): ThresholdSet | undefined {
	return sets
		.filter((s) => s.luminometerModel === luminometerModel && s.surfaceCategory === surfaceCategory)
		.sort((a, b) => b.version - a.version)[0];
}

export interface AttemptReading {
	checkpointId: string;
	band: Band;
}

export interface AttemptPolicy {
	/** "Precaución" cuenta como conforme (configurable; por defecto sí, §4.4). */
	cautionCountsAsPass: boolean;
}

export interface AttemptResult {
	allConforming: boolean;
	/** Puntos que deben reprocesarse (solo esos, §4.4). */
	failingCheckpointIds: string[];
	cautionCheckpointIds: string[];
}

/** Resultado de un intento: conforme solo si todos los puntos lo son. */
export function evaluateAttempt(
	readings: ReadonlyArray<AttemptReading>,
	policy: AttemptPolicy,
): AttemptResult {
	const failing = readings.filter(
		(r) => r.band === "fail" || (r.band === "caution" && !policy.cautionCountsAsPass),
	);
	return {
		allConforming: readings.length > 0 && failing.length === 0,
		failingCheckpointIds: failing.map((r) => r.checkpointId),
		cautionCheckpointIds: readings.filter((r) => r.band === "caution").map((r) => r.checkpointId),
	};
}

/**
 * Posición del marcador sobre la escala de bandas (0 a 1), en escala logarítmica
 * porque la distribución de RLU es muy sesgada (§1.2). El tope visual es
 * `scaleMaxFactor` veces el límite superior de la última banda con límite.
 */
export function markerPosition(
	rlu: number,
	thresholds: Pick<ThresholdSet, "passMax" | "cautionMax">,
	scaleMaxFactor = 4,
): number {
	const top = (thresholds.cautionMax ?? thresholds.passMax) * scaleMaxFactor;
	if (rlu <= 0) return 0;
	const pos = Math.log10(rlu + 1) / Math.log10(top + 1);
	return Math.min(1, Math.max(0, pos));
}
