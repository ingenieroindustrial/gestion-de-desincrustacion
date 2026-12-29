/**
 * SQL de los agregados diarios (§4.7, ADR 0024). Se ejecuta dentro de D1, así que el
 * Worker no gasta CPU en el cálculo. La misma consulta reconstruye todo (semilla y
 * migración) o solo un día y servicio marcados en `kpi_dirty`.
 *
 * Cada OD cuenta en el servicio de su área y en el día en que se realizó; la que no se hizo,
 * en su fecha límite, que en un ciclo es el día de cierre (ADR 0046).
 * Las OD de un lote deshecho no cuentan en ningún indicador (ADR 0020).
 */

/** Día en que cuenta una OD `w`. Los triggers de `kpi_dirty` usan la misma expresión. */
export const EFFECTIVE_DATE_SQL = "COALESCE(date(w.done_at, '-5 hours'), w.scheduled_date)";

/** Lo mismo como condición por rango, para que D1 use los índices de `scheduled_date` y `done_at`. */
export const effectiveBetweenSql = (from: string, to: string) =>
	`((w.done_at IS NULL AND w.scheduled_date BETWEEN ${from} AND ${to})
	OR (w.done_at >= ${from} || 'T05:00:00.000Z' AND w.done_at < date(${to}, '+1 day') || 'T05:00:00.000Z'))`;

export type AggregateScope = "all" | "claimed";

/**
 * Filtros de la profundización (`range`): `?1` y `?2` fechas, `?3` sedes permitidas (JSON o NULL),
 * `?4` sede, `?5` servicio y `?6` tipo de activo. NULL = sin filtro.
 */
export const RANGE_FILTER_SQL = `FROM work_orders w JOIN assets a ON a.id = w.asset_id
	JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
	WHERE ${effectiveBetweenSql("?1", "?2")}
	AND (?3 IS NULL OR f.site_id IN (SELECT value FROM json_each(?3)))
	AND (?4 IS NULL OR f.site_id = ?4) AND (?5 IS NULL OR a.unit_id = ?5)
	AND (?6 IS NULL OR a.asset_type_id = ?6) AND`;

/** Columnas por OD que usan los indicadores. Con `claimed`, `?1` es el lote tomado de `kpi_dirty`. */
export function orderFactsSql(filter: AggregateScope | "range"): string {
	const from =
		filter === "range"
			? RANGE_FILTER_SQL
			: filter === "claimed"
				? `FROM kpi_dirty k JOIN work_orders w ON ${effectiveBetweenSql("k.date", "k.date")}
	JOIN assets a ON a.id = w.asset_id AND a.unit_id = k.unit_id
	WHERE k.claim = ?1 AND`
				: "FROM work_orders w JOIN assets a ON a.id = w.asset_id\n\tWHERE";
	return `od AS MATERIALIZED (
	SELECT w.id, ${EFFECTIVE_DATE_SQL} AS d, a.unit_id AS u, a.asset_type_id AS t, w.status,
		CASE WHEN w.status IN ('done', 'closed') THEN 1 ELSE 0 END AS done,
		CASE WHEN w.status = 'closed' THEN 1 ELSE 0 END AS closed,
		CASE WHEN w.status = 'cancelled' AND COALESCE(w.cancel_reason, '') <> 'carried_over' THEN 1 ELSE 0 END AS justified_cancel,
		CASE WHEN w.status IN ('done', 'closed') AND date(w.done_at, '-5 hours') <= w.scheduled_date THEN 1 ELSE 0 END AS on_time,
		(SELECT COUNT(*) FROM rounds o JOIN round_readings r ON r.round_id = o.id WHERE o.work_order_id = w.id) AS readings,
		(SELECT COUNT(*) FROM rounds o JOIN round_readings r ON r.round_id = o.id WHERE o.work_order_id = w.id
			AND (r.meets = 1 OR r.retest_meets = 1 OR r.third_meets = 1)) AS readings_ok,
		(SELECT COUNT(*) FROM rounds o JOIN round_readings r ON r.round_id = o.id WHERE o.work_order_id = w.id
			AND r.meets = 0) AS first_fails
	${from} w.staged = 0 AND COALESCE(w.cancel_reason, '') <> 'batch_undone'
)`;
}

/** Numerador y denominador de cada indicador diario, como expresiones sobre `od`. */
export const DAILY_METRIC_SQL: Record<string, { num: string; den: string }> = {
	program_compliance: { num: "done", den: "CASE WHEN justified_cancel = 1 THEN 0 ELSE 1 END" },
	timeliness: { num: "on_time", den: "done" },
	atp_first_pass: {
		num: "CASE WHEN readings > 0 AND first_fails = 0 THEN 1 ELSE 0 END",
		den: "CASE WHEN readings > 0 THEN 1 ELSE 0 END",
	},
	checkpoint_pass: { num: "readings_ok", den: "readings" },
	signed_rounds: { num: "closed", den: "done" },
};

/**
 * Inserta en `kpi_daily` los agregados de todas las OD o de las marcadas.
 * D1 limita los `UNION ALL`, así que cada OD se cruza con la lista de indicadores
 * (`json_each`) y un `CASE` elige su numerador y denominador.
 */
export function rebuildDailySql(filter: AggregateScope): string {
	const entries = Object.entries(DAILY_METRIC_SQL);
	const pick = (part: "num" | "den") =>
		`CASE m.value ${entries.map(([key, sql]) => `WHEN '${key}' THEN ${sql[part]}`).join(" ")} END`;
	const keys = JSON.stringify(entries.map(([key]) => key));
	return `INSERT INTO kpi_daily (date, unit_id, asset_type_id, crew_id, metric_key, numerator, denominator)
WITH ${orderFactsSql(filter)}
SELECT d, u, t, '', m.value, SUM(${pick("num")}) AS num, SUM(${pick("den")}) AS den
FROM od CROSS JOIN json_each('${keys}') m
GROUP BY d, u, t, m.value HAVING den > 0`;
}

/** Borra lo que se va a recalcular. */
export function clearDailySql(filter: AggregateScope): string {
	return filter === "all"
		? "DELETE FROM kpi_daily"
		: "DELETE FROM kpi_daily WHERE EXISTS (SELECT 1 FROM kpi_dirty k WHERE k.claim = ?1 AND k.date = kpi_daily.date AND k.unit_id = kpi_daily.unit_id)";
}

/**
 * Recálculo incremental (ADR 0024), en una sola transacción de D1:
 * toma hasta `?2` días y servicios marcados, borra y recalcula sus agregados y
 * quita las marcas tomadas. Si un trigger vuelve a marcar uno durante el recálculo,
 * su `claim` queda en NULL y el siguiente ciclo lo recalcula.
 */
export const CLAIM_DIRTY_SQL = `UPDATE kpi_dirty SET claim = ?1 WHERE rowid IN (
	SELECT rowid FROM kpi_dirty WHERE claim IS NULL ORDER BY marked_at LIMIT ?2)`;
export const RELEASE_DIRTY_SQL = "DELETE FROM kpi_dirty WHERE claim = ?1";
export const PENDING_DIRTY_SQL = "SELECT COUNT(*) AS n FROM kpi_dirty";
