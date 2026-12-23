import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addDays, dashboardPeriod } from "../../src/shared/kpi/period.ts";
import { todayInBogota } from "../../src/shared/work-order/overdue.ts";
import { Client, createUser } from "./helpers.ts";

const coordinator = new Client();
const scoped = new Client();
const operator = new Client();
const period = dashboardPeriod(todayInBogota(), 4);

async function run(sql: string, ...params: unknown[]) {
	await env.DB.prepare(sql)
		.bind(...params)
		.run();
}

interface Dashboard {
	filters: { siteId: string | null; sites: { id: string }[] };
	indicators: {
		key: string;
		value: number | null;
		previous: number | null;
		target: number | null;
		targetIsExample: boolean;
		trend: (number | null)[];
	}[];
	pChart: { centerLine: number | null; points: { p: number | null; n: number }[] };
	heatmap: { unit: string; cells: { p: number | null; n: number }[] }[];
	hotspots: { surface: string; fails: number; n: number; failRate: number }[];
	hotspotMinReadings: number;
	live: {
		overdue: { total: number; buckets: { key: string; n: number }[] };
		unsigned: { n: number; overThreshold: number };
		coverage: { total: number; covered: number };
	};
	cycle: Record<string, unknown> | null;
}

async function get(client: Client, query = "") {
	const response = await client.request("GET", `/api/v1/dashboard${query}`);
	return { status: response.status, body: (await response.json()) as Dashboard };
}

beforeAll(async () => {
	await run("INSERT INTO sites (id, name) VALUES ('sk', 'Sede Kennedy'), ('ss', 'Sede Santa Ana')");
	await run(
		"INSERT INTO floors (id, site_id, name, level) VALUES ('fk', 'sk', 'Piso 2', 2), ('fs', 'ss', 'Piso 1', 1)",
	);
	await run(
		"INSERT INTO units (id, floor_id, name, risk_level) VALUES ('uk', 'fk', 'UCI Adultos', 'critical'), ('us', 'fs', 'Pediatría', 'semicritical')",
	);
	await run(
		"INSERT INTO asset_types (id, class, name, standard_minutes) VALUES ('at', 'equipment', 'Bomba de infusión', 30)",
	);

	// Semana actual y la primera del periodo en Kennedy; una semana del periodo anterior.
	const current = period.weeks.at(-1) as string;
	const first = period.weeks[0] as string;
	const before = addDays(period.from, -7);
	const kpi =
		"INSERT INTO kpi_daily (date, unit_id, asset_type_id, metric_key, numerator, denominator) VALUES (?, ?, 'at', ?, ?, ?)";
	await run(kpi, first, "uk", "atp_first_pass", 8, 10);
	await run(kpi, current, "uk", "atp_first_pass", 9, 10);
	await run(kpi, current, "us", "atp_first_pass", 5, 10);
	await run(kpi, before, "uk", "atp_first_pass", 6, 10);
	await run(kpi, current, "uk", "signed_rounds", 1, 10);
	await run(
		"INSERT INTO kpi_targets (id, kpi_key, unit_id, target_x1000, valid_from, is_example) VALUES ('k1', 'atp_first_pass', NULL, 850, '2026-01-01', 1), ('k2', 'atp_first_pass', 'uk', 900, '2026-01-01', 0)",
	);

	await run(
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token) VALUES ('a', 'equipment', 'at', 'uk', 'BI-1', 'Bomba 1', 'qr-a'), ('b', 'equipment', 'at', 'uk', 'BI-2', 'Bomba 2', 'qr-b')",
	);
	const today = todayInBogota();
	const now = new Date().toISOString();
	const twoDaysAgo = new Date(Date.now() - 48 * 3_600_000).toISOString();
	const order =
		"INSERT INTO work_orders (id, code, asset_id, kind, scheduled_date, window_start, window_end, status, done_at, versions_snapshot_json) VALUES (?, ?, 'a', 'scheduled', ?, '', '', ?, ?, '{}')";
	// Vencida hace dos días, realizada sin firmar hace dos días y otra para hoy.
	await run(order, "w1", "DES-1", addDays(today, -2), "scheduled", null);
	await run(order, "w2", "DES-2", today, "done", twoDaysAgo);
	// Vencida pero en un lote en preparación (ADR 0019): no cuenta.
	await run(order, "w3", "DES-3", addDays(today, -2), "scheduled", null);
	await run("UPDATE work_orders SET staged = 1 WHERE id = 'w3'");
	// Bomba 2 solo tiene una visita del histórico, de este mes.
	await run(
		"INSERT INTO visit_history (asset_id, date, source) VALUES ('b', ?, 'Histórico')",
		today,
	);

	await createUser({ username: "operario.t", password: "Operario-Clave-1", roles: ["operator"] });
	// Dos mediciones, una no conforme; con mínimo 2 configurado la superficie aparece.
	await run(
		"INSERT INTO rounds (id, work_order_id, round_date, specific_location, filled_by, captured_at, received_at) VALUES ('o', 'w2', ?, 'Bodega', 'user-operario.t', ?, ?)",
		today,
		now,
		now,
	);
	await run(
		"INSERT INTO round_readings (id, round_id, sort_order, surface, rlu, meets) VALUES ('r1', 'o', 0, 'Teclado', 900, 0), ('r2', 'o', 1, 'teclado', 40, 1)",
	);
	await run(
		"INSERT INTO settings (key, value_json, version, changed_at) VALUES ('kpi.hotspot_min_readings', '{\"value\":2}', 1, ?)",
		now,
	);

	await createUser({ username: "coordina", password: "Coordina-Clave-1", roles: ["coordinator"] });
	const scopedId = await createUser({
		username: "calidad.ss",
		password: "Calidad-Clave-1",
		roles: [],
	});
	await run(
		"INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('ur-q', ?, 'role-quality', 'ss')",
		scopedId,
	);
	// Los agregados de este archivo son sintéticos: se quitan las marcas para que no se recalculen.
	await run("DELETE FROM kpi_dirty");
	await coordinator.login("coordina", "Coordina-Clave-1");
	await scoped.login("calidad.ss", "Calidad-Clave-1");
	await operator.login("operario.t", "Operario-Clave-1");
});

