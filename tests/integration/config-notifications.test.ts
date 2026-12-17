import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { scanNotifications } from "../../src/worker/jobs/notifications.ts";
import { Client, createUser } from "./helpers.ts";

const admin = new Client();
const coordinator = new Client();
const quality = new Client();
const bio = new Client();
let bioId = "";

async function run(sql: string, ...params: unknown[]) {
	return env.DB.prepare(sql)
		.bind(...params)
		.run();
}
async function json<T>(response: Response) {
	return (await response.json()) as T;
}

beforeAll(async () => {
	await createUser({ username: "admin.t", password: "Admin-Clave-12", roles: ["admin"] });
	await createUser({ username: "coord.t", password: "Coord-Clave-12", roles: ["coordinator"] });
	await createUser({ username: "calidad.t", password: "Calidad-Clave-12", roles: ["quality"] });
	bioId = await createUser({
		username: "bio.t",
		password: "Biomedica-Clave-12",
		roles: ["biomedical"],
	});
	await admin.login("admin.t", "Admin-Clave-12");
	await coordinator.login("coord.t", "Coord-Clave-12");
	await quality.login("calidad.t", "Calidad-Clave-12");
	await bio.login("bio.t", "Biomedica-Clave-12");

	await run("INSERT INTO sites (id, name) VALUES ('s', 'Sede')");
	await run("INSERT INTO floors (id, site_id, name, level) VALUES ('f', 's', 'Piso 1', 1)");
	await run(
		"INSERT INTO units (id, floor_id, name, risk_level) VALUES ('u', 'f', 'Urgencias', 'critical')",
	);
	await run(
		"INSERT INTO asset_types (id, class, name, standard_minutes) VALUES ('t', 'room', 'Cubículo', 30)",
	);
	await run(
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token) VALUES ('a', 'room', 't', 'u', 'H1', 'Hab 1', 'q1')",
	);
});

describe("configuración (§4.11)", () => {
	it("lista los parámetros con su versión y solo el Administrador los cambia", async () => {
		const list = await json<Array<{ key: string; value: unknown; version: number }>>(
			await quality.request("GET", "/api/v1/admin/config/settings"),
		);
		const due = list.find((s) => s.key === "alerts.due_soon_hours");
		expect(due).toMatchObject({ value: 24 });
		const version = due?.version ?? 0;

		const denied = await quality.request(
			"PUT",
			"/api/v1/admin/config/settings/alerts.due_soon_hours",
			{
				value: 12,
				expectedVersion: version,
			},
		);
		expect(denied.status).toBe(403);

		const ok = await admin.request("PUT", "/api/v1/admin/config/settings/alerts.due_soon_hours", {
			value: 12,
			expectedVersion: version,
		});
		expect(ok.status).toBe(200);
		expect(await json(ok)).toMatchObject({ value: 12, version: version + 1 });

		const stale = await admin.request(
			"PUT",
			"/api/v1/admin/config/settings/alerts.due_soon_hours",
			{
				value: 6,
				expectedVersion: version,
			},
		);
		expect(stale.status).toBe(409);

		const history = await json<unknown[]>(
			await admin.request("GET", "/api/v1/admin/config/settings/alerts.due_soon_hours/history"),
		);
		expect(history).toHaveLength(version === 0 ? 1 : 2);
		const audit = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM audit_log WHERE action = 'settings.updated'",
		).first<{ n: number }>();
		expect(audit?.n).toBe(1);
	});

	it("valida el tipo, los rangos y la coherencia entre parámetros", async () => {
		const bad = await admin.request("PUT", "/api/v1/admin/config/settings/alerts.due_soon_hours", {
			value: 9999,
			expectedVersion: 99,
		});
		expect(bad.status).toBe(422);
		const unknown = await admin.request("PUT", "/api/v1/admin/config/settings/no.existe", {
			value: 1,
			expectedVersion: 0,
		});
		expect(unknown.status).toBe(404);
		const list = await json<Array<{ key: string; version: number }>>(
			await admin.request("GET", "/api/v1/admin/config/settings"),
		);
		const version =
			list.find((s) => s.key === "equipment.blocking_functional_states")?.version ?? 0;
		const states = await admin.request(
			"PUT",
			"/api/v1/admin/config/settings/equipment.blocking_functional_states",
			{ value: ["Inexistente"], expectedVersion: version },
		);
		expect(states.status).toBe(422);
	});

	it("guarda metas y bandas como versiones nuevas", async () => {
		const target = await admin.request("PUT", "/api/v1/admin/config/kpi-targets", {
			kpiKey: "timeliness",
			target: 0.92,
		});
		expect(target.status).toBe(200);
		const targets = await json<Array<{ kpiKey: string; target: number; isExample: boolean }>>(
			await admin.request("GET", "/api/v1/admin/config/kpi-targets"),
		);
		expect(targets.find((t) => t.kpiKey === "timeliness")).toMatchObject({
			target: 0.92,
			isExample: false,
		});

		const band = {
			luminometerModel: "Modelo X",
			surfaceCategory: "high_touch",
			passMax: 150,
			cautionMax: 300,
		};
		expect((await admin.request("POST", "/api/v1/admin/config/thresholds", band)).status).toBe(201);
		expect(
			(await admin.request("POST", "/api/v1/admin/config/thresholds", { ...band, passMax: 120 }))
				.status,
		).toBe(201);
		const sets = await json<{ sets: Array<{ luminometerModel: string; version: number }> }>(
			await admin.request("GET", "/api/v1/admin/config/thresholds"),
		);
		expect(
			sets.sets.filter((s) => s.luminometerModel === "Modelo X").map((s) => s.version),
		).toEqual([2, 1]);
		const invalid = await admin.request("POST", "/api/v1/admin/config/thresholds", {
			...band,
			cautionMax: 100,
		});
		expect(invalid.status).toBe(422);
	});
});

