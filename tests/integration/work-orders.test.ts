import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { auditActions, Client, createUser } from "./helpers.ts";

const coord = new Client();
const coordSantaAna = new Client();
const quality = new Client();

type Json = Record<string, unknown>;
const json = async (r: Response) => (await r.json()) as Json;
interface Page {
	items: Json[];
	nextCursor: string | null;
	total: number | null;
}

beforeAll(async () => {
	await createUser({ username: "coord.wo", password: "Coord-Clave-1", roles: ["coordinator"] });
	await createUser({ username: "calidad.wo", password: "Calidad-Clave-1", roles: ["quality"] });
	await createUser({ username: "op.wo", password: "Operario-Clave-1", roles: ["operator"] });
	const coordSsId = await createUser({
		username: "coord.ss.wo",
		password: "Coord-Clave-1",
		roles: [],
	});
	const sql = [
		"INSERT INTO sites (id, name) VALUES ('wo-sk', 'Sede Kennedy'), ('wo-ss', 'Sede Santa Ana')",
		"INSERT INTO floors (id, site_id, name, level) VALUES ('wo-fk', 'wo-sk', 'Piso 1', 1)",
		"INSERT INTO units (id, floor_id, name, risk_level, window_start, window_end) VALUES ('wo-uk', 'wo-fk', 'Urgencias', 'critical', '07:00', '19:00')",
		"INSERT INTO asset_types (id, class, name, standard_minutes) VALUES ('wo-tr', 'room', 'Habitación', 45), ('wo-te', 'equipment', 'Monitor', 15)",
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token) VALUES ('wo-r1', 'room', 'wo-tr', 'wo-uk', 'WO-H1', 'Habitación 1', 'q1'), ('wo-r2', 'room', 'wo-tr', 'wo-uk', 'WO-H2', 'Habitación 2', 'q2')",
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token, room_id) VALUES ('wo-e1', 'equipment', 'wo-te', 'wo-uk', 'WO-E1', 'Monitor 1', 'q3', 'wo-r1')",
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token, status) VALUES ('wo-r3', 'room', 'wo-tr', 'wo-uk', 'WO-H3', 'Habitación 3', 'q4', 'out_of_service')",
		"INSERT INTO crews (id, name, site_id, shift, capacity_minutes) VALUES ('wo-ck', 'Cuadrilla K', 'wo-sk', 'Día', 600), ('wo-cs', 'Cuadrilla S', 'wo-ss', 'Día', 600)",
		"INSERT INTO sequences (name, value) VALUES ('work_order:2027', 41)",
		`INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('wo-ur', '${coordSsId}', 'role-coordinator', 'wo-ss')`,
	];
	for (const s of sql) await env.DB.prepare(s).run();
	await coord.login("coord.wo", "Coord-Clave-1");
	await quality.login("calidad.wo", "Calidad-Clave-1");
	await coordSantaAna.login("coord.ss.wo", "Coord-Clave-1");
});

const create = (client: Client, body: Json) => client.request("POST", "/api/v1/work-orders", body);

