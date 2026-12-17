import {
	CLAIM_DIRTY_SQL,
	clearDailySql,
	PENDING_DIRTY_SQL,
	RELEASE_DIRTY_SQL,
	rebuildDailySql,
} from "../../shared/kpi/aggregate.ts";

/** Días y servicios que recalcula el cron cada 15 minutos. */
export const CRON_RECOMPUTE_LIMIT = 60;
/** Días y servicios que recalcula el tablero antes de responder (la preview no tiene cron). */
export const REQUEST_RECOMPUTE_LIMIT = 20;

/**
 * Recalcula los agregados marcados en `kpi_dirty` (ADR 0024). Todo ocurre dentro de D1
 * en un solo lote transaccional: el Worker solo envía cinco sentencias.
 */
export async function recomputeDirtyKpis(
	db: D1Database,
	limit: number,
): Promise<{ processed: number; pending: number }> {
	const claim = crypto.randomUUID();
	const [claimed, , , , pending] = await db.batch([
		db.prepare(CLAIM_DIRTY_SQL).bind(claim, limit),
		db.prepare(clearDailySql("claimed")).bind(claim),
		db.prepare(rebuildDailySql("claimed")).bind(claim),
		db.prepare(RELEASE_DIRTY_SQL).bind(claim),
		db.prepare(PENDING_DIRTY_SQL),
	]);
	return {
		processed: claimed?.meta.changes ?? 0,
		pending: (pending?.results[0] as { n?: number } | undefined)?.n ?? 0,
	};
}
