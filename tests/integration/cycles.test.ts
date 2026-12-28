import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addDays, cycleEnd } from "../../src/shared/index.ts";
import { createOrder, orderRow, run, seedCatalog, today } from "./fixtures.ts";
import { auditActions, Client, createUser } from "./helpers.ts";

const coord = new Client();
const coordSantaAna = new Client();
const quality = new Client();
const bio = new Client();

type Json = Record<string, unknown>;
const json = async (r: Response) => (await r.json()) as Json;
interface Ctx {
	today: string;
	goal: number;
	days: number;
	cycles: Json[];
	cycle: { id: string; startsOn: string; endsOn: string; total: number; done: number } | null;
	doneToday: number;
	doneByDay: { date: string; n: number }[];
	holidays: string[];
	areas: Json[];
	orders: { id: string; assetId: string; areaCode: string; status: string }[];
}

beforeAll(async () => {
	await seedCatalog();
	await createUser({ username: "coord.c", password: "Coord-Clave-1", roles: ["coordinator"] });
	await createUser({ username: "cal.c", password: "Calidad-Clave-1", roles: ["quality"] });
	await createUser({ username: "bio.c", password: "Biomed-Clave-1", roles: ["biomedical"] });
	const ss = await createUser({ username: "coord.ssc", password: "Coord-Clave-1", roles: [] });
	await run(
		"INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('ur-ss', ?, 'role-coordinator', 's2')",
		ss,
	);
	await coord.login("coord.c", "Coord-Clave-1");
	await bio.login("bio.c", "Biomed-Clave-1");
	await quality.login("cal.c", "Calidad-Clave-1");
	await coordSantaAna.login("coord.ssc", "Coord-Clave-1");
	await run(
		"INSERT INTO visit_history (asset_id, date, source) VALUES ('a1', '2026-09-10', 'Histórico'), ('a1', '2026-10-02', 'Histórico')",
	);
	// Pendientes de la programación anterior: una vencida y una con fecha futura.
	await createOrder("viejo", { asset: "a2", date: addDays(today, -3) });
	await createOrder("futuro", { asset: "e2", date: addDays(today, 9) });
});

const context = async (client: Client, extra = "") =>
	(await json(
		await client.request("GET", `/api/v1/cycles/context?siteId=s1${extra}`),
	)) as unknown as Ctx;
const open = (client: Client, patch: Json = {}) =>
	client.request("POST", "/api/v1/cycles", {
		siteId: "s1",
		startsOn: today,
		endsOn: cycleEnd(today),
		...patch,
	});
const done = (id: string, body: Json = {}) =>
	coord.request("POST", `/api/v1/work-orders/${id}/done`, body);

describe("abrir un ciclo (ADR 0046)", () => {
	it("antes del primer ciclo entrega las áreas en una sola lista, con su última visita", async () => {
		const data = await context(coord);
		expect(data).toMatchObject({ cycle: null, goal: 11, days: 45, orders: [] });
		// El monitor que está dentro de la 412 se atiende con la habitación (ADR 0018).
		expect(data.areas.map((a) => a.code)).toEqual(["EQ-0002", "HAB-412", "HAB-413"]);
		expect(data.areas[1]).toMatchObject({
			lastVisit: "2026-10-02",
			typeName: "Habitación individual",
			included: true,
			ownMinutes: null,
		});
	});

	it("valida fechas, rol y sede", async () => {
		expect((await open(quality)).status).toBe(403);
		expect((await open(coordSantaAna)).status).toBe(403);
		expect((await open(coord, { endsOn: addDays(today, -1) })).status).toBe(422);
		expect((await open(coord, { endsOn: addDays(today, 200) })).status).toBe(422);
		expect(
			(await open(coord, { startsOn: addDays(today, 90), endsOn: addDays(today, 120) })).status,
		).toBe(422);
	});

	it("«Solo a mano» no entra; las demás abren juntas con el cierre como fecha límite", async () => {
		const rules = await coord.request("PUT", "/api/v1/cycles/rules", {
			siteId: "s1",
			assetIds: ["a1"],
			rule: { included: false, ownMinutes: 60 },
		});
		expect(await json(rules)).toEqual({ updated: 1 });
		const r = await open(coord);
		expect(r.status).toBe(201);
		expect(await json(r)).toMatchObject({ areas: 2, carriedOver: 2 });
		const data = await context(coord);
		expect(data.cycle).toMatchObject({
			startsOn: today,
			endsOn: addDays(today, 44),
			total: 2,
			done: 0,
		});
		expect(data.orders.map((o) => o.areaCode)).toEqual(["EQ-0002", "HAB-413"]);
		const row = await env.DB.prepare(
			"SELECT scheduled_date AS d, window_end AS e FROM work_orders WHERE id = ?",
		)
			.bind(data.orders[0]?.id)
			.first();
		expect(row).toEqual({
			d: addDays(today, 44),
			e: `${addDays(today, 44)}T22:00:00.000Z`,
		});
		// La vencida cuenta como no realizada; la futura solo se reemplaza.
		expect(await orderRow("viejo")).toMatchObject({ status: "cancelled", reason: "carried_over" });
		expect(await orderRow("futuro")).toMatchObject({ status: "cancelled", reason: "batch_undone" });
		expect(await auditActions(data.cycle?.id ?? "")).toEqual(["cycle.opened"]);
	});

	it("no abre otro mientras queden pendientes", async () => {
		const r = await open(coord, { startsOn: addDays(today, 1), endsOn: addDays(today, 40) });
		expect(r.status).toBe(409);
		expect((await json(r)).code).toBe("cycle_open");
	});

	it("agrega un área a mano una sola vez", async () => {
		const { cycle } = await context(coord);
		const add = (assetIds: string[]) =>
			coord.request("POST", `/api/v1/cycles/${cycle?.id}/areas`, { assetIds });
		expect((await add(["a1"])).status).toBe(201);
		expect((await add(["a1"])).status).toBe(409);
		expect((await add(["e1"])).status).toBe(409);
		expect((await add(["a9"])).status).toBe(409);
		expect((await context(coord)).cycle?.total).toBe(3);
	});
});

