/** Última visita de un área `a`: propia o del histórico; vacía si no hay. */
export const LAST_VISIT_SQL = `MAX(
	COALESCE((SELECT MAX(v.date) FROM visit_history v WHERE v.asset_id = a.id), ''),
	COALESCE((SELECT MAX(date(x.done_at, '-5 hours')) FROM work_orders x
		WHERE x.asset_id = a.id AND x.status IN ('done', 'closed')), ''))`;
