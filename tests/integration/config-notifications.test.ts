import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { scanNotifications } from "../../src/worker/jobs/notifications.ts";
import { Client, createUser } from "./helpers.ts";

const admin = new Client();
const coordinator = new Client();
const quality = new Client();
const bio = new Client();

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
	await createUser({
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
			await admin.request("GET", "/api/v1/admin/config/settings"),
		);
		const due = list.find((s) => s.key === "alerts.signature_pending_hours");
		expect(due).toMatchObject({ value: 24 });
		const version = due?.version ?? 0;

		const denied = await quality.request(
			"PUT",
			"/api/v1/admin/config/settings/alerts.signature_pending_hours",
			{
				value: 12,
				expectedVersion: version,
			},
		);
		expect(denied.status).toBe(403);

		const ok = await admin.request(
			"PUT",
			"/api/v1/admin/config/settings/alerts.signature_pending_hours",
			{
				value: 12,
				expectedVersion: version,
			},
		);
		expect(ok.status).toBe(200);
		expect(await json(ok)).toMatchObject({ value: 12, version: version + 1 });

		const stale = await admin.request(
			"PUT",
			"/api/v1/admin/config/settings/alerts.signature_pending_hours",
			{
				value: 6,
				expectedVersion: version,
			},
		);
		expect(stale.status).toBe(409);

		const history = await json<unknown[]>(
			await admin.request(
				"GET",
				"/api/v1/admin/config/settings/alerts.signature_pending_hours/history",
			),
		);
		expect(history).toHaveLength(version === 0 ? 1 : 2);
		const audit = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM audit_log WHERE action = 'settings.updated'",
		).first<{ n: number }>();
		expect(audit?.n).toBe(1);
	});

	it("valida el tipo y los rangos", async () => {
		const bad = await admin.request(
			"PUT",
			"/api/v1/admin/config/settings/alerts.signature_pending_hours",
			{
				value: 9999,
				expectedVersion: 99,
			},
		);
		expect(bad.status).toBe(422);
		const unknown = await admin.request("PUT", "/api/v1/admin/config/settings/no.existe", {
			value: 1,
			expectedVersion: 0,
		});
		expect(unknown.status).toBe(404);
	});

	it("el límite de luminometría se define y se puede volver a dejar vacío", async () => {
		const put = (value: unknown, expectedVersion: number) =>
			admin.request("PUT", "/api/v1/admin/config/settings/round.rlu_limit", {
				value,
				expectedVersion,
			});
		const list = await json<Array<{ key: string; value: unknown; version: number }>>(
			await admin.request("GET", "/api/v1/admin/config/settings"),
		);
		const limit = list.find((s) => s.key === "round.rlu_limit");
		expect(limit?.value).toBe(50);
		const version = limit?.version ?? 0;
		expect(await json(await put(100, version))).toMatchObject({ value: 100 });
		expect(await json(await put(null, version + 1))).toMatchObject({ value: null });
		expect((await put(0, version + 2)).status).toBe(422);
	});

	it("guarda metas como versiones nuevas", async () => {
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
	});
});

describe("notificaciones (§4.8)", () => {
	it("avisa por rol y alcance, sin duplicar, y respeta las preferencias", async () => {
		const order = `INSERT INTO work_orders (id, code, asset_id, kind, scheduled_date, window_start, window_end, status, done_at, versions_snapshot_json)
			VALUES (?, ?, 'a', 'scheduled', date('now', '-5 hours', ?), '', '', ?, ?, '{}')`;
		const twoDaysAgo = new Date(Date.now() - 48 * 3_600_000).toISOString();
		await run(order, "w1", "D-1", "-1 days", "scheduled", null);
		await run(order, "w2", "D-2", "-2 days", "done", twoDaysAgo);
		await run(order, "w0", "D-0", "+1 days", "scheduled", null);

		// Un barrido deja todos los avisos: dos por persona, para Coordinación y Biomédica.
		expect(await scanNotifications(env.DB)).toBeGreaterThanOrEqual(4);
		expect(await scanNotifications(env.DB)).toBe(0);

		type Inbox = { items: Array<{ kind: string; id: string; link: string }>; unread: number };
		const mine = await json<Inbox>(await bio.request("GET", "/api/v1/notifications"));
		const kinds = (inbox: Inbox) =>
			inbox.items
				.map((n) => n.kind)
				.filter((k) => k !== "daily_summary")
				.sort();
		expect(kinds(mine)).toEqual(["order_overdue", "round_pending"]);
		expect(mine.items.find((n) => n.kind === "round_pending")?.link).toBe("/ronda/w2");
		const coord = await json<Inbox>(await coordinator.request("GET", "/api/v1/notifications"));
		expect(kinds(coord)).toEqual(["order_overdue", "round_pending"]);
		expect(kinds(await json<Inbox>(await quality.request("GET", "/api/v1/notifications")))).toEqual(
			[],
		);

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
		await run(order, "w3", "D-3", "-1 days", "scheduled", null);
		await scanNotifications(env.DB);
		const after = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM notifications WHERE kind = 'order_overdue' AND entity_id = 'w3' AND user_id = 'user-coord.t'",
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
		const report = await admin.request("GET", "/api/v1/reports/monthly?month=2026-11");
		expect(report.status).toBe(200);
		const body = await json<{ indicators: unknown[]; notes: unknown[]; sites: unknown[] }>(report);
		expect(body.indicators).toHaveLength(5);
		expect(
			(
				await admin.request("POST", "/api/v1/reports/monthly/notes", {
					month: "2026-11",
					body: "Reforzar grifería.",
				})
			).status,
		).toBe(201);
		const again = await json<{ notes: Array<{ body: string }> }>(
			await admin.request("GET", "/api/v1/reports/monthly?month=2026-11"),
		);
		expect(again.notes.map((n) => n.body)).toEqual(["Reforzar grifería."]);
		// Informes es solo del Administrador (ADR 0038).
		for (const other of [coordinator, bio, quality])
			expect((await other.request("GET", "/api/v1/reports/monthly?month=2026-11")).status).toBe(
				403,
			);
		expect((await admin.request("GET", "/api/v1/reports/monthly?month=2026-13")).status).toBe(422);

		const page = await json<{ items: unknown[]; next: string | null }>(
			await admin.request("GET", "/api/v1/reports/atp-readings?from=2026-11-01&to=2026-11-30"),
		);
		expect(page).toEqual({ items: [], next: null });
		expect(
			(await admin.request("GET", "/api/v1/reports/atp-readings?from=2026-11-30&to=2026-11-01"))
				.status,
		).toBe(422);
	});
});
