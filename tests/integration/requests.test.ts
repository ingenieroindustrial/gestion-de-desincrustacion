import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { auditActions, Client, createUser } from "./helpers.ts";

const jefe = new Client();
const jefeOtro = new Client();
const coord = new Client();
const coordSantaAna = new Client();
const quality = new Client();

type Json = Record<string, unknown>;
const json = async (r: Response) => (await r.json()) as Json;

beforeAll(async () => {
	const jefeId = await createUser({ username: "jefe.rq", password: "Jefe-Clave-1", roles: [] });
	const otroId = await createUser({ username: "jefe2.rq", password: "Jefe-Clave-1", roles: [] });
	await createUser({ username: "coord.rq", password: "Coord-Clave-1", roles: ["coordinator"] });
	await createUser({ username: "calidad.rq", password: "Calidad-Clave-1", roles: ["quality"] });
	const ssId = await createUser({ username: "coord.ss.rq", password: "Coord-Clave-1", roles: [] });
	const sql = [
		"INSERT INTO sites (id, name) VALUES ('rq-sk', 'Sede Kennedy RQ'), ('rq-ss', 'Sede Santa Ana RQ')",
		"INSERT INTO floors (id, site_id, name, level) VALUES ('rq-fk', 'rq-sk', 'Piso 3', 3)",
		`INSERT INTO units (id, floor_id, name, risk_level, window_start, window_end) VALUES
			('rq-hos', 'rq-fk', 'Hospitalización 3', 'semicritical', '08:00', '18:00'),
			('rq-uci', 'rq-fk', 'UCI', 'critical', '07:00', '19:00')`,
		"INSERT INTO asset_types (id, class, name, standard_minutes) VALUES ('rq-tr', 'room', 'Habitación', 30), ('rq-te', 'equipment', 'Monitor', 15)",
		`INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token) VALUES
			('rq-h1', 'room', 'rq-tr', 'rq-hos', 'RQ-H301', 'Habitación 301', 'rqq1'),
			('rq-h2', 'room', 'rq-tr', 'rq-hos', 'RQ-H302', 'Habitación 302', 'rqq2'),
			('rq-u1', 'room', 'rq-tr', 'rq-uci', 'RQ-U1', 'Cubículo 1', 'rqq3')`,
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token, room_id) VALUES ('rq-e1', 'equipment', 'rq-te', 'rq-hos', 'RQ-E1', 'Monitor', 'rqq4', 'rq-h1')",
		"INSERT INTO crews (id, name, site_id, shift, capacity_minutes, work_days) VALUES ('rq-c1', 'Día', 'rq-sk', 'Día', 600, '1,2,3,4,5,6')",
		"INSERT INTO sequences (name, value) VALUES ('work_order:2027', 500)",
		`INSERT INTO user_roles (id, user_id, role_id, scope_unit_id) VALUES ('rq-ur1', '${jefeId}', 'role-requester', 'rq-hos'),
			('rq-ur2', '${otroId}', 'role-requester', 'rq-uci')`,
		`INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('rq-ur3', '${ssId}', 'role-coordinator', 'rq-ss')`,
	];
	for (const s of sql) await env.DB.prepare(s).run();
	await jefe.login("jefe.rq", "Jefe-Clave-1");
	await jefeOtro.login("jefe2.rq", "Jefe-Clave-1");
	await coord.login("coord.rq", "Coord-Clave-1");
	await quality.login("calidad.rq", "Calidad-Clave-1");
	await coordSantaAna.login("coord.ss.rq", "Coord-Clave-1");
});

