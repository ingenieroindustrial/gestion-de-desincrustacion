/**
 * Centro de notificaciones en la aplicación (§4.8, ADR 0024). Sin correo ni Web Push:
 * un barrido en SQL crea las notificaciones que falten con `INSERT OR IGNORE`
 * (una por usuario, tipo y entidad). Lo ejecutan el cron y la consulta de la campana,
 * así que funciona también en la preview, que no tiene cron.
 */
import { NOTIFICATION_KINDS, type NotificationKind } from "../../shared/notifications.ts";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
/** Identificador UUIDv7 armado en SQL: milisegundos en hexadecimal y bytes aleatorios. */
const NEW_ID = `(SELECT substr(ts, 1, 8) || '-' || substr(ts, 9, 4) || '-7' || substr(r, 1, 3) || '-8' || substr(r, 4, 3) || '-' || substr(r, 7, 12)
	FROM (SELECT printf('%012x', CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)) AS ts, lower(hex(randomblob(10))) AS r))`;
const setting = (key: string, fallback: number | string) =>
	`COALESCE((SELECT json_extract(value_json, '$.value') FROM settings WHERE key = '${key}' ORDER BY version DESC LIMIT 1), ${typeof fallback === "number" ? fallback : `'${fallback}'`})`;
const OPEN = "('scheduled', 'assigned', 'in_progress', 'pending_atp', 'rework')";

/** El usuario no desactivó este tipo de aviso. */
const wants = (kind: NotificationKind) =>
	`NOT EXISTS (SELECT 1 FROM notification_preferences p WHERE p.user_id = us.id AND p.kind = '${kind}' AND p.enabled = 0)`;

/** Coordinación con alcance sobre la sede y el servicio de la OD. */
const COORDINATORS_OF_ORDER = `JOIN user_roles ur ON (ur.scope_site_id IS NULL OR ur.scope_site_id = f.site_id)
		AND (ur.scope_unit_id IS NULL OR ur.scope_unit_id = a.unit_id)
	JOIN roles ro ON ro.id = ur.role_id AND ro.key = 'coordinator'
	JOIN users us ON us.id = ur.user_id AND us.active = 1`;

const ORDER_FROM = `FROM work_orders w JOIN assets a ON a.id = w.asset_id
	JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id`;

const LABEL = `w.code || ' · ' || a.name || ' · ' || u.name`;

function orderNotice(
	kind: NotificationKind,
	recipients: "coordinators" | "assignee",
	where: string,
	title: string,
	body: string = LABEL,
	entity = "w.id",
): string {
	const join =
		recipients === "coordinators"
			? COORDINATORS_OF_ORDER
			: "JOIN users us ON us.id = w.assignee_id AND us.active = 1";
	return `INSERT OR IGNORE INTO notifications (id, user_id, kind, entity_id, title, body, link, created_at, updated_at)
SELECT ${NEW_ID}, us.id, '${kind}', ${entity}, ${title}, ${body}, '/ordenes/' || w.id, ${NOW}, ${NOW}
${ORDER_FROM}
${join}
WHERE w.staged = 0 AND ${where} AND ${wants(kind)}`;
}

