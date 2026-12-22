import { env } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
import { PROMOTED_TABLES, promoteStatements, type Row } from "../../db/seed/promote-sql.ts";
import { hashSecret } from "../../src/worker/security/password.ts";
import { Client } from "./helpers.ts";

const load = (statements: string[]) => env.DB.batch(statements.map((sql) => env.DB.prepare(sql)));

it("pasa catálogo, histórico y usuarios, conserva sus contraseñas y se puede repetir", async () => {
	const data: Partial<Record<(typeof PROMOTED_TABLES)[number], Row[]>> = {
		roles: [{ id: "role-admin", key: "admin", name: "Administrador" }],
		users: [
			{
				id: "p-user",
				username: "jefe.real",
				full_name: "Jefe d'Área",
				password_hash: await hashSecret("Kp7m-Qx3r-Tz9w", 1_000),
				must_change_password: 0,
				failed_logins: 4,
				locked_until: "2999-01-01T00:00:00.000Z",
				last_login_at: "2026-12-22T00:00:00.000Z",
			},
		],
		user_roles: [
			{
				id: "p-ur",
				user_id: "p-user",
				role_id: "role-admin",
				scope_site_id: null,
				scope_unit_id: null,
			},
		],
		sites: [{ id: "p-site", name: "Kennedy", address: "Línea 1\n-- Línea 2" }],
		floors: [{ id: "p-floor", site_id: "p-site", name: "Piso 1", level: 1 }],
		units: [{ id: "p-unit", floor_id: "p-floor", name: "Urgencias", risk_level: "critical" }],
		asset_types: [{ id: "p-type", class: "room", name: "Habitación", standard_minutes: 30 }],
		// El equipo llega antes que su habitación, como puede devolverlo la consulta.
		assets: [
			{
				id: "p-eq",
				class: "equipment",
				asset_type_id: "p-type",
				unit_id: "p-unit",
				code: "P-EQ",
				name: "Monitor",
				qr_token: "p-q1",
				room_id: "p-room",
			},
			{
				id: "p-room",
				class: "room",
				asset_type_id: "p-type",
				unit_id: "p-unit",
				code: "P-ROOM",
				name: "Cubículo",
				qr_token: "p-q2",
				room_id: null,
			},
		],
		visit_history: [{ asset_id: "p-room", date: "2026-12-01", source: "excel" }],
	};
	const statements = promoteStatements(data, { id: "p-mark", now: "2026-12-22T00:00:00.000Z" });
	expect(statements.every((s) => !s.includes("\n"))).toBe(true);
	await load(statements);
	await load(statements.slice(0, -1));

	const row = await env.DB.prepare(
		`SELECT (SELECT COUNT(*) FROM visit_history WHERE asset_id = 'p-room') AS visits,
		(SELECT room_id FROM assets WHERE id = 'p-eq') AS room, (SELECT address FROM sites WHERE id = 'p-site') AS address,
		(SELECT last_login_at FROM users WHERE id = 'p-user') AS login,
		(SELECT COUNT(*) FROM audit_log WHERE action = 'database.promoted') AS marks`,
	).first();
	expect(row).toEqual({
		visits: 1,
		room: "p-room",
		address: "Línea 1\n-- Línea 2",
		login: null,
		marks: 1,
	});
	expect((await new Client().login("jefe.real", "Kp7m-Qx3r-Tz9w")).status).toBe(200);
});

it("no copia órdenes, rondas, sesiones ni bitácora", () => {
	for (const t of [
		"work_orders",
		"rounds",
		"round_signatures",
		"schedule_batches",
		"sessions",
		"audit_log",
	])
		expect(PROMOTED_TABLES).not.toContain(t);
});