describe("OD manual", () => {
	let id: string;

	it("crea con la ventana del servicio y el consecutivo del año", async () => {
		const r = await create(coord, {
			assetId: "wo-r1",
			scheduledDate: "2027-01-12",
			kind: "scheduled",
		});
		expect(r.status).toBe(201);
		const body = await json(r);
		expect(body).toMatchObject({ code: "DES-2027-000042", status: "scheduled" });
		id = body.id as string;
		const row = await env.DB.prepare(
			"SELECT window_start AS s, window_end AS e, versions_snapshot_json AS v FROM work_orders WHERE id = ?",
		)
			.bind(id)
			.first<{ s: string; e: string; v: string }>();
		expect(row?.s).toBe("2027-01-12T12:00:00.000Z");
		expect(row?.e).toBe("2027-01-13T00:00:00.000Z");
		expect(JSON.parse(row?.v ?? "{}")).toMatchObject({ maxReworkAttempts: 2 });
		expect(await auditActions(id)).toEqual(["work_order.created"]);
	});

	it("rechaza duplicados, equipos de una habitación, activos fuera de servicio y otra sede", async () => {
		const dup = await json(
			await create(coord, { assetId: "wo-r1", scheduledDate: "2027-01-12", kind: "scheduled" }),
		);
		expect(dup.errors).toMatchObject({
			scheduledDate: ["El activo ya tiene la orden DES-2027-000042 ese día."],
		});
		const terminal = await create(coord, {
			assetId: "wo-r1",
			scheduledDate: "2027-01-12",
			kind: "terminal",
			priority: 1,
		});
		expect(terminal.status).toBe(201);
		const eq = await json(
			await create(coord, { assetId: "wo-e1", scheduledDate: "2027-01-12", kind: "scheduled" }),
		);
		expect((eq.errors as Record<string, string[]>).assetId?.[0]).toMatch(/habitación WO-H1/);
		const oos = await json(
			await create(coord, { assetId: "wo-r3", scheduledDate: "2027-01-12", kind: "scheduled" }),
		);
		expect(oos.errors).toMatchObject({ assetId: ["El activo está fuera de servicio o de baja."] });
		expect(
			(
				await create(coordSantaAna, {
					assetId: "wo-r2",
					scheduledDate: "2027-01-12",
					kind: "scheduled",
				})
			).status,
		).toBe(403);
		expect(
			(await create(quality, { assetId: "wo-r2", scheduledDate: "2027-01-12", kind: "scheduled" }))
				.status,
		).toBe(403);
	});

	it("crea asignada si trae cuadrilla, y valida la sede de la cuadrilla", async () => {
		const bad = await json(
			await create(coord, {
				assetId: "wo-r2",
				scheduledDate: "2027-01-13",
				kind: "scheduled",
				crewId: "wo-cs",
			}),
		);
		expect(bad.errors).toMatchObject({ crewId: ["La cuadrilla es de otra sede."] });
		const ok = await json(
			await create(coord, {
				assetId: "wo-r2",
				scheduledDate: "2027-01-13",
				kind: "scheduled",
				crewId: "wo-ck",
				assigneeId: "user-op.wo",
				windowStart: "08:00",
				windowEnd: "10:00",
			}),
		);
		expect(ok.status).toBe("assigned");
		expect(await auditActions(ok.id as string)).toEqual([
			"work_order.created",
			"work_order.assigned",
		]);
	});

	it("edita fecha y ventana, asigna y cancela con motivo", async () => {
		const patch = await coord.request("PATCH", `/api/v1/work-orders/${id}`, {
			scheduledDate: "2027-01-14",
			windowStart: "09:00",
			notes: "Coordinar con jefe de servicio",
		});
		expect(await json(patch)).toMatchObject({ changed: true });
		const row = await env.DB.prepare(
			"SELECT scheduled_date AS d, window_start AS s, window_end AS e FROM work_orders WHERE id = ?",
		)
			.bind(id)
			.first();
		expect(row).toEqual({
			d: "2027-01-14",
			s: "2027-01-14T14:00:00.000Z",
			e: "2027-01-15T00:00:00.000Z",
		});

		const assign = await json(
			await coord.request("POST", `/api/v1/work-orders/${id}/assign`, { crewId: "wo-ck" }),
		);
		expect(assign.status).toBe("assigned");
		const reassign = await coord.request("POST", `/api/v1/work-orders/${id}/assign`, {
			assigneeId: "user-op.wo",
		});
		expect(reassign.status).toBe(200);
		const noReason = await coord.request("POST", `/api/v1/work-orders/${id}/cancel`, {
			reason: "",
		});
		expect(noReason.status).toBe(422);
		expect(
			(
				await coord.request("POST", `/api/v1/work-orders/${id}/cancel`, {
					reason: "Servicio cerrado por obra",
				})
			).status,
		).toBe(200);
		const again = await coord.request("PATCH", `/api/v1/work-orders/${id}`, { priority: 1 });
		expect(again.status).toBe(409);
		expect(await auditActions(id)).toEqual([
			"work_order.created",
			"work_order.updated",
			"work_order.assigned",
			"work_order.reassigned",
			"work_order.cancelled",
		]);
	});
});

