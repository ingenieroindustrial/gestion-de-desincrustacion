import { env } from "cloudflare:workers";
import { todayInBogota } from "../../src/shared/work-order/overdue.ts";

/** Datos mínimos de catálogo y órdenes para las pruebas de programación, seguimiento y ronda. */
export const today = todayInBogota();

export async function run(sql: string, ...params: unknown[]) {
	await env.DB.prepare(sql)
		.bind(...params)
		.run();
}
export const one = <T>(sql: string, ...params: unknown[]) =>
	env.DB.prepare(sql)
		.bind(...params)
		.first<T>();

/** Dos sedes. En Kennedy: dos habitaciones (una con un monitor adentro) y un equipo suelto. */
export async function seedCatalog() {
	await run("INSERT INTO sites (id, name) VALUES ('s1', 'Sede Kennedy'), ('s2', 'Sede Santa Ana')");
	await run(
		"INSERT INTO floors (id, site_id, name, level) VALUES ('f4', 's1', 'Piso 4', 4), ('f9', 's2', 'Piso 1', 1)",
	);
	await run(
		"INSERT INTO units (id, floor_id, name, risk_level) VALUES ('u1', 'f4', 'Hospitalización', 'semicritical'), ('u9', 'f9', 'Urgencias', 'critical')",
	);
	await run("INSERT INTO checkpoint_templates (id, name) VALUES ('t1', 'Habitación')");
	await run(
		"INSERT INTO checkpoint_template_versions (id, template_id, version) VALUES ('tv1', 't1', 1)",
	);
	await run(
		"INSERT INTO checkpoints (id, template_version_id, name, surface_category, sort_order) VALUES ('cp1','tv1','Baranda de cama','near_patient',1), ('cp2','tv1','Manija de puerta','high_touch',2)",
	);
	await run(
		"INSERT INTO asset_types (id, class, name, checkpoint_template_id, standard_minutes) VALUES ('at1','room','Habitación individual','t1',45), ('at2','equipment','Monitor',NULL,20)",
	);
	await run(
		`INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token, room_id) VALUES
		('a1','room','at1','u1','HAB-412','Habitación 412','q1',NULL),
		('a2','room','at1','u1','HAB-413','Habitación 413','q2',NULL),
		('e1','equipment','at2','u1','EQ-0001','Monitor de signos vitales','q3','a1'),
		('e2','equipment','at2','u1','EQ-0002','Monitor de transporte','q4',NULL),
		('a9','room','at1','u9','HAB-101','Box 101','q9',NULL)`,
	);
}

export async function createOrder(
	id: string,
	options: { status?: string; asset?: string; date?: string; doneAt?: string } = {},
) {
	const date = options.date ?? today;
	const status = options.status ?? "scheduled";
	const done = status === "done" || status === "closed";
	await run(
		`INSERT INTO work_orders (id, code, asset_id, kind, scheduled_date, window_start, window_end, status, done_at,
		versions_snapshot_json) VALUES (?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, '{}')`,
		id,
		`DES-T-${id}`,
		options.asset ?? "a1",
		date,
		`${date}T12:00:00.000Z`,
		`${date}T20:00:00.000Z`,
		status,
		done ? (options.doneAt ?? `${date}T15:00:00.000Z`) : null,
	);
}

export const orderRow = (id: string) =>
	one<{ status: string; reason: string | null; doneAt: string | null; doneBy: string | null }>(
		"SELECT status, cancel_reason AS reason, done_at AS doneAt, done_by AS doneBy FROM work_orders WHERE id = ?",
		id,
	);

/** Contenido válido y completo de una ronda. */
export const roundBody = (patch: Record<string, unknown> = {}) => ({
	roundDate: today,
	startTime: "00:01",
	endTime: "00:02",
	specificLocation: "Habitación 412",
	equipment: [
		{
			name: "Monitor de signos vitales",
			serial: "MN-1",
			physicalState: "ok",
			functionalState: "ok",
			reportNumber: null,
			notes: null,
		},
	],
	otherNotes: null,
	readings: [
		{
			surface: "Baranda de cama",
			rlu: 900,
			meets: false,
			retestRlu: 40,
			retestMeets: true,
			notes: null,
		},
		{
			surface: "Manija de puerta",
			rlu: 30,
			meets: true,
			retestRlu: null,
			retestMeets: null,
			notes: null,
		},
	],
	batteryConnected: true,
	batteryReason: null,
	capturedAt: new Date().toISOString(),
	...patch,
});
