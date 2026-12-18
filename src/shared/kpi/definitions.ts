/**
 * Indicadores del tablero (§4.7, ADR 0024). Los de origen `daily` salen de `kpi_daily`
 * (numerador y denominador por día de programación, servicio, tipo de activo y cuadrilla);
 * los `live` se consultan al momento porque dependen de la hora actual.
 */
export type KpiUnit = "ratio" | "average" | "count" | "hours";

export interface KpiDefinition {
	key: string;
	label: string;
	unit: KpiUnit;
	higherIsBetter: boolean;
	source: "daily" | "live";
	/** Cómo se calcula, en palabras, para el tablero y el informe. */
	formula: string;
	/** Qué OD lista la profundización. */
	drill?: string;
}

export const KPI_DEFINITIONS: ReadonlyArray<KpiDefinition> = [
	{
		key: "program_compliance",
		label: "Cumplimiento del programa",
		unit: "ratio",
		higherIsBetter: true,
		source: "daily",
		formula: "OD cerradas ÷ OD programadas, sin las canceladas con causa justificada.",
		drill: "OD programadas del periodo",
	},
	{
		key: "program_compliance_gross",
		label: "Cumplimiento con canceladas",
		unit: "ratio",
		higherIsBetter: true,
		source: "daily",
		formula: "OD cerradas ÷ todas las OD programadas, incluidas las canceladas.",
		drill: "OD programadas del periodo, con canceladas",
	},
	{
		key: "timeliness",
		label: "Oportunidad",
		unit: "ratio",
		higherIsBetter: true,
		source: "daily",
		formula: "OD cerradas dentro de su ventana ÷ OD cerradas.",
		drill: "OD cerradas",
	},
	{
		key: "atp_first_pass",
		label: "Conformidad ATP al primer intento",
		unit: "ratio",
		higherIsBetter: true,
		source: "daily",
		formula: "OD con todos los puntos conformes en el intento 1 ÷ OD con luminometría.",
		drill: "OD con luminometría",
	},
	{
		key: "checkpoint_pass",
		label: "Conformidad por punto",
		unit: "ratio",
		higherIsBetter: true,
		source: "daily",
		formula: "Lecturas conformes ÷ lecturas tomadas, en todos los intentos.",
		drill: "OD con luminometría",
	},
	{
		key: "rework_rate",
		label: "Tasa de reproceso",
		unit: "ratio",
		higherIsBetter: false,
		source: "daily",
		formula: "OD con más de un intento de luminometría ÷ OD con luminometría.",
		drill: "OD con luminometría",
	},
	{
		key: "attempts_to_pass",
		label: "Intentos hasta conformidad",
		unit: "average",
		higherIsBetter: false,
		source: "daily",
		formula: "Promedio de intentos de luminometría de las OD que quedaron conformes.",
		drill: "OD conformes",
	},
	{
		key: "unfit_rate",
		label: "Equipos no aptos",
		unit: "ratio",
		higherIsBetter: false,
		source: "daily",
		formula: "OD con algún equipo no apto ÷ OD con equipos revisados.",
		drill: "OD con equipos revisados",
	},
	{
		key: "accepted_nc_rate",
		label: "No conformidades aceptadas",
		unit: "ratio",
		higherIsBetter: false,
		source: "daily",
		formula: "OD entregadas con no conformidad aceptada por Coordinación ÷ OD con luminometría.",
		drill: "OD con luminometría",
	},
	{
		key: "cycle_hours",
		label: "Tiempo de ciclo",
		unit: "hours",
		higherIsBetter: false,
		source: "live",
		formula: "Mediana de horas entre el registro de la ejecución y el cierre con firma.",
	},
	{
		key: "coverage",
		label: "Cobertura",
		unit: "ratio",
		higherIsBetter: true,
		source: "live",
		formula: "Activos con desincrustación vigente según su frecuencia ÷ activos que la requieren.",
	},
];

export const DAILY_KPIS = KPI_DEFINITIONS.filter((d) => d.source === "daily");
export const KPI_BY_KEY: ReadonlyMap<string, KpiDefinition> = new Map(
	KPI_DEFINITIONS.map((d) => [d.key, d]),
);

/** Valor de un indicador diario a partir de sus sumas. */
export function kpiValue(unit: KpiUnit, numerator: number, denominator: number): number | null {
	if (denominator === 0) return null;
	return numerator / denominator;
}

/** ¿Cumple la meta? `null` si falta el valor o la meta. */
export function meetsTarget(
	value: number | null,
	target: number | null,
	higherIsBetter: boolean,
): boolean | null {
	if (value === null || target === null) return null;
	return higherIsBetter ? value >= target : value <= target;
}

/** Tramos de antigüedad de las vencidas abiertas (§4.7). */
export const OVERDUE_BUCKETS = [
	{ key: "lt24h", label: "0–24 h", maxHours: 24 },
	{ key: "d1to3", label: "1–3 días", maxHours: 72 },
	{ key: "gt3d", label: "Más de 3 días", maxHours: Number.POSITIVE_INFINITY },
] as const;

export function overdueBucket(hours: number): (typeof OVERDUE_BUCKETS)[number]["key"] {
	for (const b of OVERDUE_BUCKETS) if (hours < b.maxHours) return b.key;
	return "gt3d";
}

/** Pareto: ordena de mayor a menor y agrega el porcentaje acumulado. */
export function pareto<T extends { count: number }>(
	rows: ReadonlyArray<T>,
): Array<T & { share: number; cumulative: number }> {
	const total = rows.reduce((a, r) => a + r.count, 0);
	let running = 0;
	return [...rows]
		.sort((a, b) => b.count - a.count)
		.map((r) => {
			running += r.count;
			return {
				...r,
				share: total === 0 ? 0 : r.count / total,
				cumulative: total === 0 ? 0 : running / total,
			};
		});
}
