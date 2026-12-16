/** Estadística descriptiva para indicadores (§4.7): mediana y P90, no solo promedio. */

function sorted(values: ReadonlyArray<number>): number[] {
	return values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
}

/**
 * Percentil con interpolación lineal (método 7 de Hyndman y Fan, el de Excel
 * PERCENTILE.INC). `p` entre 0 y 1. Devuelve `null` si no hay datos.
 */
export function percentile(values: ReadonlyArray<number>, p: number): number | null {
	if (p < 0 || p > 1) throw new RangeError("El percentil debe estar entre 0 y 1.");
	const s = sorted(values);
	if (s.length === 0) return null;
	const rank = (s.length - 1) * p;
	const lo = Math.floor(rank);
	const hi = Math.ceil(rank);
	const loV = s[lo] as number;
	const hiV = s[hi] as number;
	return loV + (hiV - loV) * (rank - lo);
}

export const median = (values: ReadonlyArray<number>) => percentile(values, 0.5);
export const p90 = (values: ReadonlyArray<number>) => percentile(values, 0.9);

export function mean(values: ReadonlyArray<number>): number | null {
	const s = sorted(values);
	if (s.length === 0) return null;
	return s.reduce((acc, v) => acc + v, 0) / s.length;
}

/** Razón segura: `null` si el denominador es 0. */
export function ratio(numerator: number, denominator: number): number | null {
	return denominator === 0 ? null : numerator / denominator;
}

/** Variación frente al periodo anterior, en puntos (para tasas) o relativa. */
export function delta(current: number | null, previous: number | null): number | null {
	if (current === null || previous === null) return null;
	return current - previous;
}
