import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addDays, monthRange, stepMonth } from "../../src/shared/index.ts";
import { createOrder, orderRow, run, seedCatalog, today } from "./fixtures.ts";
import { auditActions, Client, createUser } from "./helpers.ts";

const coord = new Client();
const coordSantaAna = new Client();
const quality = new Client();
const admin = new Client();

type Json = Record<string, unknown>;
const json = async (r: Response) => (await r.json()) as Json;

const month = stepMonth(today.slice(0, 7), 1);
const day = (n: number) => `${month}-${String(n).padStart(2, "0")}`;
/** Una fecha vencida de un mes anterior al que se programa. */
const late = addDays(today, -3);

beforeAll(async () => {
	await seedCatalog();
	await createUser({ username: "coord.m", password: "Coord-Clave-1", roles: ["coordinator"] });
	await createUser({ username: "cal.m", password: "Calidad-Clave-1", roles: ["quality"] });
	await createUser({ username: "admin.m", password: "Admin-Clave-12", roles: ["admin"] });
	const ss = await createUser({ username: "coord.ss", password: "Coord-Clave-1", roles: [] });
	await run(
		"INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('ur-ss', ?, 'role-coordinator', 's2')",
		ss,
	);
	await coord.login("coord.m", "Coord-Clave-1");
	await quality.login("cal.m", "Calidad-Clave-1");
	await admin.login("admin.m", "Admin-Clave-12");
	await coordSantaAna.login("coord.ss", "Coord-Clave-1");
	await run(
		"INSERT INTO visit_history (asset_id, date, source) VALUES ('a1', '2026-09-10', 'Histórico'), ('a1', '2026-10-02', 'Histórico')",
	);
	await createOrder("viejo", { asset: "a2", date: late });
});

const context = (client: Client, m = month) =>
	client.request("GET", `/api/v1/monthly/context?siteId=s1&month=${m}`);
const confirm = (client: Client, items: Json[], patch: Json = {}) =>
	client.request("POST", "/api/v1/monthly/confirm", { siteId: "s1", month, items, ...patch });

describe("datos para la propuesta del mes (ADR 0027)", () => {
	it("entrega habitaciones y equipos sueltos con su servicio, última visita y vencidas", async () => {
		const data = (await json(await context(coord))) as unknown as {
			assets: Json[];
			orders: Json[];
		};
		// El monitor que está dentro de la 412 se revisa con la habitación (ADR 0018).
		expect(data.assets.map((a) => a.code)).toEqual(["EQ-0002", "HAB-412", "HAB-413"]);
		expect(data.assets.find((a) => a.code === "HAB-412")).toMatchObject({
			lastVisit: "2026-10-02",
			unitName: "Hospitalización",
			minutes: 45,
			overdueSince: null,
		});
		expect(data.assets.find((a) => a.code === "HAB-413")).toMatchObject({
			lastVisit: null,
			overdueSince: late,
		});
		expect(data.orders).toEqual([]);
	});

	it("valida mes, rol y sede", async () => {
		expect((await context(coord, "2027-13")).status).toBe(422);
		expect((await context(quality)).status).toBe(403);
		expect((await context(coordSantaAna)).status).toBe(403);
	});
});

