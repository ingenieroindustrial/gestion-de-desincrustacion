import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addDays } from "../../src/shared/index.ts";
import { createOrder, orderRow, run, seedCatalog, today } from "./fixtures.ts";
import { auditActions, Client, createUser } from "./helpers.ts";

const coord = new Client();
const bio = new Client();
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
	await seedCatalog();
	await createUser({ username: "coord.wo", password: "Coord-Clave-1", roles: ["coordinator"] });
	await createUser({ username: "bio.wo", password: "Biomedica-Clave-1", roles: ["biomedical"] });
	await createUser({ username: "calidad.wo", password: "Calidad-Clave-1", roles: ["quality"] });
	const ss = await createUser({ username: "coord.ss.wo", password: "Coord-Clave-1", roles: [] });
	await run(
		"INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('ur-ss', ?, 'role-coordinator', 's2')",
		ss,
	);
	await run("INSERT INTO sequences (name, value) VALUES ('work_order:2027', 41)");
	await run(
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token, status) VALUES ('a3', 'room', 'at1', 'u1', 'HAB-414', 'Habitación 414', 'q5', 'out_of_service')",
	);
	await coord.login("coord.wo", "Coord-Clave-1");
	await bio.login("bio.wo", "Biomedica-Clave-1");
	await quality.login("calidad.wo", "Calidad-Clave-1");
	await coordSantaAna.login("coord.ss.wo", "Coord-Clave-1");
});

const create = (client: Client, body: Json) => client.request("POST", "/api/v1/work-orders", body);
const post = (client: Client, id: string, action: string, body: Json = {}) =>
	client.request("POST", `/api/v1/work-orders/${id}/${action}`, body);

describe("orden manual", () => {
	let id: string;
	const base = { assetId: "a1", scheduledDate: "2027-01-12", kind: "scheduled" };

	it("crea con la jornada de 7:00 a 17:00 y el consecutivo del año", async () => {
		const r = await create(coord, base);
		expect(r.status).toBe(201);
		const body = await json(r);
		expect(body).toMatchObject({ code: "DES-2027-000042", status: "scheduled" });
		id = body.id as string;
		const row = await env.DB.prepare(
			"SELECT window_start AS s, window_end AS e, versions_snapshot_json AS v FROM work_orders WHERE id = ?",
		)
			.bind(id)
			.first<{ s: string; e: string; v: string }>();
		// 7:00 y 17:00 de Bogotá, sin importar el horario del servicio (ADR 0034).
		expect([row?.s, row?.e]).toEqual(["2027-01-12T12:00:00.000Z", "2027-01-12T22:00:00.000Z"]);
		expect(JSON.parse(row?.v ?? "{}")).toMatchObject({ checkpointTemplateVersionId: "tv1" });
	});

	it("rechaza duplicados, equipos de una habitación, activos fuera de servicio y otra sede", async () => {
		expect((await json(await create(coord, base))).errors).toMatchObject({
			scheduledDate: ["El activo ya tiene la orden DES-2027-000042 ese día."],
		});
		expect((await create(coord, { ...base, kind: "terminal", priority: 1 })).status).toBe(201);
		const eq = await json(await create(coord, { ...base, assetId: "e1" }));
		expect((eq.errors as Record<string, string[]>).assetId?.[0]).toMatch(/habitación HAB-412/);
		const oos = await json(await create(coord, { ...base, assetId: "a3" }));
		expect(oos.errors).toMatchObject({ assetId: ["El activo está fuera de servicio o de baja."] });
		expect((await create(coordSantaAna, { ...base, assetId: "a2" })).status).toBe(403);
		expect((await create(quality, { ...base, assetId: "a2" })).status).toBe(403);
	});

	it("edita fecha y ventana, y cancela con motivo", async () => {
		const patch = await coord.request("PATCH", `/api/v1/work-orders/${id}`, {
			scheduledDate: "2027-01-14",
			windowStart: "09:00",
			notes: "Coordinar con jefe de servicio",
		});
		expect(await json(patch)).toMatchObject({ changed: true });
		const row = await env.DB.prepare(
			"SELECT scheduled_date AS d, window_start AS s FROM work_orders WHERE id = ?",
		)
			.bind(id)
			.first();
		expect(row).toEqual({ d: "2027-01-14", s: "2027-01-14T14:00:00.000Z" });
		expect((await post(coord, id, "cancel", { reason: "" })).status).toBe(422);
		expect((await post(coord, id, "cancel", { reason: "Obra en el piso" })).status).toBe(200);
		const again = await coord.request("PATCH", `/api/v1/work-orders/${id}`, { priority: 1 });
		expect(again.status).toBe(409);
		expect((await post(bio, id, "done")).status).toBe(409);
		expect(await auditActions(id)).toEqual([
			"work_order.created",
			"work_order.updated",
			"work_order.cancelled",
		]);
	});
});

