/** Minutos programados por día en una sede (ADR 0044). `batchId` suma también su lote en preparación. */
export async function dayLoads(
	db: D1Database,
	siteId: string,
	dates: readonly string[],
	batchId = "",
): Promise<Map<string, number>> {
	const { results } = await db
		.prepare(
			`SELECT wo.scheduled_date AS date, SUM(COALESCE(r.own_minutes, t.standard_minutes)) AS minutes
			FROM work_orders wo JOIN assets a ON a.id = wo.asset_id JOIN asset_types t ON t.id = a.asset_type_id
			JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
			LEFT JOIN schedule_rules r ON r.asset_id = a.id
			WHERE wo.scheduled_date IN (SELECT value FROM json_each(?)) AND f.site_id = ?
			AND wo.status <> 'cancelled' AND (wo.staged = 0 OR wo.batch_id = ?) GROUP BY wo.scheduled_date`,
		)
		.bind(JSON.stringify([...new Set(dates)]), siteId, batchId)
		.all<{ date: string; minutes: number }>();
	return new Map(results.map((r) => [r.date, r.minutes]));
}