/** Sentencias del barrido. Cada una es idempotente. */
export function notificationScanSql(): string[] {
	const dueSoon = setting("alerts.due_soon_hours", 24);
	const signature = setting("alerts.signature_pending_hours", 24);
	const unfitHours = setting("alerts.unfit_open_hours", 24);
	const supplies = setting("alerts.supplies_expiring_days", 15);
	const summaryTime = setting("notifications.daily_summary_time", "06:30");
	const hoursSince = (col: string) => `(julianday('now') - julianday(${col})) * 24`;
	return [
		orderNotice(
			"order_assigned",
			"assignee",
			`w.status = 'assigned' AND w.updated_at >= datetime('now', '-2 days')`,
			"'Orden asignada'",
		),
		orderNotice(
			"order_due_soon",
			"assignee",
			`w.status IN ${OPEN} AND w.window_end > ${NOW} AND w.window_end <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || ${dueSoon} || ' hours')`,
			"'Orden por vencer'",
		),
		orderNotice(
			"order_overdue",
			"coordinators",
			`w.status IN ${OPEN} AND w.window_end < ${NOW} AND w.window_end >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days')`,
			"'Orden vencida'",
		),
		orderNotice(
			"atp_nonconforming",
			"coordinators",
			`w.status IN ('rework', 'escalated') AND w.updated_at >= datetime('now', '-2 days')`,
			"'Luminometría no conforme'",
			`${LABEL} || ' · intento ' || w.attempt`,
			"w.id || ':' || w.attempt",
		),
		orderNotice(
			"order_escalated",
			"coordinators",
			`w.status = 'escalated' AND w.updated_at >= datetime('now', '-7 days')`,
			"'Orden escalada a Coordinación'",
		),
		orderNotice(
			"equipment_unfit",
			"coordinators",
			`w.status = 'unfit' AND ${hoursSince("w.updated_at")} >= ${unfitHours}`,
			"'Equipo no apto sin resolver'",
			`${LABEL} || ' · ' || CAST(${hoursSince("w.updated_at")} AS INTEGER) || ' h'`,
		),
		orderNotice(
			"signature_pending",
			"coordinators",
			`w.status = 'pending_handover' AND ${hoursSince("w.updated_at")} >= ${signature}`,
			"'Firma de entrega pendiente'",
			`${LABEL} || ' · ' || CAST(${hoursSince("w.updated_at")} AS INTEGER) || ' h'`,
		),
		// Solicitudes nuevas de los servicios.
		`INSERT OR IGNORE INTO notifications (id, user_id, kind, entity_id, title, body, link, created_at, updated_at)
SELECT ${NEW_ID}, us.id, 'new_request', q.id, CASE WHEN q.urgent = 1 THEN 'Solicitud urgente' ELSE 'Solicitud nueva' END,
	a.name || ' · ' || u.name, '/solicitudes', ${NOW}, ${NOW}
FROM requests q JOIN assets a ON a.id = q.asset_id JOIN units u ON u.id = a.unit_id JOIN floors f ON f.id = u.floor_id
${COORDINATORS_OF_ORDER}
WHERE q.status = 'pending' AND q.created_at >= datetime('now', '-7 days') AND ${wants("new_request")}`,
		// Luminómetros por verificar y lotes de hisopos por vencer: a Coordinación y Administración.
		`INSERT OR IGNORE INTO notifications (id, user_id, kind, entity_id, title, body, link, created_at, updated_at)
SELECT ${NEW_ID}, us.id, 'supplies_expiring', s.entity, s.title, s.body, '/catalogo', ${NOW}, ${NOW}
FROM (
	SELECT l.id || ':' || l.verification_due_at AS entity, 'Luminómetro por verificar' AS title,
		l.model || ' · serie ' || l.serial || ' · vence ' || substr(l.verification_due_at, 1, 10) AS body
	FROM luminometers l WHERE l.active = 1 AND l.verification_due_at IS NOT NULL
		AND l.verification_due_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || ${supplies} || ' days')
	UNION ALL
	SELECT s.id || ':' || s.expires_at, 'Lote de hisopos por vencer',
		s.brand || ' · lote ' || s.lot || ' · vence ' || substr(s.expires_at, 1, 10)
	FROM swab_lots s WHERE s.active = 1
		AND s.expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || ${supplies} || ' days')
) s
JOIN user_roles ur JOIN roles ro ON ro.id = ur.role_id AND ro.key IN ('coordinator', 'admin')
JOIN users us ON us.id = ur.user_id AND us.active = 1
WHERE ${wants("supplies_expiring")}`,
		// Resumen diario a Coordinación, una vez por día después de la hora configurada (Bogotá, UTC−5).
		`INSERT OR IGNORE INTO notifications (id, user_id, kind, entity_id, title, body, link, created_at, updated_at)
SELECT ${NEW_ID}, us.id, 'daily_summary', date('now', '-5 hours'), 'Resumen del día',
	(SELECT COUNT(*) ${ORDER_FROM} WHERE w.staged = 0 AND w.scheduled_date = date('now', '-5 hours')
		AND w.status NOT IN ('cancelled') AND (ur.scope_site_id IS NULL OR f.site_id = ur.scope_site_id)) || ' programadas hoy · ' ||
	(SELECT COUNT(*) ${ORDER_FROM} WHERE w.staged = 0 AND w.status IN ${OPEN} AND w.window_end < ${NOW}
		AND (ur.scope_site_id IS NULL OR f.site_id = ur.scope_site_id)) || ' vencidas · ' ||
	(SELECT COUNT(*) ${ORDER_FROM} WHERE w.staged = 0 AND w.status = 'pending_handover'
		AND (ur.scope_site_id IS NULL OR f.site_id = ur.scope_site_id)) || ' por firmar · ' ||
	(SELECT COUNT(*) ${ORDER_FROM} WHERE w.staged = 0 AND w.status IN ('unfit', 'escalated')
		AND (ur.scope_site_id IS NULL OR f.site_id = ur.scope_site_id)) || ' no aptas o escaladas',
	'/tablero', ${NOW}, ${NOW}
FROM user_roles ur JOIN roles ro ON ro.id = ur.role_id AND ro.key = 'coordinator'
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