describe("tabla y acciones masivas", () => {
	const ids: string[] = [];

	beforeAll(async () => {
		for (const d of ["2027-02-01", "2027-02-02", "2027-02-03"]) {
			const r = await json(
				await create(coord, { assetId: "wo-r1", scheduledDate: d, kind: "scheduled" }),
			);
			ids.push(r.id as string);
		}
		// Una OD de un lote en preparación no existe para la operación (ADR 0019).
		await env.DB.prepare(
			`INSERT INTO work_orders (id, code, asset_id, kind, scheduled_date, window_start, window_end, versions_snapshot_json, staged)
			VALUES ('wo-staged', 'DES-2027-999999', 'wo-r1', 'scheduled', '2027-02-04', '2027-02-04T12:00:00Z', '2027-02-05T00:00:00Z', '{}', 1)`,
		).run();
	});

	it("pagina por cursor, filtra y oculta las OD en preparación", async () => {
		const page = (await json(
			await quality.request(
				"GET",
				"/api/v1/work-orders?from=2027-02-01&to=2027-02-28&sort=date&dir=desc",
			),
		)) as unknown as Page;
		expect(page.total).toBe(3);
		expect(page.items.map((i) => i.scheduledDate)).toEqual([
			"2027-02-03",
			"2027-02-02",
			"2027-02-01",
		]);
		expect(page.items[0]).toMatchObject({
			assetCode: "WO-H1",
			unitName: "Urgencias",
			siteId: "wo-sk",
		});
		const scoped = (await json(
			await coordSantaAna.request("GET", "/api/v1/work-orders"),
		)) as unknown as Page;
		expect(scoped.total).toBe(0);
		const search = (await json(
			await coord.request("GET", "/api/v1/work-orders?q=WO-H2"),
		)) as unknown as Page;
		expect(search.items.every((i) => i.assetCode === "WO-H2")).toBe(true);
		const bad = await coord.request("GET", "/api/v1/work-orders?statuses=nope");
		expect(bad.status).toBe(400);
	});

	it("mueve, cambia ventana, reasigna y cancela en bloque, y guarda los valores anteriores", async () => {
		const move = await json(
			await coord.request("POST", "/api/v1/work-orders/bulk", { ids, action: "move", days: 2 }),
		);
		expect(move.applied).toBe(3);
		const moved = await env.DB.prepare(
			"SELECT scheduled_date AS d, window_start AS s FROM work_orders WHERE id = ?",
		)
			.bind(ids[0])
			.first();
		expect(moved).toEqual({ d: "2027-02-03", s: "2027-02-03T12:00:00.000Z" });
		const batch = await env.DB.prepare(
			"SELECT source, status, summary_json AS s FROM schedule_batches WHERE id = ?",
		)
			.bind(move.batchId)
			.first<{ source: string; status: string; s: string }>();
		expect(batch?.source).toBe("bulk_edit");
		expect((JSON.parse(batch?.s ?? "{}") as { previous: Json[] }).previous[0]).toMatchObject({
			scheduledDate: "2027-02-01",
		});

		const win = await json(
			await coord.request("POST", "/api/v1/work-orders/bulk", {
				ids,
				action: "window",
				windowStart: "13:00",
				windowEnd: "15:00",
			}),
		);
		expect(win.applied).toBe(3);
		const reassign = await json(
			await coord.request("POST", "/api/v1/work-orders/bulk", {
				ids,
				action: "reassign",
				crewId: "wo-ck",
				assigneeId: null,
			}),
		);
		expect(reassign.applied).toBe(3);
		const cancel = await json(
			await coord.request("POST", "/api/v1/work-orders/bulk", {
				ids: [...ids, "wo-staged", "no-existe"],
				action: "cancel",
				reason: "Cierre temporal del servicio",
			}),
		);
		expect(cancel.applied).toBe(3);
		expect((cancel.skipped as Json[]).length).toBe(2);
		const again = await json(
			await coord.request("POST", "/api/v1/work-orders/bulk", { ids, action: "move", days: 1 }),
		);
		expect(again.applied).toBe(0);
		expect((again.skipped as Json[])[0]).toMatchObject({
			message: "Ya empezó o terminó; no se puede cambiar.",
		});
	});

	it("lista cuadrillas y operarios según el alcance", async () => {
		const data = (await json(
			await coordSantaAna.request("GET", "/api/v1/work-orders/assignees"),
		)) as {
			crews: Json[];
			operators: Json[];
		};
		expect(data.crews.map((c) => c.id)).toEqual(["wo-cs"]);
		expect(data.operators.some((o) => o.id === "user-op.wo")).toBe(true);
	});
});

describe("filtros guardados", () => {
	it("guarda, lista y borra solo los propios", async () => {
		const r = await json(
			await coord.request("POST", "/api/v1/saved-filters", {
				view: "schedule",
				name: "Urgencias sin asignar",
				query: { unitId: "wo-uk", unassigned: true },
			}),
		);
		const list = (await json(
			await coord.request("GET", "/api/v1/saved-filters?view=schedule"),
		)) as unknown as Json[];
		expect(list).toEqual([
			{
				id: r.id,
				name: "Urgencias sin asignar",
				query: { unitId: "wo-uk", unassigned: true, sort: "date", dir: "asc" },
			},
		]);
		expect((await quality.request("DELETE", `/api/v1/saved-filters/${String(r.id)}`)).status).toBe(
			404,
		);
		expect((await coord.request("DELETE", `/api/v1/saved-filters/${String(r.id)}`)).status).toBe(
			204,
		);
	});
});