describe("tablero", () => {
	it("la cobertura respeta los parámetros de programación (ADR 0033)", async () => {
		const cover = async () => (await get(coordinator, "?weeks=4")).body.live.coverage;
		const before = await cover();
		const asset = await env.DB.prepare(
			"SELECT id FROM assets WHERE active = 1 AND status = 'active' AND room_id IS NULL ORDER BY id LIMIT 1",
		).first<{ id: string }>();
		await run(
			"INSERT INTO schedule_rules (asset_id, included, updated_at) VALUES (?, 0, '2026-01-01')",
			asset?.id,
		);
		expect((await cover()).total).toBe(before.total - 1);
		await run("DELETE FROM schedule_rules");
	});

	it("calcula indicadores, periodo anterior, tendencia y gráfico de control", async () => {
		const { status, body } = await get(coordinator, "?weeks=4");
		expect(status).toBe(200);
		const firstPass = body.indicators.find((i) => i.key === "atp_first_pass");
		expect(firstPass).toMatchObject({
			value: 22 / 30,
			previous: 0.6,
			target: 0.85,
			targetIsExample: true,
		});
		expect(firstPass?.trend).toEqual([0.8, null, null, 14 / 20]);
		expect(body.indicators.find((i) => i.key === "timeliness")?.value).toBeNull();
		expect(body.pChart.centerLine).toBeCloseTo(22 / 30);
		expect(body.pChart.points.map((p) => p.n)).toEqual([10, 0, 0, 20]);
		expect(body.heatmap.map((r) => r.unit)).toEqual(["Pediatría", "UCI Adultos"]);
		expect(body.live.overdue.total).toBe(1);
		expect(body.live.overdue.buckets.map((b) => b.n)).toEqual([1, 0, 0]);
		expect(body.live.unsigned).toMatchObject({ n: 1, overThreshold: 1 });
		expect(body.live.coverage.total).toBe(2);
		expect(body.live.coverage.covered).toBeGreaterThanOrEqual(1);
		// La sede no ha abierto ningún ciclo.
		expect(body.cycle).toMatchObject({ siteId: expect.any(String), cycle: null, goal: 11 });
		expect(body.hotspotMinReadings).toBe(2);
		expect(body.hotspots).toEqual([expect.objectContaining({ fails: 1, n: 2, failRate: 0.5 })]);
	});

	it("filtra por servicio y usa la meta propia del servicio", async () => {
		const { body } = await get(coordinator, "?weeks=4&unitId=uk");
		const firstPass = body.indicators.find((i) => i.key === "atp_first_pass");
		expect(firstPass).toMatchObject({ value: 17 / 20, target: 0.9, targetIsExample: false });
		expect(body.heatmap.map((r) => r.unit)).toEqual(["UCI Adultos"]);
	});

	it("limita a su sede a quien tiene un rol con alcance", async () => {
		const { body } = await get(scoped, "?weeks=4");
		expect(body.filters.siteId).toBe("ss");
		expect(body.filters.sites.map((s) => s.id)).toEqual(["ss"]);
		expect(body.indicators.find((i) => i.key === "atp_first_pass")?.value).toBe(0.5);
		expect(body.live.overdue.total).toBe(0);
		expect((await get(scoped, "?siteId=sk")).status).toBe(403);
	});

	it("profundiza en las vencidas y en el plano de la sede", async () => {
		const drill = await coordinator.request(
			"GET",
			"/api/v1/dashboard/drill?metric=overdue&bucket=d1to3",
		);
		expect(drill.status).toBe(200);
		const body = (await drill.json()) as { items: { code: string; days: number }[] };
		expect(body.items.map((i) => i.code)).toEqual(["DES-1"]);
		const timely = await coordinator.request(
			"GET",
			"/api/v1/dashboard/drill?metric=timeliness&weeks=4",
		);
		expect(timely.status).toBe(200);
		const unsigned = await coordinator.request(
			"GET",
			"/api/v1/dashboard/drill?metric=signature_pending",
		);
		expect(((await unsigned.json()) as { items: { code: string }[] }).items).toMatchObject([
			{ code: "DES-2" },
		]);
		const plan = await coordinator.request("GET", "/api/v1/dashboard/floor-plan?siteId=sk");
		expect(plan.status).toBe(200);
		expect(
			(await scoped.request("GET", "/api/v1/dashboard/drill?metric=overdue&siteId=sk")).status,
		).toBe(403);
		expect(
			(await coordinator.request("GET", "/api/v1/dashboard/drill?metric=inventado")).status,
		).toBe(422);
	});

	it("rechaza periodos no previstos y roles sin tablero", async () => {
		expect((await get(coordinator, "?weeks=5")).status).toBe(422);
		expect((await get(operator)).status).toBe(403);
	});
});
