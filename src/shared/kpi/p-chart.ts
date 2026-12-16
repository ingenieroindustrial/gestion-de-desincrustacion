/**
 * Gráfico de control p (proporciones) para conformidad ATP al primer intento (§4.7).
 * Límites de 3 sigmas con n variable por subgrupo: p̄ ± 3·√(p̄(1−p̄)/nᵢ), acotados a [0, 1].
 */
export interface PChartSubgroup {
	/** Identificador del periodo (p. ej. semana ISO "2026-W48"). */
	label: string;
	/** OD conformes al primer intento. */
	conforming: number;
	/** OD con luminometría en el periodo. */
	total: number;
}

export interface PChartPoint {
	label: string;
	p: number | null;
	n: number;
	ucl: number | null;
	lcl: number | null;
	/** Punto fuera de los límites de control (causa especial). */
	outOfControl: boolean;
}

export interface PChartResult {
	centerLine: number | null;
	points: PChartPoint[];
}

export function pChart(subgroups: ReadonlyArray<PChartSubgroup>, sigmas = 3): PChartResult {
	for (const g of subgroups) {
		if (g.total < 0 || g.conforming < 0 || g.conforming > g.total) {
			throw new RangeError(
				`Subgrupo inválido "${g.label}": conformes debe estar entre 0 y el total.`,
			);
		}
	}
	const totalN = subgroups.reduce((a, g) => a + g.total, 0);
	const totalC = subgroups.reduce((a, g) => a + g.conforming, 0);
	const pBar = totalN === 0 ? null : totalC / totalN;

	const points = subgroups.map<PChartPoint>((g) => {
		if (g.total === 0 || pBar === null) {
			return { label: g.label, p: null, n: g.total, ucl: null, lcl: null, outOfControl: false };
		}
		const p = g.conforming / g.total;
		const sigma = Math.sqrt((pBar * (1 - pBar)) / g.total);
		const ucl = Math.min(1, pBar + sigmas * sigma);
		const lcl = Math.max(0, pBar - sigmas * sigma);
		return { label: g.label, p, n: g.total, ucl, lcl, outOfControl: p > ucl || p < lcl };
	});

	return { centerLine: pBar, points };
}