describe("confirmar el mes", () => {
	let batchId = "";
	const items = [
		{ assetId: "a2", date: day(4) },
		{ assetId: "a1", date: day(5) },
		{ assetId: "e2", date: day(5) },
	];

	it("rechaza fechas pasadas, equipos dentro de una habitación y activos de otra sede", async () => {
		const past = await confirm(coord, [{ assetId: "a1", date: addDays(today, -1) }], {
			month: addDays(today, -1).slice(0, 7),
		});
		expect(past.status).toBe(422);
		for (const assetId of ["e1", "a9", "nada"]) {
			const r = await confirm(coord, [{ assetId, date: day(4) }]);
			expect((await json(r)).code).toBe("monthly_stale");
		}
		expect((await confirm(quality, items)).status).toBe(403);
	});

	it("crea una orden por activo y pasa la vencida al mes nuevo", async () => {
		const r = await confirm(coord, items);
		expect(r.status).toBe(201);
		const body = await json(r);
		expect(body).toMatchObject({ orders: 3, carriedOver: 1 });
		batchId = body.batchId as string;
		const { results } = await env.DB.prepare(
			"SELECT asset_id AS a, scheduled_date AS d, status FROM work_orders WHERE batch_id = ? ORDER BY code",
		)
			.bind(batchId)
			.all();
		expect(results.map((o) => [o.a, o.d, o.status])).toEqual(
			items.map((i) => [i.assetId, i.date, "scheduled"]),
		);
		expect(await orderRow("viejo")).toMatchObject({ status: "cancelled", reason: "carried_over" });
		expect(await auditActions(batchId)).toEqual(["schedule_batch.monthly"]);
	});

	it("no programa dos veces lo mismo en el mes", async () => {
		const r = await confirm(coord, [{ assetId: "a1", date: day(20) }]);
		expect((await json(r)).code).toBe("monthly_stale");
	});

	it("al deshacer conserva lo realizado y devuelve la vencida que había pasado", async () => {
		const a1 = await env.DB.prepare(
			"SELECT id FROM work_orders WHERE batch_id = ? AND asset_id = 'a1'",
		)
			.bind(batchId)
			.first<{ id: string }>();
		await run(
			"UPDATE work_orders SET status = 'done', done_at = ? WHERE id = ?",
			`${today}T15:00:00.000Z`,
			a1?.id,
		);
		expect((await quality.request("POST", `/api/v1/schedule-batches/${batchId}/undo`)).status).toBe(
			403,
		);
		const undo = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${batchId}/undo`),
		);
		expect(undo).toMatchObject({ cancelled: 2, kept: [{ status: "done" }] });
		expect(await orderRow("viejo")).toMatchObject({ status: "scheduled", reason: null });
		const again = await coord.request("POST", `/api/v1/schedule-batches/${batchId}/undo`);
		expect(again.status).toBe(409);
	});

	it("lista los lotes en el alcance de cada usuario", async () => {
		const mine = await json(await coord.request("GET", "/api/v1/schedule-batches?siteId=s1"));
		expect((mine.items as Json[])[0]).toMatchObject({
			source: "monthly",
			undoable: false,
			summary: { month, carriedOver: 1 },
		});
		const other = await json(await coordSantaAna.request("GET", "/api/v1/schedule-batches"));
		expect(other.items).toEqual([]);
		expect((await coordSantaAna.request("GET", `/api/v1/schedule-batches/${batchId}`)).status).toBe(
			403,
		);
	});
});

describe("parámetros de la programación automática (ADR 0033)", () => {
	const save = (client: Client, assetIds: string[], rule: Json, siteId = "s1") =>
		client.request("PUT", "/api/v1/monthly/rules", { siteId, assetIds, rule });
	const assetsNow = async () =>
		((await json(await context(coord))) as unknown as { assets: Json[] }).assets;

	it("sin parámetros usa una visita al mes con la duración del tipo", async () => {
		expect((await assetsNow()).find((a) => a.id === "a1")).toMatchObject({
			included: true,
			everyMonths: 1,
			preferredWeek: null,
			groupName: null,
			minutes: 45,
			typeMinutes: 45,
		});
	});

	it("asocia habitación y equipo, y después cambia solo los campos enviados", async () => {
		const first = await save(coord, ["a1", "e2"], { groupName: "  UCI   norte ", ownMinutes: 70 });
		expect(first.status).toBe(200);
		expect((await save(coord, ["a1"], { included: false, preferredWeekday: 2 })).status).toBe(200);
		const assets = await assetsNow();
		expect(assets.find((a) => a.id === "a1")).toMatchObject({
			included: false,
			preferredWeekday: 2,
			groupName: "UCI norte",
			minutes: 70,
		});
		expect(assets.find((a) => a.id === "e2")).toMatchObject({
			included: true,
			groupName: "UCI norte",
		});
		expect(await auditActions("s1")).toEqual(["schedule_rules.updated", "schedule_rules.updated"]);
		expect((await save(coord, ["a1", "e2"], { groupName: null })).status).toBe(200);
		expect((await assetsNow()).every((a) => a.groupName === null)).toBe(true);
	});

	it("valida rol, sede, activos y valores", async () => {
		expect((await save(quality, ["a1"], { included: true })).status).toBe(403);
		expect((await save(coordSantaAna, ["a1"], { included: true })).status).toBe(403);
		// Un activo de otra sede y un equipo que va dentro de una habitación.
		for (const id of ["a9", "e1"])
			expect((await save(coord, [id], { included: true })).status).toBe(422);
		for (const rule of [{}, { everyMonths: 0 }, { preferredWeek: 5 }, { ownMinutes: 2 }])
			expect((await save(coord, ["a1"], rule)).status).toBe(422);
	});
});

describe("importación de la programación", () => {
	const row = (n: number, over: Json = {}) => ({
		row: n,
		assetCode: "HAB-412",
		date: "2027-05-04",
		kind: "scheduled",
		windowStart: null,
		windowEnd: null,
		priority: 3,
		notes: null,
		...over,
	});
	const post = (path: string, body: Json = {}) => coord.request("POST", `/api/v1${path}`, body);

	it("explica por fila lo que no cuadra con el catálogo", async () => {
		const r = await json(
			await post("/schedule-imports/validate", {
				siteId: "s1",
				rows: [
					row(2, { windowStart: "09:00", windowEnd: "11:00" }),
					row(3, { assetCode: "HAB-999" }),
					row(4, { assetCode: "EQ-0001" }),
					row(5, { assetCode: "HAB-101" }),
				],
			}),
		);
		const rows = r.rows as { errors: string[]; assetName?: string }[];
		expect(rows[0]).toMatchObject({ errors: [], assetName: "Habitación 412" });
		expect(rows.slice(1).map((x) => x.errors[0])).toEqual([
			"El código HAB-999 no existe en el catálogo.",
			"El equipo EQ-0001 está en la habitación HAB-412: se revisa en la orden de esa habitación.",
			"El activo HAB-101 es de la Sede Santa Ana.",
		]);
	});

	it("importa por tramos ocultos, activa y deshace", async () => {
		const batch = await json(
			await post("/schedule-batches", {
				source: "import",
				siteId: "s1",
				expectedOrders: 3,
				expectedChunks: 2,
				fileName: "mayo.xlsx",
			}),
		);
		const path = `/schedule-batches/${String(batch.id)}`;
		const chunk = (index: number, rows: Json[]) => post(`${path}/import-chunks`, { index, rows });
		expect(
			(await chunk(0, [row(2, { notes: "Persianas" }), row(3, { assetCode: "HAB-413" })])).status,
		).toBe(200);
		expect((await post(`${path}/activate`)).status).toBe(409);
		// Repite el activo y el día de una fila ya oculta en el lote.
		expect((await json(await chunk(1, [row(4)]))).code).toBe("import_rows_invalid");
		expect((await chunk(1, [row(4, { date: "2027-05-05" })])).status).toBe(200);
		expect((await chunk(1, [row(4, { date: "2027-05-06" })])).status).toBe(409);
		const hidden = await json(await coord.request("GET", "/api/v1/work-orders?from=2027-05-01"));
		expect(hidden.total).toBe(0);
		expect(await json(await post(`${path}/activate`))).toMatchObject({
			status: "active",
			workOrderCount: 3,
		});
		expect((await json(await post(`${path}/undo`))).cancelled).toBe(3);
	});

	it("descarta un lote en preparación sin borrar", async () => {
		const batch = await json(
			await post("/schedule-batches", {
				source: "import",
				siteId: "s1",
				expectedOrders: 1,
				expectedChunks: 1,
			}),
		);
		const path = `/schedule-batches/${String(batch.id)}`;
		await post(`${path}/import-chunks`, { index: 0, rows: [row(2, { date: "2027-06-01" })] });
		expect((await json(await post(`${path}/discard`))).status).toBe("discarded");
		const count = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM work_orders WHERE batch_id = ? AND status = 'cancelled' AND staged = 1",
		)
			.bind(batch.id)
			.first();
		expect(count).toEqual({ n: 1 });
	});
});

describe("festivos", () => {
	it("calcula el año, aplica los ajustes del Administrador y los usa la propuesta", async () => {
		const off = await json(
			await admin.request("PUT", "/api/v1/holidays/2027-01-11", { kind: "disabled" }),
		);
		const items = off.items as { date: string; disabled: boolean }[];
		expect(items.find((h) => h.date === "2027-01-11")?.disabled).toBe(true);
		const dates = async () =>
			((await json(await context(coord, "2027-01"))).holidays as { date: string }[]).map(
				(h) => h.date,
			);
		expect(await dates()).toEqual(["2027-01-01"]);
		expect(
			(await coord.request("PUT", "/api/v1/holidays/2027-01-12", { kind: "disabled" })).status,
		).toBe(403);
		expect((await admin.request("DELETE", "/api/v1/holidays/2027-01-11")).status).toBe(204);
		expect(await dates()).toEqual(["2027-01-01", "2027-01-11"]);
		expect(monthRange("2027-01").to).toBe("2027-01-31");
		expect(await auditActions("2027-01-11")).toEqual(["holiday.disabled", "holiday.reset"]);
	});
});

describe("máximo de 10 horas por día (ADR 0044)", () => {
	const far = "2028-03";
	const at = (n: number) => `${far}-${String(n).padStart(2, "0")}`;

	it("no deja pasar el tope al confirmar, crear, mover, mover en bloque ni importar", async () => {
		// 400 + 45 min caben; 400 + 300 no.
		for (const [id, minutes] of [
			["a1", 400],
			["a2", 300],
		] as const)
			expect(
				(
					await coord.request("PUT", "/api/v1/monthly/rules", {
						siteId: "s1",
						assetIds: [id],
						rule: { ownMinutes: minutes },
					})
				).status,
			).toBe(200);
		const both = await confirm(
			coord,
			[
				{ assetId: "a1", date: at(6) },
				{ assetId: "a2", date: at(6) },
			],
			{ month: far },
		);
		expect(await json(both)).toMatchObject({ code: "day_limit" });
		const ok = await confirm(
			coord,
			[
				{ assetId: "a1", date: at(6) },
				{ assetId: "a2", date: at(7) },
			],
			{ month: far },
		);
		expect(ok.status).toBe(201);
		const order = await env.DB.prepare(
			"SELECT id FROM work_orders WHERE asset_id = 'a2' AND scheduled_date = ? AND status = 'scheduled'",
		)
			.bind(at(7))
			.first<{ id: string }>();
		const id = String(order?.id);
		const move = (date: string) =>
			coord.request("PATCH", `/api/v1/work-orders/${id}`, { scheduledDate: date });
		expect((await move(at(6))).status).toBe(422);
		expect((await move(at(8))).status).toBe(200);
		expect((await move(at(7))).status).toBe(200);
		const bulk = await json(
			await coord.request("POST", "/api/v1/work-orders/bulk", {
				ids: [id],
				action: "move",
				days: -1,
			}),
		);
		expect(bulk).toMatchObject({ applied: 0 });
		const create = (kind: string) =>
			coord.request("POST", "/api/v1/work-orders", {
				assetId: "a2",
				kind,
				priority: 3,
				scheduledDate: at(6),
			});
		expect((await create("scheduled")).status).toBe(422);
		const row = {
			row: 2,
			assetCode: "HAB-413",
			date: at(6),
			kind: "scheduled",
			windowStart: null,
			windowEnd: null,
			priority: 3,
			notes: null,
		};
		const imported = await json(
			await coord.request("POST", "/api/v1/schedule-imports/validate", {
				siteId: "s1",
				rows: [row],
			}),
		);
		expect((imported.rows as { errors: string[] }[])[0]?.errors[0]).toContain("el máximo es 10 h");
		// Lo urgente no espera por el tope.
		expect((await create("outbreak")).status).toBe(201);
	});
});
