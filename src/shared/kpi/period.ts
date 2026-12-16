/**
 * Periodos del tablero (§4.7): semanas de lunes a domingo, fechas locales de
 * Bogotá en formato YYYY-MM-DD. El periodo anterior tiene la misma longitud.
 */
export const PERIOD_WEEKS = [4, 8, 13, 26] as const;
export type PeriodWeeks = (typeof PERIOD_WEEKS)[number];

const DAY_MS = 86_400_000;

function toUtc(date: string): number {
	return Date.parse(`${date}T00:00:00Z`);
}

export function addDays(date: string, days: number): string {
	return new Date(toUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Lunes de la semana que contiene `date`. */
export function mondayOf(date: string): string {
	const weekday = new Date(toUtc(date)).getUTCDay(); // 0 = domingo
	return addDays(date, -((weekday + 6) % 7));
}

export interface DashboardPeriod {
	from: string;
	to: string;
	previousFrom: string;
	previousTo: string;
	/** Lunes de cada semana del periodo actual, en orden. */
	weeks: string[];
}

/** Las `weeks` semanas que terminan en la semana en curso, y el periodo anterior equivalente. */
export function dashboardPeriod(today: string, weeks: number): DashboardPeriod {
	if (!Number.isInteger(weeks) || weeks < 1)
		throw new RangeError("El periodo debe tener al menos una semana.");
	const current = mondayOf(today);
	const from = addDays(current, -(weeks - 1) * 7);
	return {
		from,
		to: today,
		previousFrom: addDays(from, -weeks * 7),
		previousTo: addDays(from, -1),
		weeks: Array.from({ length: weeks }, (_, i) => addDays(from, i * 7)),
	};
}

export interface WeeklyCount {
	week: string;
	numerator: number;
	denominator: number;
}

export interface IndicatorSeries {
	value: number | null;
	previous: number | null;
	numerator: number;
	denominator: number;
	/** Proporción semanal del periodo actual; `null` en semanas sin datos. */
	trend: Array<number | null>;
}

/** Suma conteos semanales en el valor actual, el anterior y la tendencia. */
export function indicatorSeries(
	rows: ReadonlyArray<WeeklyCount>,
	period: DashboardPeriod,
): IndicatorSeries {
	let numerator = 0;
	let denominator = 0;
	let prevNum = 0;
	let prevDen = 0;
	const byWeek = new Map<string, WeeklyCount>();
	for (const row of rows) {
		if (row.week >= period.from) {
			numerator += row.numerator;
			denominator += row.denominator;
			byWeek.set(row.week, row);
		} else if (row.week >= period.previousFrom) {
			prevNum += row.numerator;
			prevDen += row.denominator;
		}
	}
	return {
		value: denominator === 0 ? null : numerator / denominator,
		previous: prevDen === 0 ? null : prevNum / prevDen,
		numerator,
		denominator,
		trend: period.weeks.map((week) => {
			const row = byWeek.get(week);
			return row && row.denominator > 0 ? row.numerator / row.denominator : null;
		}),
	};
}