describe("avance y cierre", () => {
	it("cuenta lo realizado por día, con las órdenes puntuales", async () => {
		const { orders } = await context(coord);
		const id = orders.find((o) => o.assetId === "a2")?.id ?? "";
		expect((await done(id)).status).toBe(200);
		await createOrder("puntual", { asset: "a1", status: "done" });
		await run("UPDATE work_orders SET kind = 'terminal' WHERE id = 'puntual'");
		const r = await json(await quality.request("GET", "/api/v1/cycles/progress"));
		expect(r).toMatchObject({
			siteId: "s1",
			doneToday: 2,
			cycleDoneToday: 1,
			cycle: { total: 3, done: 1 },
			doneByDay: [{ date: today, n: 2 }],
		});
	});

	it("el calendario trae lo realizado, lo que tiene fecha propia y el avance por servicio (ADR 0049)", async () => {
		await createOrder("con-fecha", { asset: "a1", date: addDays(today, 5) });
		await run("UPDATE work_orders SET kind = 'isolation' WHERE id = 'con-fecha'");
		const data = (await json(await bio.request("GET", "/api/v1/cycles/calendar"))) as {
			visits: Json[];
			dated: Json[];
			units: { total: number; done: number }[];
		};
		expect(data).toMatchObject({ siteId: "s1", cycle: { total: 3, done: 1 } });
		expect(data.visits).toHaveLength(2);
		expect(data.visits.find((v) => v.inCycle)).toMatchObject({
			date: today,
			areaCode: "HAB-413",
			round: "none",
			signatures: 0,
		});
		expect(data.visits.find((v) => !v.inCycle)).toMatchObject({ id: "puntual", kind: "terminal" });
		expect(data.dated).toMatchObject([
			{ id: "con-fecha", date: addDays(today, 5), kind: "isolation", areaCode: "HAB-412" },
		]);
		expect(data.units.reduce((n, u) => n + u.total, 0)).toBe(3);
		expect(data.units.reduce((n, u) => n + u.done, 0)).toBe(1);
		expect((await coordSantaAna.request("GET", "/api/v1/cycles/calendar?siteId=s1")).status).toBe(
			403,
		);
		await run("UPDATE work_orders SET status = 'cancelled' WHERE id = 'con-fecha'");
	});

	it("una orden del ciclo no se mueve de día, pero sí admite notas", async () => {
		const { orders } = await context(coord);
		const id = orders.find((o) => o.status === "scheduled")?.id ?? "";
		const patch = (body: Json) => coord.request("PATCH", `/api/v1/work-orders/${id}`, body);
		expect((await patch({ scheduledDate: addDays(today, 3) })).status).toBe(422);
		expect(await json(await patch({ notes: "Avisar antes" }))).toMatchObject({ changed: true });
		const bulk = await json(
			await coord.request("POST", "/api/v1/work-orders/bulk", {
				ids: [id],
				action: "move",
				days: 2,
			}),
		);
		expect(bulk).toMatchObject({ applied: 0 });
	});

	it("cambia el cierre y actualiza solo lo pendiente", async () => {
		const { cycle } = await context(coord);
		const patch = (endsOn: string) =>
			coord.request("PATCH", `/api/v1/cycles/${cycle?.id}`, { endsOn });
		expect((await patch(addDays(today, -5))).status).toBe(422);
		expect((await patch(addDays(today, 30))).status).toBe(200);
		const { results } = await env.DB.prepare(
			"SELECT status, scheduled_date AS d FROM work_orders WHERE cycle_id = ? ORDER BY status DESC",
		)
			.bind(cycle?.id)
			.all();
		expect(results).toEqual([
			{ status: "scheduled", d: addDays(today, 30) },
			{ status: "scheduled", d: addDays(today, 30) },
			{ status: "done", d: addDays(today, 44) },
		]);
	});

	it("lista las pendientes con lo que lleva más tiempo sin visita primero", async () => {
		const { cycle } = await context(coord);
		const page = (await json(
			await coord.request(
				"GET",
				`/api/v1/work-orders?cycleId=${cycle?.id}&statuses=scheduled&sort=visit`,
			),
		)) as { items: Json[] };
		expect(page.items.map((i) => i.assetCode)).toEqual(["EQ-0002", "HAB-412"]);
		expect(page.items[0]).toMatchObject({ lastVisit: null, cycleId: cycle?.id });
	});

	it("terminado antes de tiempo, el siguiente lo cierra; al deshacerlo todo vuelve", async () => {
		const before = await context(coord);
		for (const o of before.orders.filter((x) => x.status === "scheduled")) await done(o.id);
		const next = { startsOn: addDays(today, 1), endsOn: addDays(today, 45) };
		expect((await open(coord, { ...next, startsOn: today })).status).toBe(422);
		expect((await open(coord, next)).status).toBe(201);
		const after = await context(coord);
		expect(after.cycles).toMatchObject([
			{ startsOn: next.startsOn },
			{ id: before.cycle?.id, endsOn: today },
		]);
		// El siguiente todavía no empieza: se muestra el que está en curso.
		expect(after.cycle?.id).toBe(before.cycle?.id);
		expect((await context(coord, `&cycleId=${String(after.cycles[0]?.id)}`)).cycle?.total).toBe(2);
		expect(
			(await coord.request("PATCH", `/api/v1/cycles/${before.cycle?.id}`, { endsOn: today }))
				.status,
		).toBe(409);

		const batches = (await json(
			await coord.request("GET", "/api/v1/schedule-batches?siteId=s1"),
		)) as { items: { id: string; source: string; undoable: boolean }[] };
		const [last, first] = batches.items.filter((b) => b.source === "cycle");
		const undo = (id: string | undefined) =>
			coord.request("POST", `/api/v1/schedule-batches/${id}/undo`, { reason: "Prueba" });
		expect((await undo(first?.id)).status).toBe(409);
		expect(await json(await undo(last?.id))).toMatchObject({ cancelled: 2, kept: [] });
		const restored = await context(coord);
		expect(restored.cycles).toHaveLength(1);
		expect(restored.cycle?.endsOn).toBe(before.cycle?.endsOn);
	});

	it("deshacer el primer ciclo conserva lo realizado y devuelve lo que reemplazó", async () => {
		const { items } = (await json(
			await coord.request("GET", "/api/v1/schedule-batches?siteId=s1"),
		)) as { items: { id: string; source: string; undoable: boolean }[] };
		const batch = items.find((b) => b.source === "cycle" && b.undoable);
		await run(
			"UPDATE work_orders SET status = 'scheduled', done_at = NULL WHERE asset_id = 'e2' AND status = 'done'",
		);
		const path = `/api/v1/schedule-batches/${batch?.id}/undo`;
		// Anular pide motivo y el rol de Líder o Administrador (ADR 0047).
		expect((await bio.request("POST", path, { reason: "Prueba" })).status).toBe(403);
		expect((await coord.request("POST", path, { reason: " " })).status).toBe(422);
		const r = await json(await coord.request("POST", path, { reason: "Fechas equivocadas" }));
		expect(r.reason).toBe("Fechas equivocadas");
		expect(r.cancelled).toBe(1);
		expect(r.kept).toHaveLength(2);
		expect(await orderRow("futuro")).toMatchObject({ status: "scheduled", reason: null });
		// La 413 ya se hizo dentro del ciclo: la vieja no vuelve.
		expect(await orderRow("viejo")).toMatchObject({ status: "cancelled" });
		expect((await context(coord)).cycle).toBeNull();
	});
});
