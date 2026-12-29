import { env } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
import {
	cleanStatements,
	COUNT_SQL,
	type Guard,
	GUARDS_SQL,
	KEPT_TABLES,
	OPERATIONAL_TABLES,
} from "../../db/seed/clean-sql.ts";

const all = async <T>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;

it("clasifica todas las tablas de la base", async () => {
	const tables = await all<{ name: string }>(
		"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%cf_%' AND name NOT LIKE '%migrations%'",
	);
	expect(tables.map((t) => t.name).sort()).toEqual([...OPERATIONAL_TABLES, ...KEPT_TABLES].sort());
});

it("vacía la operación, conserva la configuración y repone los disparadores", async () => {
	await env.DB.batch(
		[
			"INSERT INTO users (id, username, full_name, password_hash) VALUES ('c-user', 'c.user', 'C', 'x')",
			"INSERT INTO sites (id, name) VALUES ('c-site', 'Kennedy')",
			"INSERT INTO floors (id, site_id, name, level) VALUES ('c-floor', 'c-site', 'Piso 1', 1)",
			"INSERT INTO units (id, floor_id, name, risk_level) VALUES ('c-unit', 'c-floor', 'Urgencias', 'critical')",
			"INSERT INTO asset_types (id, class, name, standard_minutes) VALUES ('c-type', 'room', 'Habitación', 30)",
			"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token) VALUES ('c-room', 'room', 'c-type', 'c-unit', 'C-1', 'Cubículo', 'c-q')",
			"INSERT INTO visit_history (asset_id, date, source) VALUES ('c-room', '2026-12-01', 'excel')",
			"INSERT INTO sequences (name, value) VALUES ('work_order:2026', 9)",
			"INSERT INTO schedule_batches (id, source, site_id) VALUES ('c-batch', 'cycle', 'c-site')",
			"INSERT INTO cycles (id, site_id, starts_on, ends_on, batch_id) VALUES ('c-cycle', 'c-site', '2026-12-01', '2027-01-14', 'c-batch')",
			"INSERT INTO work_orders (id, code, asset_id, kind, scheduled_date, window_start, window_end, versions_snapshot_json) VALUES ('c-wo', 'DES-1', 'c-room', 'scheduled', '2026-12-01', 'a', 'b', '{}')",
			"INSERT INTO rounds (id, work_order_id, round_date, specific_location, filled_by, captured_at, received_at) VALUES ('c-round', 'c-wo', '2026-12-01', 'x', 'c-user', 'a', 'a')",
			"INSERT INTO round_signatures (id, round_id, role, full_name, signature_svg, content_sha256, captured_by, signed_at, received_at) VALUES ('c-sig', 'c-round', 'received', 'R', '<svg/>', 'h', 'c-user', 'a', 'a')",
		].map((sql) => env.DB.prepare(sql)),
	);
	const guards = await all<Guard>(GUARDS_SQL);
	expect(guards.length).toBeGreaterThan(0);
	const [before] = await all<Record<string, number>>(COUNT_SQL);
	// Como en remoto: todo en un solo texto, con los disparadores de varias líneas.
	const statements = cleanStatements(guards, {
		id: "c-mark",
		now: "2026-12-29T00:00:00.000Z",
		counts: { rounds: 1 },
	});
	await env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));

	const [after] = await all<Record<string, number>>(COUNT_SQL);
	for (const t of OPERATIONAL_TABLES) expect(after?.[t], t).toBe(0);
	for (const t of KEPT_TABLES) {
		const change = t === "audit_log" ? 1 : t === "sequences" ? -1 : 0;
		expect(after?.[t], t).toBe((before?.[t] ?? 0) + change);
	}
	expect(await all<Guard>(GUARDS_SQL)).toHaveLength(guards.length);
});
