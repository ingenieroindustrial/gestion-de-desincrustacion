import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { todayInBogota } from "../../src/worker/routes/field.ts";
import { auditActions, Client, createUser } from "./helpers.ts";

const NEOGEN = "Neogen Clean-Trace";
const operator = new Client();
const other = new Client();
let operatorId: string;
const today = todayInBogota();

async function run(sql: string, ...params: unknown[]) {
	await env.DB.prepare(sql)
		.bind(...params)
		.run();
}

/** Catálogo mínimo: una habitación con 3 puntos y bandas de ejemplo Neogen (≤ 250). */
async function seedCatalog() {
	await run("INSERT INTO sites (id, name) VALUES ('s1', 'Sede Kennedy')");
	await run("INSERT INTO floors (id, site_id, name, level) VALUES ('f4', 's1', 'Piso 4', 4)");
	await run(
		"INSERT INTO units (id, floor_id, name, risk_level) VALUES ('u1', 'f4', 'Hospitalización 4.º piso', 'semicritical')",
	);
	await run("INSERT INTO checkpoint_templates (id, name) VALUES ('t1', 'Habitación')");
	await run(
		"INSERT INTO checkpoint_template_versions (id, template_id, version) VALUES ('tv1', 't1', 1)",
	);
	await run(
		"INSERT INTO checkpoints (id, template_version_id, name, surface_category, sort_order) VALUES ('cp1','tv1','Baranda de cama','near_patient',1), ('cp2','tv1','Manija de puerta','high_touch',2), ('cp3','tv1','Grifería del lavamanos','environmental',3)",
	);
	await run(
		"INSERT INTO asset_types (id, class, name, checkpoint_template_id, standard_minutes, requires_biomed_check) VALUES ('at1','room','Habitación individual','t1',45,0)",
	);
	await run(
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token) VALUES ('a1','room','at1','u1','HAB-412','Habitación individual 412','qr-412')",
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

async function createOrder(id: string, status: string, assignee: string) {
	const snapshot = JSON.stringify({
		checkpointTemplateVersionId: "tv1",
		maxReworkAttempts: 2,
		luminometerModel: NEOGEN,
	});
	await run(
		"INSERT INTO work_orders (id, code, asset_id, kind, scheduled_date, window_start, window_end, status, assignee_id, versions_snapshot_json) VALUES (?, ?, 'a1', 'scheduled', ?, ?, ?, ?, ?, ?)",
		id,
		`DES-2026-${id}`,
		today,
		`${today}T12:00:00Z`,
		`${today}T20:00:00Z`,
		status,
		assignee,
		snapshot,
	);
}

const reading = (checkpointId: string, rlu: number) => ({
	checkpointId,
	rlu,
	capturedAt: new Date().toISOString(),
});

beforeAll(async () => {
	await seedCatalog();
	operatorId = await createUser({
		username: "operario.campo",
		password: "Campo-Clave-1",
		roles: ["operator", "atp_verifier"],
	});
	await createUser({ username: "otro.operario", password: "Campo-Clave-2", roles: ["operator"] });
	await createUser({ username: "gerente", password: "Gerente-Clave-1", roles: ["management"] });
	await operator.login("operario.campo", "Campo-Clave-1");
	await other.login("otro.operario", "Campo-Clave-2");
	await createOrder("000001", "pending_atp", operatorId);
	await createOrder("000002", "assigned", operatorId);
	await createOrder("000003", "in_progress", operatorId);
	await createOrder("000004", "pending_atp", operatorId);
	// OD de un lote en preparación (ADR 0019): no debe aparecer en el turno.
	await createOrder("000005", "assigned", operatorId);
	await run("UPDATE work_orders SET staged = 1 WHERE id = '000005'");
});

describe("Mi turno", () => {
	it("lista las órdenes del operario, con lo que espera acción primero", async () => {
		const response = await operator.request("GET", "/api/v1/field/shift");
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			date: string;
			orders: { code: string; status: string; asset: { name: string } }[];
		};
		expect(body.date).toBe(today);
		expect(body.orders.map((o) => o.status)).toEqual([
			"pending_atp",
			"pending_atp",
			"in_progress",
			"assigned",
		]);
		expect(body.orders[0]?.asset.name).toBe("Habitación individual 412");
	});

	it("no muestra el turno a roles sin trabajo de campo", async () => {
		const manager = new Client();
		await manager.login("gerente", "Gerente-Clave-1");
		expect((await manager.request("GET", "/api/v1/field/shift")).status).toBe(403);
	});

	it("oculta las órdenes de un lote en preparación", async () => {
		expect((await operator.request("GET", "/api/v1/field/orders/000005")).status).toBe(404);
	});

	it("no deja abrir órdenes de otro operario", async () => {
		expect((await other.request("GET", "/api/v1/field/orders/000001")).status).toBe(403);
	});
});

