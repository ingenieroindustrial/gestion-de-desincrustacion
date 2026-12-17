import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addDays } from "../../src/shared/schemas/work-orders.ts";
import { todayInBogota } from "../../src/worker/routes/field.ts";
import { auditActions, Client, createUser } from "./helpers.ts";

const NEOGEN = "Neogen Clean-Trace";
const biomed = new Client();
const scoped = new Client();
const operator = new Client();
const coordinator = new Client();
const today = todayInBogota();
const QR_ROOM = "0193f0b2-7c1a-7000-8000-000000000412";
const QR_EQ = "0193f0b2-7c1a-7000-8000-00000000e001";
const QR_LONE = "0193f0b2-7c1a-7000-8000-00000000e002";

async function run(sql: string, ...params: unknown[]) {
	await env.DB.prepare(sql)
		.bind(...params)
		.run();
}
const one = <T>(sql: string, ...params: unknown[]) =>
	env.DB.prepare(sql)
		.bind(...params)
		.first<T>();

/** Catálogo mínimo: una habitación con un monitor ubicado en ella y un equipo suelto. */
async function seedCatalog() {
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

async function createOrder(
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

const now = () => new Date().toISOString();
const reading = (checkpointId: string, rlu: number) => ({ checkpointId, rlu, capturedAt: now() });
const goodMonitor = {
	assetId: "e1",
	physicalState: "Bueno",
	functionalState: "Funciona",
	maintenanceReport: "OT-1234",
};
let keySeq = 0;
const key = () => `prueba-clave-${String(++keySeq).padStart(4, "0")}`;
const post = (client: Client, path: string, body: unknown, idempotencyKey = key()) =>
	client.request("POST", `/api/v1/field${path}`, body, {
		headers: { "idempotency-key": idempotencyKey },
	});
const statusOf = async (id: string) =>
	(await one<{ status: string }>("SELECT status FROM work_orders WHERE id = ?", id))?.status;

async function atp(id: string, values: Array<[string, number]>) {
	return post(biomed, `/orders/${id}/atp`, {
		luminometerId: "l1",
		swabLotId: "lot1",
		readings: values.map(([cp, rlu]) => reading(cp, rlu)),
	});
}

beforeAll(async () => {
	await seedCatalog();
	await createUser({ username: "biomedica", password: "Biomed-Clave-1", roles: ["biomedical"] });
	const scopedId = await createUser({
		username: "biomedica.sa",
		password: "Biomed-Clave-2",
		roles: [],
	});
	await run(
		"INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('ur-sa', ?, 'role-biomedical', 's2')",
		scopedId,
	);
	await createUser({ username: "operario", password: "Operario-Clave-1", roles: ["operator"] });
	await createUser({ username: "coordina", password: "Coordina-Clave-1", roles: ["coordinator"] });
	await biomed.login("biomedica", "Biomed-Clave-1");
	await scoped.login("biomedica.sa", "Biomed-Clave-2");
	await operator.login("operario", "Operario-Clave-1");
	await coordinator.login("coordina", "Coordina-Clave-1");

	await createOrder("000001", "assigned");
	await createOrder("000002", "scheduled", { asset: "e2" });
	await createOrder("000003", "pending_atp");
	await createOrder("000004", "rework", { reworkCount: 1, attempt: 2 });
	await createOrder("000005", "assigned");
	await run("UPDATE work_orders SET staged = 1 WHERE id = '000005'");
	await createOrder("000006", "assigned", { date: addDays(today, -2) });
	await createOrder("000007", "assigned", { date: addDays(today, -30) });
	await createOrder("000008", "scheduled", { asset: "a9" });
	await createOrder("000009", "closed");
});

describe("Mi turno de Biomédica (ADR 0022)", () => {
	it("lista las OD abiertas de su alcance, primero lo que espera medición", async () => {
		const response = await biomed.request("GET", "/api/v1/field/shift");
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			date: string;
			orders: { code: string; status: string; overdue: boolean; asset: { qrToken: string } }[];
		};
		expect(body.date).toBe(today);
		const codes = body.orders.map((o) => o.code.slice(-6));
		expect(codes.slice(0, 2)).toEqual(["000004", "000003"]);
		expect(codes).toContain("000002");
		expect(codes).toContain("000006");
		expect(codes).toContain("000008");
		expect(codes).not.toContain("000005"); // lote en preparación (ADR 0019)
		expect(codes).not.toContain("000007"); // fuera de la ventana de arrastre
		expect(codes).not.toContain("000009"); // cerrada
		expect(body.orders.find((o) => o.code.endsWith("000006"))?.overdue).toBe(true);
	});

	it("respeta el alcance por sede", async () => {
		const body = (await (await scoped.request("GET", "/api/v1/field/shift")).json()) as {
			orders: { code: string }[];
		};
		expect(body.orders.map((o) => o.code)).toEqual(["DES-2026-000008"]);
		expect((await scoped.request("GET", "/api/v1/field/orders/000001")).status).toBe(403);
	});

	it("el operario ya no usa la app de campo", async () => {
		expect((await operator.request("GET", "/api/v1/field/shift")).status).toBe(403);
	});
});

describe("búsqueda por QR o código", () => {
	it("abre la OD escaneando la URL del QR o escribiendo el código, primero la que espera medición", async () => {
		const byQr = (await (
			await biomed.request(
				"GET",
				`/api/v1/field/lookup?qr=${encodeURIComponent(`https://x/a/${QR_ROOM}`)}`,
			)
		).json()) as { orderId: string; via: string | null };
		expect(byQr.orderId).toBe("000004");
		const byCode = (await (
			await biomed.request("GET", "/api/v1/field/lookup?code=eq-0002")
		).json()) as {
			orderId: string;
		};
		expect(byCode.orderId).toBe("000002");
	});

	it("un equipo dentro de la habitación lleva a la OD de la habitación (ADR 0018)", async () => {
		const body = (await (
			await biomed.request("GET", `/api/v1/field/lookup?qr=${QR_EQ}`)
		).json()) as {
			via: string;
		};
		expect(body.via).toBe("room");
	});

	it("explica cuando el activo no existe o no tiene órdenes", async () => {
		const missing = await biomed.request("GET", "/api/v1/field/lookup?code=HAB-999");
		expect(missing.status).toBe(404);
		expect(((await missing.json()) as { code: string }).code).toBe("asset_not_found");
		expect((await biomed.request("GET", "/api/v1/field/lookup")).status).toBe(422);
		expect((await scoped.request("GET", "/api/v1/field/lookup?code=HAB-412")).status).toBe(403);
	});
});

describe("registrar la ejecución", () => {
	it("entrega la OD con sus equipos y la configuración de campo", async () => {
		const response = await biomed.request("GET", "/api/v1/field/orders/000001");
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			equipment: { id: string }[];
			checkpoints: unknown[];
			settings: { photosRequired: boolean; functionalStates: string[] };
		};
		expect(body.equipment.map((e) => e.id)).toEqual(["e1"]);
		expect(body.checkpoints).toHaveLength(3);
		expect(body.settings.photosRequired).toBe(false);
		expect(body.settings.functionalStates).toContain("No funciona");
	});

	it("rechaza un QR de otro activo y equipos incompletos", async () => {
		const wrong = await post(biomed, "/orders/000001/execution", {
			method: "qr",
			qrToken: QR_LONE,
			capturedAt: now(),
			equipment: [goodMonitor],
		});
		expect(wrong.status).toBe(409);
		expect(((await wrong.json()) as { code: string }).code).toBe("asset_mismatch");
		const missing = await post(biomed, "/orders/000001/execution", {
			method: "code",
			capturedAt: now(),
			equipment: [],
		});
		expect(missing.status).toBe(422);
		const late = await post(biomed, "/orders/000001/execution", {
			method: "code",
			capturedAt: new Date(Date.now() - 20 * 3_600_000).toISOString(),
			equipment: [goodMonitor],
		});
		expect(((await late.json()) as { code: string }).code).toBe("backdate_requires_justification");
	});

	it("registra la ejecución y el estado de los equipos, una sola vez aunque se reintente", async () => {
		const body = {
			method: "qr",
			qrToken: `https://gestion.example/a/${QR_ROOM}`,
			capturedAt: now(),
			notes: "Sin novedad",
			equipment: [goodMonitor],
		};
		const k = key();
		const first = await post(biomed, "/orders/000001/execution", body, k);
		expect(first.status).toBe(200);
		expect(await first.json()).toEqual({ status: "pending_atp", unfitEquipment: 0 });
		const replay = await post(biomed, "/orders/000001/execution", body, k);
		expect(replay.status).toBe(200);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect(await statusOf("000001")).toBe("pending_atp");
		const executions = await one<{ n: number; method: string }>(
			"SELECT COUNT(*) AS n, MAX(scan_method) AS method FROM executions WHERE work_order_id = '000001'",
		);
		expect(executions).toEqual({ n: 1, method: "qr" });
		const again = await post(biomed, "/orders/000001/execution", body);
		expect(again.status).toBe(409);
		expect(await auditActions("000001")).toEqual(["work_order.register_execution"]);
	});

	it("un equipo que no funciona queda fuera de servicio y la OD termina en NO APTO", async () => {
		const r = await post(biomed, "/orders/000002/execution", {
			method: "code",
			capturedAt: now(),
			equipment: [{ assetId: "e2", physicalState: "Regular", functionalState: "No funciona" }],
		});
		expect(await r.json()).toEqual({ status: "pending_atp", unfitEquipment: 1 });
		expect(
			(await one<{ status: string }>("SELECT status FROM assets WHERE id = 'e2'"))?.status,
		).toBe("out_of_service");
		const result = (await (
			await atp("000002", [
				["cp1", 10],
				["cp2", 10],
				["cp3", 10],
			])
		).json()) as { status: string };
		expect(result.status).toBe("unfit");
	});

	it("reverificar el equipo libera la OD hacia la entrega", async () => {
		const incomplete = await post(biomed, "/orders/000002/reverify", {
			capturedAt: now(),
			equipment: [{ assetId: "e1", physicalState: "Bueno", functionalState: "Funciona" }],
		});
		expect(incomplete.status).toBe(422);
		const ok = await post(biomed, "/orders/000002/reverify", {
			capturedAt: now(),
			equipment: [{ assetId: "e2", physicalState: "Bueno", functionalState: "Funciona" }],
		});
		expect(await ok.json()).toEqual({ status: "pending_handover", allFit: true });
		expect(
			(await one<{ status: string }>("SELECT status FROM assets WHERE id = 'e2'"))?.status,
		).toBe("active");
	});
});