describe("notificaciones (§4.8)", () => {
	it("avisa por rol y alcance, sin duplicar, y respeta las preferencias", async () => {
		const soon = new Date(Date.now() + 3 * 3_600_000).toISOString();
		const late = new Date(Date.now() - 5 * 3_600_000).toISOString();
		const order = `INSERT INTO work_orders (id, code, asset_id, kind, scheduled_date, window_start, window_end, status, assignee_id, versions_snapshot_json)
			VALUES (?, ?, 'a', 'scheduled', date('now'), ?, ?, ?, ?, '{}')`;
		await run(order, "w1", "D-1", soon, soon, "assigned", bioId);
		await run(order, "w2", "D-2", late, late, "in_progress", null);
		await run(
			"INSERT INTO requests (id, asset_id, requested_by, kind, reason) VALUES ('q1', 'a', ?, 'isolation', 'Alta de paciente aislado')",
			bioId,
		);

		expect(await scanNotifications(env.DB)).toBeGreaterThan(0);
		expect(await scanNotifications(env.DB)).toBe(0);

		const mine = await json<{ items: Array<{ kind: string; link: string }>; unread: number }>(
			await bio.request("GET", "/api/v1/notifications"),
		);
		expect(mine.items.map((n) => n.kind).sort()).toEqual(["order_assigned", "order_due_soon"]);
		const coord = await json<{ items: Array<{ kind: string; id: string }>; unread: number }>(
			await coordinator.request("GET", "/api/v1/notifications"),
		);
		expect(coord.items.map((n) => n.kind)).toEqual(
			expect.arrayContaining(["order_overdue", "new_request"]),
		);
		expect(coord.items.some((n) => n.kind === "order_assigned")).toBe(false);

		const first = coord.items[0] as { id: string };
		expect((await bio.request("POST", `/api/v1/notifications/${first.id}/read`)).status).toBe(200);
		const stillUnread = await json<{ unread: number }>(
			await coordinator.request("GET", "/api/v1/notifications"),
		);
		expect(stillUnread.unread).toBe(coord.unread);
		await coordinator.request("POST", "/api/v1/notifications/read-all");
		expect(
			(await json<{ unread: number }>(await coordinator.request("GET", "/api/v1/notifications")))
				.unread,
		).toBe(0);

		expect(
			(
				await coordinator.request("PUT", "/api/v1/notifications/preferences", {
					kind: "order_overdue",
					enabled: false,
				})
			).status,
		).toBe(200);
		await run(order, "w3", "D-3", late, late, "assigned", null);
		await scanNotifications(env.DB);
		const after = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM notifications WHERE kind = 'order_overdue' AND entity_id = 'w3'",
		).first<{ n: number }>();
		expect(after?.n).toBe(0);
		const prefs = await json<{ kinds: Array<{ key: string; enabled: boolean }> }>(
			await coordinator.request("GET", "/api/v1/notifications/preferences"),
		);
		expect(prefs.kinds.find((k) => k.key === "order_overdue")?.enabled).toBe(false);
	});
});

describe("informes (§4.7)", () => {
	it("arma el informe mensual, guarda acciones de mejora y pagina las lecturas", async () => {
		const report = await coordinator.request("GET", "/api/v1/reports/monthly?month=2026-11");
		expect(report.status).toBe(200);
		const body = await json<{ indicators: unknown[]; notes: unknown[]; sites: unknown[] }>(report);
		expect(body.indicators.length).toBeGreaterThan(5);
		expect(
			(
				await coordinator.request("POST", "/api/v1/reports/monthly/notes", {
					month: "2026-11",
					body: "Reforzar grifería.",
				})
			).status,
		).toBe(201);
		const again = await json<{ notes: Array<{ body: string }> }>(
			await coordinator.request("GET", "/api/v1/reports/monthly?month=2026-11"),
		);
		expect(again.notes.map((n) => n.body)).toEqual(["Reforzar grifería."]);
		expect((await bio.request("GET", "/api/v1/reports/monthly?month=2026-11")).status).toBe(403);
		expect((await coordinator.request("GET", "/api/v1/reports/monthly?month=2026-13")).status).toBe(
			422,
		);

		const page = await json<{ items: unknown[]; next: string | null }>(
			await coordinator.request(
				"GET",
				"/api/v1/reports/atp-readings?from=2026-11-01&to=2026-11-30",
			),
		);
		expect(page).toEqual({ items: [], next: null });
		const certs = await coordinator.request(
			"GET",
			"/api/v1/reports/certificates?from=2026-11-01&to=2026-11-30",
		);
		expect(await json(certs)).toEqual({ items: [], truncated: false });
		expect(
			(
				await coordinator.request(
					"GET",
					"/api/v1/reports/atp-readings?from=2026-11-30&to=2026-11-01",
				)
			).status,
		).toBe(422);
	});
});
