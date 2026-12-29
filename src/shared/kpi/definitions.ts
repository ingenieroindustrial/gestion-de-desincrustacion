/**
 * Indicadores del tablero (§4.7, ADR 0024). Los de origen `daily` salen de `kpi_daily`
 * (numerador y denominador por día, servicio y tipo de área);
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
		formula:
			"Órdenes realizadas ÷ realizadas más las que no se hicieron antes del cierre del ciclo. Mientras el ciclo está abierto, lo pendiente no cuenta; las canceladas con motivo tampoco.",
		drill: "Órdenes realizadas y no realizadas del periodo",
	},
	{
		key: "timeliness",
		label: "Realizadas a tiempo",
		unit: "ratio",
		higherIsBetter: true,
		source: "daily",
		formula:
			"Órdenes realizadas antes del cierre de su ciclo, o de su fecha si es puntual ÷ órdenes realizadas.",
		drill: "Órdenes realizadas",
	},
	{
		key: "atp_first_pass",
		label: "Luminometría conforme a la primera",
		unit: "ratio",
		higherIsBetter: true,
		source: "daily",
		formula: "Rondas con todas las superficies conformes en la primera medición ÷ rondas medidas.",
		drill: "Órdenes con luminometría",
	},
	{
		key: "checkpoint_pass",
		label: "Superficies conformes",
		unit: "ratio",
		higherIsBetter: true,
		source: "daily",
		formula:
			"Superficies que cumplen, contando la segunda y la tercera medición si las hubo ÷ superficies medidas.",
		drill: "Órdenes con luminometría",
	},
	{
		key: "signed_rounds",
		label: "Rondas firmadas",
		unit: "ratio",
		higherIsBetter: true,
		source: "daily",
		formula: "Órdenes con la ronda firmada por quien entrega y quien recibe ÷ órdenes realizadas.",
		drill: "Órdenes realizadas",
	},
	{
		key: "coverage",
		label: "Cobertura del ciclo",
		unit: "ratio",
		higherIsBetter: true,
		source: "live",
		formula: "Áreas con una visita desde que empezó el ciclo ÷ áreas que entran al ciclo.",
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

/** Tramos de antigüedad de las órdenes vencidas (§4.7), en días de calendario. */
export const OVERDUE_BUCKETS = [
	{ key: "d1to3", label: "1 a 3 días", maxDays: 3 },
	{ key: "d4to7", label: "4 a 7 días", maxDays: 7 },
	{ key: "gt7d", label: "Más de 7 días", maxDays: Number.POSITIVE_INFINITY },
] as const;

export function overdueBucket(days: number): (typeof OVERDUE_BUCKETS)[number]["key"] {
	for (const b of OVERDUE_BUCKETS) if (days <= b.maxDays) return b.key;
	return "gt7d";
}