describe("novedades", () => {
	it("deja la OD no ejecutada con fecha sugerida", async () => {
		const past = await post(biomed, "/orders/000006/issue", {
			reasonCode: "room_occupied",
			suggestedDate: addDays(today, -1),
			capturedAt: now(),
		});
		expect(past.status).toBe(422);
		const other = await post(biomed, "/orders/000006/issue", {
			reasonCode: "other",
			suggestedDate: today,
			capturedAt: now(),
		});
		expect(other.status).toBe(422);
		const unknown = await post(biomed, "/orders/000006/issue", {
			reasonCode: "inventado",
			suggestedDate: today,
			capturedAt: now(),
		});
		expect(unknown.status).toBe(422);
		const ok = await post(biomed, "/orders/000006/issue", {
			reasonCode: "room_occupied",
			detail: "Paciente en procedimiento",
			suggestedDate: addDays(today, 1),
			capturedAt: now(),
		});
		expect(await ok.json()).toEqual({ status: "not_executed" });
		const issue = await one<{ label: string; date: string }>(
			"SELECT reason_label AS label, suggested_date AS date FROM issues WHERE work_order_id = '000006'",
		);
		expect(issue).toEqual({ label: "Habitación ocupada", date: addDays(today, 1) });
	});
});

describe("luminometría, reproceso y escalamiento", () => {
	it("una lectura no conforme pide relimpieza y solo vuelve a medir ese punto", async () => {
		const fail = (await (
			await atp("000003", [
				["cp1", 900],
				["cp2", 40],
				["cp3", 60],
			])
		).json()) as { status: string; failingCheckpointIds: string[] };
		expect(fail).toMatchObject({ status: "rework", failingCheckpointIds: ["cp1"] });
		const early = await atp("000003", [["cp1", 10]]);
		expect(early.status).toBe(409);
		expect((await post(biomed, "/orders/000003/rework-done", { capturedAt: now() })).status).toBe(
			200,
		);
		const detail = (await (await biomed.request("GET", "/api/v1/field/orders/000003")).json()) as {
			checkpoints: { id: string }[];
		};
		expect(detail.checkpoints.map((c) => c.id)).toEqual(["cp1"]);
		const pass = (await (await atp("000003", [["cp1", 30]])).json()) as { status: string };
		expect(pass.status).toBe("pending_handover");
	});

	it("valida luminómetro, lote y puntos", async () => {
		await createOrder("000010", "pending_atp");
		const expired = await post(biomed, "/orders/000010/atp", {
			luminometerId: "l2",
			swabLotId: "lot2",
			readings: [reading("cp1", 1), reading("cp2", 1), reading("cp3", 1)],
		});
		expect(expired.status).toBe(422);
		const partial = await atp("000010", [["cp1", 1]]);
		expect(((await partial.json()) as { code: string }).code).toBe("checkpoints_mismatch");
	});

	it("escala al agotar los reprocesos y Coordinación lo resuelve", async () => {
		await createOrder("000011", "pending_atp", { reworkCount: 2, attempt: 3 });
		await createOrder("000012", "escalated", { reworkCount: 2, attempt: 3 });
		const r = (await (
			await atp("000011", [
				["cp1", 900],
				["cp2", 1],
				["cp3", 1],
			])
		).json()) as { status: string; escalated: boolean };
		expect(r).toMatchObject({ status: "escalated", escalated: true });

		const counts = (await (
			await coordinator.request("GET", "/api/v1/follow-up/counts")
		).json()) as {
			escalated: number;
		};
		expect(counts.escalated).toBe(2);
		const list = (await (
			await coordinator.request("GET", "/api/v1/follow-up?view=escalated")
		).json()) as { orders: { id: string; failing: { name: string }[] }[] };
		expect(list.orders.find((o) => o.id === "000011")?.failing).toEqual([
			{ name: "Baranda de cama", rlu: 900 },
		]);

		const authorize = await coordinator.request(
			"POST",
			"/api/v1/work-orders/000011/escalation/authorize",
		);
		expect(await authorize.json()).toMatchObject({ status: "rework" });
		expect(
			(await one<{ n: number }>("SELECT extra_attempts AS n FROM work_orders WHERE id = '000011'"))
				?.n,
		).toBe(1);

		const short = await coordinator.request(
			"POST",
			"/api/v1/work-orders/000012/escalation/accept",
			{
				justification: "corta",
			},
		);
		expect(short.status).toBe(422);
		const accept = await coordinator.request(
			"POST",
			"/api/v1/work-orders/000012/escalation/accept",
			{
				justification: "Necesidad clínica de la cama (EJEMPLO)",
			},
		);
		expect(await accept.json()).toMatchObject({ status: "pending_handover" });
		const handover = (await (
			await coordinator.request("GET", "/api/v1/follow-up?view=pending_handover")
		).json()) as { orders: { id: string; acceptedNonconformity: boolean }[] };
		expect(handover.orders.find((o) => o.id === "000012")?.acceptedNonconformity).toBe(true);
		expect((await biomed.request("GET", "/api/v1/follow-up/counts")).status).toBe(403);
	});

	it("la bandeja de no ejecutadas muestra el motivo y la fecha sugerida", async () => {
		const list = (await (
			await coordinator.request("GET", "/api/v1/follow-up?view=not_executed")
		).json()) as { orders: { id: string; issue: { reason: string; suggestedDate: string } }[] };
		expect(list.orders[0]?.issue).toMatchObject({
			reason: "Habitación ocupada",
			suggestedDate: addDays(today, 1),
		});
		expect((await coordinator.request("GET", "/api/v1/follow-up?view=otra")).status).toBe(422);
	});
});

