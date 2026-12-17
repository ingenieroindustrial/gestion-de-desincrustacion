import { env } from "cloudflare:workers";
import { todayInBogota } from "../../src/worker/routes/field.ts";

/** Datos mínimos de catálogo y órdenes para las pruebas de campo y de entrega. */
export const NEOGEN = "Neogen Clean-Trace";
export const today = todayInBogota();
export const QR_ROOM = "0193f0b2-7c1a-7000-8000-000000000412";
export const QR_EQ = "0193f0b2-7c1a-7000-8000-00000000e001";
export const QR_LONE = "0193f0b2-7c1a-7000-8000-00000000e002";

export async function run(sql: string, ...params: unknown[]) {
	await env.DB.prepare(sql)
		.bind(...params)
		.run();
}
export const one = <T>(sql: string, ...params: unknown[]) =>
	env.DB.prepare(sql)
		.bind(...params)
		.first<T>();

/** Catálogo mínimo: una habitación con un monitor ubicado en ella y un equipo suelto. */
export async function seedCatalog() {
	await run("INSERT INTO sites (id, name) VALUES ('s1', 'Sede Kennedy'), ('s2', 'Sede Santa Ana')");
	await run(
		"INSERT INTO floors (id, site_id, name, level) VALUES ('f4', 's1', 'Piso 4', 4), ('f9', 's2', 'Piso 1', 1)",
	);
	await run(
		"INSERT INTO units (id, floor_id, name, risk_level) VALUES ('u1', 'f4', 'Hospitalización 4.º piso', 'semicritical'), ('u9', 'f9', 'Urgencias', 'critical')",
	);
	await run("INSERT INTO checkpoint_templates (id, name) VALUES ('t1', 'Habitación')");
	await run(
		"INSERT INTO checkpoint_template_versions (id, template_id, version) VALUES ('tv1', 't1', 1)",
	);
	await run(
		"INSERT INTO checkpoints (id, template_version_id, name, surface_category, sort_order) VALUES ('cp1','tv1','Baranda de cama','near_patient',1), ('cp2','tv1','Manija de puerta','high_touch',2), ('cp3','tv1','Grifería del lavamanos','environmental',3)",
	);
	await run(
		"INSERT INTO asset_types (id, class, name, checkpoint_template_id, standard_minutes, requires_biomed_check) VALUES ('at1','room','Habitación individual','t1',45,0), ('at2','equipment','Monitor','t1',20,1)",
	);
	await run(
		`INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token, room_id) VALUES
		('a1','room','at1','u1','HAB-412','Habitación individual 412', ?, NULL),
		('e1','equipment','at2','u1','EQ-0001','Monitor de signos vitales', ?, 'a1'),
		('e2','equipment','at2','u1','EQ-0002','Monitor de transporte', ?, NULL),
		('a9','room','at1','u9','HAB-101','Box de urgencias 101', '0193f0b2-7c1a-7000-8000-000000000101', NULL)`,
		QR_ROOM,
		QR_EQ,
		QR_LONE,
	);
	for (const [id, cat] of [
		["th1", "near_patient"],
		["th2", "high_touch"],
		["th3", "environmental"],
	]) {
		await run(
			"INSERT INTO threshold_sets (id, luminometer_model, surface_category, pass_max, caution_max, version, effective_from, is_example) VALUES (?, ?, ?, 250, NULL, 1, '2026-01-01T00:00:00Z', 1)",
			id,
			NEOGEN,
			cat,
		);
	}
	await run(
		"INSERT INTO luminometers (id, brand, model, serial, verification_due_at) VALUES ('l1','Neogen',?, 'CT-0001','2099-01-01T00:00:00Z'), ('l2','Neogen',?, 'CT-0002','2020-01-01T00:00:00Z')",
		NEOGEN,
		NEOGEN,
	);
	await run(
		"INSERT INTO swab_lots (id, brand, lot, expires_at) VALUES ('lot1','Neogen','UXL-1','2099-01-01T00:00:00Z'), ('lot2','Neogen','UXL-0','2020-01-01T00:00:00Z')",
	);
}

export async function createOrder(
	id: string,
	status: string,
	options: { asset?: string; date?: string; reworkCount?: number; attempt?: number } = {},
) {
	const snapshot = JSON.stringify({
		checkpointTemplateVersionId: "tv1",
		maxReworkAttempts: 2,
		luminometerModel: NEOGEN,
	});
	const date = options.date ?? today;
	await run(
		`INSERT INTO work_orders (id, code, asset_id, kind, scheduled_date, window_start, window_end, status,
		rework_count, attempt, versions_snapshot_json) VALUES (?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?)`,
		id,
		`DES-2026-${id}`,
		options.asset ?? "a1",
		date,
		`${date}T12:00:00Z`,
		`${date}T20:00:00Z`,
		status,
		options.reworkCount ?? 0,
		options.attempt ?? 1,
		snapshot,
	);
}