describe("Seguimiento Biomédica: realizada y pendiente (ADR 0028)", () => {
	beforeAll(async () => {
		await createOrder("late", { asset: "a2", date: addDays(today, -40) });
		await createOrder("now", { asset: "a2" });
		await createOrder("soon", { asset: "e2", date: addDays(today, 7) });
	});

	it("cuenta los vencimientos por grupo", async () => {
		const { counts } = (await json(
			await bio.request("GET", "/api/v1/work-orders/summary"),
		)) as unknown as { counts: Record<string, number> };
		expect(counts).toMatchObject({ overdue: 1, today: 1, week: 1, doneToday: 0, unsigned: 0 });
	});

	it("Biomédica la marca realizada, y lo vencido del mismo activo queda atendido", async () => {
		const r = await json(await post(bio, "now", "done"));
		expect(r).toMatchObject({ status: "done" });
		expect(await orderRow("now")).toMatchObject({ status: "done", doneBy: "user-bio.wo" });
		// Realizada sin ronda: está por llenar, todavía no por firmar.
		const summary = await json(await bio.request("GET", "/api/v1/work-orders/summary"));
		expect(summary).toMatchObject({ counts: { unsigned: 0, unfilled: 1 } });
		expect(await orderRow("late")).toMatchObject({ status: "cancelled", reason: "carried_over" });
		expect((await post(bio, "now", "done")).status).toBe(409);
	});

	it("la devuelve a pendiente si se marcó por error", async () => {
		expect(await json(await post(bio, "now", "pending"))).toMatchObject({ status: "scheduled" });
		expect(await orderRow("now")).toMatchObject({
			status: "scheduled",
			doneAt: null,
			doneBy: null,
		});
		expect((await post(bio, "now", "pending")).status).toBe(409);
		expect(await auditActions("now")).toEqual(["work_order.done", "work_order.pending"]);
	});

	it("acepta una fecha anterior, no una futura", async () => {
		expect((await post(bio, "now", "done", { doneOn: addDays(today, 1) })).status).toBe(422);
		const yesterday = addDays(today, -1);
		await post(bio, "now", "done", { doneOn: yesterday });
		expect((await orderRow("now"))?.doneAt).toBe(`${yesterday}T17:00:00.000Z`);
	});

	it("un reintento sin conexión devuelve la misma respuesta", async () => {
		const send = () =>
			bio.request(
				"POST",
				"/api/v1/work-orders/soon/done",
				{},
				{ headers: { "idempotency-key": "hecho-soon-1" } },
			);
		const first = await json(await send());
		const replay = await send();
		expect(replay.status).toBe(200);
		expect(await json(replay)).toEqual(first);
	});

	it("no la marca quien solo consulta ni otra sede", async () => {
		expect((await post(quality, "now", "pending")).status).toBe(403);
		expect((await post(coordSantaAna, "now", "pending")).status).toBe(403);
	});
});