describe("fotos del antes y el después", () => {
	const bytes = new Uint8Array(new ArrayBuffer(12));
	bytes.set([255, 216, 255, 224, 1, 2, 3, 4, 5, 6, 7, 8]);
	async function sha(data: Uint8Array<ArrayBuffer>) {
		const digest = await crypto.subtle.digest("SHA-256", data);
		return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
	}
	const upload = async (kind: string, hash: string, type = "image/jpeg") =>
		biomed.request("POST", `/api/v1/field/orders/000008/photos?kind=${kind}`, undefined, {
			headers: {
				"content-type": type,
				"x-content-sha256": hash,
				"x-captured-at": now(),
				"idempotency-key": key(),
			},
			raw: bytes,
		});

	it("guarda la foto en R2 privado con su huella y la sirve solo a quien tiene alcance", async () => {
		const hash = await sha(bytes);
		expect((await upload("antes", hash)).status).toBe(422);
		expect((await upload("before", hash, "image/png")).status).toBe(415);
		expect((await upload("before", "0".repeat(64))).status).toBe(422);
		const ok = await upload("before", hash);
		expect(ok.status).toBe(201);
		const { id } = (await ok.json()) as { id: string };
		const photo = await biomed.request("GET", `/api/v1/field/orders/000008/photos/${id}`);
		expect(photo.status).toBe(200);
		expect(new Uint8Array(await photo.arrayBuffer())).toEqual(bytes);
		expect((await operator.request("GET", `/api/v1/field/orders/000008/photos/${id}`)).status).toBe(
			403,
		);
	});

	it("respeta el máximo de fotos por OD", async () => {
		const hash = await sha(bytes);
		for (let i = 0; i < 3; i++) expect((await upload("after", hash)).status).toBe(201);
		const over = await upload("after", hash);
		expect(((await over.json()) as { code: string }).code).toBe("photos_limit");
	});
});
