/**
 * Centro de notificaciones en la aplicación (§4.8, ADR 0024). Sin correo ni Web Push:
 * un barrido en SQL crea las notificaciones que falten con `INSERT OR IGNORE`
 * (una por usuario, tipo y entidad). Lo ejecutan el cron y la consulta de la campana,
 * así que funciona también en la preview, que no tiene cron.
 */
import { NOTIFICATION_KINDS, type NotificationKind } from "../../shared/notifications.ts";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
/**
 * Identificador UUIDv7 armado en SQL: milisegundos en hexadecimal y bytes aleatorios.
 * Depende de `us.id` para que SQLite lo calcule en cada fila: sin eso todas las filas de
 * una sentencia salían con el mismo identificador e `INSERT OR IGNORE` dejaba solo una.
 */
const NEW_ID = `(SELECT substr(ts, 1, 8) || '-' || substr(ts, 9, 4) || '-7' || substr(r, 1, 3) || '-8' || substr(r, 4, 3) || '-' || substr(r, 7, 12)
	FROM (SELECT printf('%012x', CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) AS ts, lower(hex(randomblob(10))) AS r WHERE us.id IS NOT NULL))`;
const setting = (key: string, fallback: number | string) =>
	`COALESCE((SELECT json_extract(value_json, '$.value') FROM settings WHERE key = '${key}' ORDER BY version DESC LIMIT 1), ${typeof fallback === "number" ? fallback : `'${fallback}'`})`;
/** Hoy en Bogotá (UTC−5) dentro de D1. */
const TODAY = "date('now', '-5 hours')";

/** El usuario no desactivó este tipo de aviso. */
const wants = (kind: NotificationKind) =>
	`NOT EXISTS (SELECT 1 FROM notification_preferences p WHERE p.user_id = us.id AND p.kind = '${kind}' AND p.enabled = 0)`;

/** Líder y Biomédica con alcance sobre la sede y el servicio de la OD, un aviso por persona. */
const TEAM_OF_ORDER = `JOIN user_roles ur ON (ur.scope_site_id IS NULL OR ur.scope_site_id = f.site_id)
		AND (ur.scope_unit_id IS NULL OR ur.scope_unit_id = a.unit_id)
	JOIN roles ro ON ro.id = ur.role_id AND ro.key IN ('coordinator', 'biomedical')
	JOIN users us ON us.id = ur.user_id AND us.active = 1`;

const ORDER_FROM = `FROM work_orders w JOIN assets a ON a.id = w.asset_id
	JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id`;

const LABEL = `w.code || ' · ' || a.name || ' · ' || u.name`;

function orderNotice(kind: NotificationKind, where: string, title: string, link: string): string {
	return `INSERT OR IGNORE INTO notifications (id, user_id, kind, entity_id, title, body, link, created_at, updated_at)
SELECT ${NEW_ID}, us.id, '${kind}', w.id, '${title}', ${LABEL}, ${link}, ${NOW}, ${NOW}
${ORDER_FROM}
${TEAM_OF_ORDER}
WHERE w.staged = 0 AND ${where} AND ${wants(kind)}`;
}

/** Sentencias del barrido. Cada una es idempotente. */
export function notificationScanSql(): string[] {
	const signature = setting("alerts.signature_pending_hours", 24);
	const supplies = setting("alerts.supplies_expiring_days", 15);
	const summaryTime = setting("notifications.daily_summary_time", "06:30");
	return [
		orderNotice(
			"order_overdue",
			`w.status = 'scheduled' AND w.scheduled_date < ${TODAY} AND w.scheduled_date >= date(${TODAY}, '-3 days')`,
			"Orden vencida",
			"'/seguimiento'",
		),
		orderNotice(
			"round_pending",
			`w.status = 'done' AND (julianday('now') - julianday(w.done_at)) * 24 >= ${signature}
		AND w.done_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-14 days')`,
			"Ronda sin firmar",
			"'/ronda/' || w.id",
		),
		// Luminómetros por verificar y lotes de hisopos por vencer: al Líder y Administración.
		`INSERT OR IGNORE INTO notifications (id, user_id, kind, entity_id, title, body, link, created_at, updated_at)
SELECT ${NEW_ID}, us.id, 'supplies_expiring', s.entity, s.title, s.body, '/catalogo', ${NOW}, ${NOW}
FROM (
	SELECT l.id || ':' || l.verification_due_at AS entity, 'Luminómetro por verificar' AS title,
		l.model || ' · serie ' || l.serial || ' · vence ' || strftime('%d/%m/%Y', l.verification_due_at) AS body
	FROM luminometers l WHERE l.active = 1 AND l.verification_due_at IS NOT NULL
		AND l.verification_due_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || ${supplies} || ' days')
	UNION ALL
	SELECT s.id || ':' || s.expires_at, 'Lote de hisopos por vencer',
		s.brand || ' · lote ' || s.lot || ' · vence ' || strftime('%d/%m/%Y', s.expires_at)
	FROM swab_lots s WHERE s.active = 1
		AND s.expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || ${supplies} || ' days')
) s
JOIN user_roles ur JOIN roles ro ON ro.id = ur.role_id AND ro.key IN ('coordinator', 'admin')
JOIN users us ON us.id = ur.user_id AND us.active = 1
WHERE ${wants("supplies_expiring")}`,
		// Resumen diario, una vez por día después de la hora configurada (Bogotá, UTC−5).
		`INSERT OR IGNORE INTO notifications (id, user_id, kind, entity_id, title, body, link, created_at, updated_at)
SELECT ${NEW_ID}, us.id, 'daily_summary', ${TODAY}, 'Resumen del día',
	(SELECT COUNT(*) ${ORDER_FROM} WHERE w.staged = 0 AND date(w.done_at, '-5 hours') = date(${TODAY}, '-1 day')
		AND (ur.scope_site_id IS NULL OR f.site_id = ur.scope_site_id)) || ' realizadas ayer · ' ||
	(SELECT COUNT(*) ${ORDER_FROM} WHERE w.staged = 0 AND w.status = 'scheduled' AND w.scheduled_date >= ${TODAY}
		AND (ur.scope_site_id IS NULL OR f.site_id = ur.scope_site_id)) || ' pendientes · ' ||
	(SELECT COUNT(*) ${ORDER_FROM} WHERE w.staged = 0 AND w.status = 'scheduled' AND w.scheduled_date < ${TODAY}
		AND (ur.scope_site_id IS NULL OR f.site_id = ur.scope_site_id)) || ' vencidas · ' ||
	(SELECT COUNT(*) ${ORDER_FROM} WHERE w.staged = 0 AND w.status = 'done'
		AND (ur.scope_site_id IS NULL OR f.site_id = ur.scope_site_id)) || ' rondas sin firmar',
	'/seguimiento', ${NOW}, ${NOW}
FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id AND ro.key IN ('coordinator', 'biomedical')
JOIN users us ON us.id = ur.user_id AND us.active = 1
WHERE strftime('%H:%M', 'now', '-5 hours') >= ${summaryTime} AND ${wants("daily_summary")}`,
	];
}

/** Ejecuta el barrido completo en un lote. Devuelve cuántas notificaciones creó. */
export async function scanNotifications(db: D1Database): Promise<number> {
	const results = await db.batch(notificationScanSql().map((sql) => db.prepare(sql)));
	return results.reduce((sum, r) => sum + (r.meta.changes ?? 0), 0);
}

export { NOTIFICATION_KINDS };