describe("solicitudes ad hoc", () => {
	let requestId: string;
	let secondId: string;

	it("el solicitante solo busca activos de su servicio y nunca equipos dentro de una habitación", async () => {
		const r = await json(await jefe.request("GET", "/api/v1/requests/assets?q=RQ"));
		const codes = (r.items as { code: string }[]).map((i) => i.code).sort();
		expect(codes).toEqual(["RQ-H301", "RQ-H302"]);
		expect((await quality.request("GET", "/api/v1/requests/assets")).status).toBe(403);
	});

	it("valida el pedido: alcance, equipo en habitación y motivo", async () => {
		const other = await json(
			await jefe.request("POST", "/api/v1/requests", {
				assetId: "rq-u1",
				kind: "isolation",
				reason: "Paciente aislado dado de alta",
			}),
		);
		expect(other.code).toBe("validation_failed");
		const inRoom = await json(
			await jefe.request("POST", "/api/v1/requests", {
				assetId: "rq-e1",
				kind: "request",
				reason: "Derrame sobre el monitor",
			}),
		);
		expect(JSON.stringify(inRoom.errors)).toContain("RQ-H301");
		const short = await jefe.request("POST", "/api/v1/requests", {
			assetId: "rq-h1",
			kind: "terminal",
			reason: "x",
		});
		expect(short.status).toBe(422);
		expect(
			(
				await quality.request("POST", "/api/v1/requests", {
					assetId: "rq-h1",
					kind: "terminal",
					reason: "Alta",
				})
			).status,
		).toBe(403);
	});

	it("crea la solicitud y no deja otra pendiente para el mismo activo", async () => {
		const r = await jefe.request("POST", "/api/v1/requests", {
			assetId: "rq-h1",
			kind: "terminal",
			reason: "Alta de paciente en aislamiento de contacto",
		});
		expect(r.status).toBe(201);
		requestId = String((await json(r)).id);
		const dup = await json(
			await jefe.request("POST", "/api/v1/requests", {
				assetId: "rq-h1",
				kind: "outbreak",
				reason: "Otra vez la misma habitación",
			}),
		);
		expect(dup.code).toBe("request_already_pending");
		const urgent = await jefe.request("POST", "/api/v1/requests", {
			assetId: "rq-h2",
			kind: "request",
			urgent: true,
			reason: "Derrame de fluidos en el piso",
		});
		secondId = String((await json(urgent)).id);
		expect(await auditActions(requestId)).toEqual(["request.created"]);
	});

	it("cada quien ve lo suyo: el solicitante sus pedidos y la coordinación los de su sede", async () => {
		const mine = await json(await jefe.request("GET", "/api/v1/requests"));
		expect((mine.items as unknown[]).length).toBe(2);
		expect(mine.totals).toMatchObject({ pending: 2, approved: 0, rejected: 0 });
		const other = await json(await jefeOtro.request("GET", "/api/v1/requests"));
		expect(other.items).toEqual([]);
		const queue = await json(await coord.request("GET", "/api/v1/requests"));
		const items = queue.items as { id: string; urgent: boolean; requestedByName: string }[];
		// La urgente va primero aunque llegó después.
		expect(items.map((i) => i.id)).toEqual([secondId, requestId]);
		expect(items[0]?.urgent).toBe(true);
		const ss = await json(await coordSantaAna.request("GET", "/api/v1/requests"));
		expect(ss.items).toEqual([]);
		expect((await coord.request("GET", "/api/v1/requests?status=nada")).status).toBe(422);
	});

	it("la coordinación aprueba y programa en un paso; la OD toma el tipo y el motivo", async () => {
		expect(
			(
				await coordSantaAna.request("POST", `/api/v1/requests/${requestId}/approve`, {
					scheduledDate: "2027-01-05",
				})
			).status,
		).toBe(403);
		expect(
			(
				await jefe.request("POST", `/api/v1/requests/${requestId}/approve`, {
					scheduledDate: "2027-01-05",
				})
			).status,
		).toBe(403);
		const r = await json(
			await coord.request("POST", `/api/v1/requests/${requestId}/approve`, {
				scheduledDate: "2027-01-05",
				priority: 1,
				crewId: "rq-c1",
			}),
		);
		expect(r.status).toBe("approved");
		const order = r.workOrder as { id: string; code: string; status: string };
		expect(order).toMatchObject({ code: "DES-2027-000501", status: "assigned" });
		const row = await env.DB.prepare(
			"SELECT kind, priority, notes, window_start AS ws FROM work_orders WHERE id = ?",
		)
			.bind(order.id)
			.first<{ kind: string; priority: number; notes: string; ws: string }>();
		expect(row).toMatchObject({ kind: "terminal", priority: 1 });
		expect(row?.notes).toContain("aislamiento de contacto");
		expect(row?.ws).toBe("2027-01-05T13:00:00.000Z");
		const again = await json(
			await coord.request("POST", `/api/v1/requests/${requestId}/approve`, {
				scheduledDate: "2027-01-06",
			}),
		);
		expect(again.code).toBe("request_already_decided");
		const approved = await json(await jefe.request("GET", "/api/v1/requests?status=approved"));
		expect((approved.items as { workOrderCode: string }[])[0]?.workOrderCode).toBe(
			"DES-2027-000501",
		);
	});

	it("rechaza con un motivo que ve el solicitante", async () => {
		expect(
			(await coord.request("POST", `/api/v1/requests/${secondId}/reject`, { note: "no" })).status,
		).toBe(422);
		const r = await json(
			await coord.request("POST", `/api/v1/requests/${secondId}/reject`, {
				note: "Ya se limpió en la ronda de la mañana",
			}),
		);
		expect(r.status).toBe("rejected");
		const list = await json(await jefe.request("GET", "/api/v1/requests?status=rejected"));
		expect((list.items as { decisionNote: string }[])[0]?.decisionNote).toBe(
			"Ya se limpió en la ronda de la mañana",
		);
		expect(
			(
				await coord.request("POST", `/api/v1/requests/${secondId}/reject`, {
					note: "Otra vez rechazada",
				})
			).status,
		).toBe(409);
		expect(
			(await coord.request("POST", "/api/v1/requests/nada/reject", { note: "No existe esta" }))
				.status,
		).toBe(404);
		expect(await auditActions(requestId)).toEqual(["request.created", "request.approved"]);
		expect(await auditActions(secondId)).toEqual(["request.created", "request.rejected"]);
	});
});
