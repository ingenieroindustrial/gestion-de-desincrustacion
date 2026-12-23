/** Escrituras de D1 por OD: la fila, sus índices y el reparto del lote (ADR 0019). */
export const WRITES_PER_ORDER = 10;
/** Cupo diario de escrituras de D1 en el plan Workers Free (ADR 0014). */
export const DAILY_WRITE_QUOTA = 100_000;
/** Si la configuración no lo define (ADR 0019, configurable). */
export const DEFAULT_MAX_BATCH_WRITE_SHARE = 0.5;

/** Costo en escrituras de D1 de un lote y si supera la parte permitida del cupo diario. */
export function writeBudget(orderCount: number, share: number = DEFAULT_MAX_BATCH_WRITE_SHARE) {
	const writes = orderCount * WRITES_PER_ORDER;
	const limit = Math.floor(DAILY_WRITE_QUOTA * share);
	return { writes, limit, quota: DAILY_WRITE_QUOTA, blocked: writes > limit };
}
