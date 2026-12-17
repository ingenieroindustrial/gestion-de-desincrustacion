/**
 * SQL de los agregados diarios (§4.7, ADR 0024). Se ejecuta dentro de D1, así que el
 * Worker no gasta CPU en el cálculo. La misma consulta reconstruye todo (semilla y
 * migración) o solo un día y servicio marcados en `kpi_dirty`.
 *
 * Cada OD cuenta en el día en que estaba programada y en el servicio de su activo.
 * Las OD de un lote deshecho no cuentan en ningún indicador (ADR 0020).
 */

export type AggregateScope = "all" | "claimed";

/**
 * Filtros de la profundización (`range`): `?1` y `?2` fechas, `?3` sedes permitidas (JSON o NULL),
 * `?4` sede, `?5` servicio, `?6` tipo de activo y `?7` cuadrilla. NULL = sin filtro.
 */
export const RANGE_FILTER_SQL = `FROM work_orders w JOIN assets a ON a.id = w.asset_id
	JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
	WHERE w.scheduled_date BETWEEN ?1 AND ?2
	AND (?3 IS NULL OR f.site_id IN (SELECT value FROM json_each(?3)))
	AND (?4 IS NULL OR f.site_id = ?4) AND (?5 IS NULL OR a.unit_id = ?5)
	AND (?6 IS NULL OR a.asset_type_id = ?6) AND (?7 IS NULL OR w.crew_id = ?7) AND`;

/** Columnas por OD que usan los indicadores. Con `claimed`, `?1` es el lote tomado de `kpi_dirty`. */
export function orderFactsSql(filter: AggregateScope | "range"): string {
	const from =
		filter === "range"
			? RANGE_FILTER_SQL
			: filter === "claimed"
				? `FROM kpi_dirty k JOIN work_orders w ON w.scheduled_date = k.date
	JOIN assets a ON a.id = w.asset_id AND a.unit_id = k.unit_id
	WHERE k.claim = ?1 AND`
				: "FROM work_orders w JOIN assets a ON a.id = w.asset_id\n\tWHERE";
	return `cfg AS (
	SELECT COALESCE((SELECT json_extract(value_json, '$.value') FROM settings
		WHERE key = 'atp.caution_counts_as_pass' ORDER BY version DESC LIMIT 1), 1) AS caution_ok
),
od AS MATERIALIZED (
	SELECT w.id, w.scheduled_date AS d, a.unit_id AS u, a.asset_type_id AS t, COALESCE(w.crew_id, '') AS c,
		w.status,
		CASE WHEN w.status = 'closed' THEN 1 ELSE 0 END AS closed,
		CASE WHEN w.status = 'cancelled' AND w.cancel_reason IS NOT NULL THEN 1 ELSE 0 END AS justified_cancel,
		CASE WHEN w.status = 'closed' AND w.closed_at <= w.window_end THEN 1 ELSE 0 END AS on_time,
		(SELECT MAX(r.attempt) FROM atp_readings r WHERE r.work_order_id = w.id) AS max_attempt,
		(SELECT COUNT(*) FROM atp_readings r WHERE r.work_order_id = w.id) AS readings,
		(SELECT COUNT(*) FROM atp_readings r, cfg WHERE r.work_order_id = w.id
			AND (r.band = 'pass' OR (r.band = 'caution' AND cfg.caution_ok = 1))) AS readings_ok,
		EXISTS (SELECT 1 FROM atp_readings r, cfg WHERE r.work_order_id = w.id AND r.attempt = 1
			AND (r.band = 'fail' OR (r.band = 'caution' AND cfg.caution_ok = 0))) AS first_fail,
		EXISTS (SELECT 1 FROM equipment_checks e WHERE e.work_order_id = w.id) AS eq_checked,
		EXISTS (SELECT 1 FROM equipment_checks e WHERE e.work_order_id = w.id AND e.unfit = 1) AS eq_unfit,
		EXISTS (SELECT 1 FROM nonconformity_acceptances n WHERE n.work_order_id = w.id) AS accepted
	${from} w.staged = 0 AND COALESCE(w.cancel_reason, '') <> 'batch_undone'
)`;
}

/** Numerador y denominador de cada indicador diario, como expresiones sobre `od`. */
export const DAILY_METRIC_SQL: Record<string, { num: string; den: string }> = {
	program_compliance: { num: "closed", den: "CASE WHEN justified_cancel = 1 THEN 0 ELSE 1 END" },
	program_compliance_gross: { num: "closed", den: "1" },
	timeliness: { num: "on_time", den: "closed" },
	atp_first_pass: {
		num: "CASE WHEN readings > 0 AND first_fail = 0 THEN 1 ELSE 0 END",
		den: "CASE WHEN readings > 0 THEN 1 ELSE 0 END",
	},
	checkpoint_pass: { num: "readings_ok", den: "readings" },
	rework_rate: {
		num: "CASE WHEN max_attempt > 1 THEN 1 ELSE 0 END",
		den: "CASE WHEN readings > 0 THEN 1 ELSE 0 END",
	},
	attempts_to_pass: {
		num: "CASE WHEN readings > 0 AND status IN ('pending_handover', 'closed') THEN max_attempt ELSE 0 END",
		den: "CASE WHEN readings > 0 AND status IN ('pending_handover', 'closed') THEN 1 ELSE 0 END",
	},
	unfit_rate: { num: "eq_unfit", den: "eq_checked" },
	accepted_nc_rate: {
		num: "accepted",
		den: "CASE WHEN readings > 0 THEN 1 ELSE 0 END",
	},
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
SELECT d, u, t, c, m.value, SUM(${pick("num")}) AS num, SUM(${pick("den")}) AS den
FROM od CROSS JOIN json_each('${keys}') m
GROUP BY d, u, t, c, m.value HAVING den > 0`;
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