describe("tabla y acciones masivas", () => {
	const ids: string[] = [];

	beforeAll(async () => {
		for (const d of ["2027-02-01", "2027-02-02", "2027-02-03"]) {
			const r = await json(
				await create(coord, { assetId: "a1", scheduledDate: d, kind: "scheduled" }),
			);
			ids.push(r.id as string);
		}
		// Una OD de un lote en preparación no existe para la operación (ADR 0019).
		await createOrder("staged", { date: "2027-02-04" });
		await run("UPDATE work_orders SET staged = 1 WHERE id = 'staged'");
	});

	const list = async (client: Client, query: string) =>
		(await json(await client.request("GET", `/api/v1/work-orders?${query}`))) as unknown as Page;

	it("filtra por clase, vencidas, ronda y búsqueda, y oculta las OD en preparación", async () => {
		const page = await list(quality, "from=2027-02-01&to=2027-02-28&sort=date&dir=desc");
		expect(page.total).toBe(3);
		expect(page.items.map((i) => i.scheduledDate)).toEqual([
			"2027-02-03",
			"2027-02-02",
			"2027-02-01",
		]);
		expect(page.items[0]).toMatchObject({
			assetCode: "HAB-412",
			unitName: "Hospitalización",
			siteId: "s1",
			round: "none",
			signatures: 0,
		});
		expect((await list(coordSantaAna, "")).total).toBe(0);
		const equipment = await list(coord, "assetClass=equipment");
		expect(equipment.items.map((i) => i.assetCode)).toEqual(["EQ-0002"]);
		expect((await list(coord, "round=signed")).total).toBe(0);
		expect((await list(coord, "overdue=1")).total).toBe(0);
		expect((await list(coord, "q=HAB-413")).items.every((i) => i.assetCode === "HAB-413")).toBe(
			true,
		);
		expect((await coord.request("GET", "/api/v1/work-orders?statuses=nope")).status).toBe(400);
	});

	it("busca tal cual los códigos con guion bajo", async () => {
		await run("UPDATE assets SET code = 'HAB-412_A' WHERE id = 'a1'");
		expect((await list(coord, "q=HAB-412_A")).total).toBeGreaterThan(0);
		// «_» y «%» no son comodines.
		expect((await list(coord, "q=HAB_412")).total).toBe(0);
		expect((await list(coord, "q=%25")).total).toBe(0);
		await run("UPDATE assets SET code = 'HAB-412' WHERE id = 'a1'");
	});

	it("mueve en bloque, deshace y cancela, y salta lo que ya no está pendiente", async () => {
		const bulk = async (body: Json) =>
			json(await coord.request("POST", "/api/v1/work-orders/bulk", body));
		const dateOf = () =>
			env.DB.prepare("SELECT scheduled_date AS d, window_start AS s FROM work_orders WHERE id = ?")
				.bind(ids[0])
				.first<{ d: string; s: string }>();
		const move = await bulk({ ids, action: "move", days: 2 });
		expect(move.applied).toBe(3);
		expect((await dateOf())?.d).toBe("2027-02-03");
		expect((await dateOf())?.s.startsWith("2027-02-03T")).toBe(true);
		const undo = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${String(move.batchId)}/undo`),
		);
		expect(undo).toMatchObject({ restored: 3, kept: [] });
		expect((await dateOf())?.d).toBe("2027-02-01");

		const cancel = await bulk({
			ids: [...ids, "staged", "no-existe"],
			action: "cancel",
			reason: "Cierre temporal del servicio",
		});
		expect(cancel.applied).toBe(3);
		expect((cancel.skipped as Json[]).length).toBe(2);
		const noUndo = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${String(cancel.batchId)}/undo`),
		);
		expect(noUndo.code).toBe("batch_not_undoable");
		const again = await bulk({ ids, action: "move", days: 1 });
		expect((again.skipped as Json[])[0]).toMatchObject({
			message: "Ya se realizó o se canceló; no se puede cambiar.",
		});
	});
});