describe("luminometría", () => {
	it("entrega los puntos con sus bandas, luminómetros y lotes vigentes", async () => {
		const response = await operator.request("GET", "/api/v1/field/orders/000001");
		const body = (await response.json()) as {
			checkpoints: { id: string; thresholds: { passMax: number; isExample: boolean } }[];
			luminometers: { id: string; verificationOverdue: boolean }[];
			swabLots: { id: string }[];
		};
		expect(body.checkpoints.map((c) => c.id)).toEqual(["cp1", "cp2", "cp3"]);
		expect(body.checkpoints[0]?.thresholds).toMatchObject({ passMax: 250, isExample: true });
		expect(body.luminometers.find((l) => l.id === "l2")?.verificationOverdue).toBe(true);
		expect(body.swabLots.map((l) => l.id)).toEqual(["lot1"]);
	});

	it("rechaza luminómetros vencidos, lotes vencidos y puntos incompletos", async () => {
		const base = {
			luminometerId: "l1",
			swabLotId: "lot1",
			readings: [reading("cp1", 10), reading("cp2", 10), reading("cp3", 10)],
		};
		const expired = await operator.request("POST", "/api/v1/field/orders/000001/atp", {
			...base,
			luminometerId: "l2",
		});
		expect(expired.status).toBe(422);
		const lot = await operator.request("POST", "/api/v1/field/orders/000001/atp", {
			...base,
			swabLotId: "lot2",
		});
		expect(lot.status).toBe(422);
		const missing = await operator.request("POST", "/api/v1/field/orders/000001/atp", {
			...base,
			readings: [reading("cp1", 10)],
		});
		expect(await missing.json()).toMatchObject({ code: "checkpoints_mismatch" });
	});

	it("cierra la luminometría conforme y pasa a entrega si no requiere biomédico", async () => {
		const response = await operator.request("POST", "/api/v1/field/orders/000001/atp", {
			luminometerId: "l1",
			swabLotId: "lot1",
			readings: [reading("cp1", 118), reading("cp2", 250), reading("cp3", 40)],
		});
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			status: "pending_handover",
			allConforming: true,
			failingCheckpointIds: [],
		});
		expect(await auditActions("000001")).toContain("work_order.atp_recorded");
		const again = await operator.request("POST", "/api/v1/field/orders/000001/atp", {
			luminometerId: "l1",
			swabLotId: "lot1",
			readings: [reading("cp1", 1), reading("cp2", 1), reading("cp3", 1)],
		});
		expect(again.status).toBe(409);
	});

	it("manda a reproceso solo los puntos no conformes", async () => {
		const response = await operator.request("POST", "/api/v1/field/orders/000004/atp", {
			luminometerId: "l1",
			swabLotId: "lot1",
			readings: [reading("cp1", 1840), reading("cp2", 90), reading("cp3", 251)],
		});
		expect(await response.json()).toMatchObject({
			status: "rework",
			failingCheckpointIds: ["cp1", "cp3"],
		});

		expect(
			(await operator.request("POST", "/api/v1/field/orders/000004/finish-cleaning")).status,
		).toBe(200);
		const detail = (await (
			await operator.request("GET", "/api/v1/field/orders/000004")
		).json()) as {
			order: { attempt: number; status: string };
			checkpoints: { id: string; history: number[] }[];
		};
		expect(detail.order).toMatchObject({ attempt: 2, status: "pending_atp" });
		expect(detail.checkpoints.map((c) => c.id)).toEqual(["cp1", "cp3"]);
		expect(detail.checkpoints[0]?.history.at(-1)).toBe(1840);
	});

	it("finaliza la limpieza de una orden en ejecución", async () => {
		const response = await operator.request("POST", "/api/v1/field/orders/000003/finish-cleaning");
		expect(await response.json()).toEqual({ status: "pending_atp" });
		const invalid = await operator.request("POST", "/api/v1/field/orders/000002/finish-cleaning");
		expect(invalid.status).toBe(409);
	});
});
