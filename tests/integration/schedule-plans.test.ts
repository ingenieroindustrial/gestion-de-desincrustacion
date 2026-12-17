import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { buildPlan, type PlanContext, type PlanRules } from "../../src/shared/index.ts";
import { auditActions, Client, createUser } from "./helpers.ts";

const coord = new Client();
const coordSantaAna = new Client();
const quality = new Client();
const admin = new Client();

type Json = Record<string, unknown>;
const json = async (r: Response) => (await r.json()) as Json;

beforeAll(async () => {
	await createUser({ username: "coord.sp", password: "Coord-Clave-1", roles: ["coordinator"] });
	await createUser({ username: "calidad.sp", password: "Calidad-Clave-1", roles: ["quality"] });
	await createUser({ username: "admin.sp", password: "Admin-Clave-1", roles: ["admin"] });
	const ssId = await createUser({ username: "coord.ss.sp", password: "Coord-Clave-1", roles: [] });
	const sql = [
		"INSERT INTO sites (id, name) VALUES ('sp-sk', 'Sede Kennedy'), ('sp-ss', 'Sede Santa Ana')",
		"INSERT INTO floors (id, site_id, name, level) VALUES ('sp-fk', 'sp-sk', 'Piso 1', 1)",
		`INSERT INTO units (id, floor_id, name, risk_level, window_start, window_end, skip_sundays, skip_holidays) VALUES
			('sp-uci', 'sp-fk', 'UCI', 'critical', '07:00', '19:00', 0, 0),
			('sp-hos', 'sp-fk', 'Hospitalización', 'semicritical', '08:00', '18:00', 1, 1)`,
		"INSERT INTO asset_types (id, class, name, standard_minutes, suggested_frequency_days) VALUES ('sp-tr', 'room', 'Habitación', 60, 30), ('sp-te', 'equipment', 'Monitor', 15, NULL)",
		`INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token) VALUES
			('sp-r1', 'room', 'sp-tr', 'sp-hos', 'SP-H1', 'Hab 1', 'spq1'),
			('sp-r2', 'room', 'sp-tr', 'sp-hos', 'SP-H2', 'Hab 2', 'spq2'),
			('sp-r3', 'room', 'sp-tr', 'sp-uci', 'SP-U1', 'Cubículo 1', 'spq3')`,
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token, room_id) VALUES ('sp-e1', 'equipment', 'sp-te', 'sp-hos', 'SP-E1', 'Monitor', 'spq4', 'sp-r1')",
		"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token, status) VALUES ('sp-r4', 'room', 'sp-tr', 'sp-hos', 'SP-H4', 'Hab 4', 'spq5', 'out_of_service')",
		`INSERT INTO frequency_rules (id, asset_type_id, unit_id, every_days, version, effective_from) VALUES
			('sp-f1', 'sp-tr', '', 30, 1, '2026-01-01'), ('sp-f2', 'sp-tr', 'sp-uci', 7, 1, '2026-01-01'),
			('sp-f3', 'sp-tr', 'sp-uci', 14, 2, '2026-06-01')`,
		"INSERT INTO crews (id, name, site_id, shift, capacity_minutes, work_days) VALUES ('sp-c1', 'Día', 'sp-sk', 'Día', 600, '1,2,3,4,5,6'), ('sp-c2', 'Noche', 'sp-sk', 'Noche', 600, '1,2,3,4,5,6,7')",
		"INSERT INTO sequences (name, value) VALUES ('work_order:2027', 100)",
		"INSERT INTO holidays (date, name, kind) VALUES ('2027-02-15', 'Aniversario', 'added')",
		`INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('sp-ur', '${ssId}', 'role-coordinator', 'sp-ss')`,
	];
	for (const s of sql) await env.DB.prepare(s).run();
	await coord.login("coord.sp", "Coord-Clave-1");
	await quality.login("calidad.sp", "Calidad-Clave-1");
	await admin.login("admin.sp", "Admin-Clave-1");
	await coordSantaAna.login("coord.ss.sp", "Coord-Clave-1");
});

const planBody = {
	name: "Kennedy enero y febrero",
	siteId: "sp-sk",
	selection: { classes: ["room", "equipment"] },
	recurrence: { kind: "rules" },
	startsOn: "2027-01-04",
	endsOn: "2027-02-28",
};

describe("planes masivos", () => {
	let planId: string;
	let batchId: string;
	let preview: ReturnType<typeof buildPlan>;

	it("valida el plan y el alcance por sede", async () => {
		const bad = await json(
			await coord.request("POST", "/api/v1/schedule-plans", { ...planBody, endsOn: "2026-12-01" }),
		);
		expect(bad.code).toBe("validation_failed");
		const empty = await coord.request("POST", "/api/v1/schedule-plans", {
			...planBody,
			selection: {},
		});
		expect(empty.status).toBe(422);
		expect((await coordSantaAna.request("POST", "/api/v1/schedule-plans", planBody)).status).toBe(
			403,
		);
		expect((await quality.request("POST", "/api/v1/schedule-plans", planBody)).status).toBe(403);
	});

	it("guarda la regla como RRULE y entrega el contexto de la previsualización", async () => {
		const r = await coord.request("POST", "/api/v1/schedule-plans", planBody);
		expect(r.status).toBe(201);
		const plan = await json(r);
		expect(plan.rrule).toBe("FREQ=DAILY;X-SOURCE=FREQUENCY_RULES");
		planId = plan.id as string;
		expect(await auditActions(planId)).toEqual(["schedule_plan.created"]);

		const ctx = await json(await coord.request("GET", `/api/v1/schedule-plans/${planId}/context`));
		const context = ctx.context as PlanContext & { inRoomExcluded: number };
		// El equipo ubicado en la habitación se revisa en la OD de la habitación (ADR 0018).
		expect(context.assets.map((a) => a.id).sort()).toEqual(["sp-r1", "sp-r2", "sp-r3", "sp-r4"]);
		expect(context.inRoomExcluded).toBe(1);
		// La UCI usa la versión vigente de su regla (14 días); el resto, la general.
		expect(context.assets.find((a) => a.id === "sp-r3")?.everyDays).toBe(14);
		expect(context.assets.find((a) => a.id === "sp-r1")?.everyDays).toBe(30);
		expect(context.holidays).toContain("2027-01-11");
		expect(context.holidays).toContain("2027-02-15");
		expect(ctx.maxBatchWriteShare).toBe(0.5);

		const p = ctx.plan as PlanRules;
		preview = buildPlan(p, context);
		expect(preview.conflicts).toEqual([
			{ assetId: "sp-r4", assetCode: "SP-H4", date: null, kind: "out_of_service" },
		]);
		expect(preview.orders.length).toBeGreaterThan(5);
	});

	it("bloquea un lote que pasa la parte permitida del cupo diario", async () => {
		const r = await json(
			await coord.request("POST", "/api/v1/schedule-batches", { planId, expectedOrders: 6000 }),
		);
		expect(r.code).toBe("batch_write_limit");
	});

	it("recibe los tramos ocultos y solo los muestra al activar", async () => {
		const created = await json(
			await coord.request("POST", "/api/v1/schedule-batches", {
				planId,
				expectedOrders: preview.orders.length,
			}),
		);
		batchId = created.id as string;
		expect(created).toMatchObject({ status: "staging", expectedChunks: 2, receivedChunks: 0 });

		const jan = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${batchId}/chunks`, {
				month: "2027-01",
			}),
		);
		expect(jan).toMatchObject({ month: "2027-01", receivedChunks: 1, expectedChunks: 2 });
		const again = await coord.request("POST", `/api/v1/schedule-batches/${batchId}/chunks`, {
			month: "2027-01",
		});
		expect(again.status).toBe(409);
		const outside = await coord.request("POST", `/api/v1/schedule-batches/${batchId}/chunks`, {
			month: "2027-05",
		});
		expect(outside.status).toBe(422);
		const early = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${batchId}/activate`),
		);
		expect(early.code).toBe("batch_incomplete");

		// En preparación, ninguna consulta operativa ve las OD (ADR 0019).
		const hidden = await json(await coord.request("GET", "/api/v1/work-orders?siteId=sp-sk"));
		expect(hidden.total).toBe(0);

		await coord.request("POST", `/api/v1/schedule-batches/${batchId}/chunks`, { month: "2027-02" });
		const active = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${batchId}/activate`),
		);
		expect(active).toMatchObject({
			status: "active",
			workOrderCount: preview.orders.length,
			undoable: true,
		});
		const visible = await json(await coord.request("GET", "/api/v1/work-orders?siteId=sp-sk"));
		expect(visible.total).toBe(preview.orders.length);
		expect(await auditActions(batchId)).toEqual([
			"schedule_batch.created",
			"schedule_batch.activated",
		]);
	});

	it("el servidor genera lo mismo que la previsualización", async () => {
		const { results } = await env.DB.prepare(
			`SELECT asset_id AS assetId, scheduled_date AS date, crew_id AS crewId, status, code, window_start AS ws
			FROM work_orders WHERE batch_id = ? ORDER BY code`,
		)
			.bind(batchId)
			.all<{
				assetId: string;
				date: string;
				crewId: string | null;
				status: string;
				code: string;
				ws: string;
			}>();
		const key = (o: { assetId: string; date: string; crewId: string | null }) =>
			`${o.assetId}|${o.date}|${o.crewId}`;
		expect(results.map(key).sort()).toEqual(preview.orders.map(key).sort());
		expect(results.every((r) => r.status === "assigned")).toBe(true);
		expect(results[0]?.code).toBe("DES-2027-000101");
		// Hospitalización no programa domingos ni festivos; su ventana empieza a las 08:00 de Bogotá.
		const hos = results.filter((r) => r.assetId === "sp-r1");
		expect(hos.every((r) => !["2027-01-10", "2027-01-11", "2027-02-15"].includes(r.date))).toBe(
			true,
		);
		expect(hos[0]?.ws.slice(11, 16)).toBe("13:00");
	});

	it("un segundo plan marca como conflicto lo que ya está programado", async () => {
		const plan = await json(
			await coord.request("POST", "/api/v1/schedule-plans", { ...planBody, name: "Repetido" }),
		);
		const ctx = await json(
			await coord.request("GET", `/api/v1/schedule-plans/${String(plan.id)}/context`),
		);
		const again = buildPlan(ctx.plan as PlanRules, ctx.context as PlanContext);
		expect(again.conflicts.filter((c) => c.kind === "already_scheduled")).toHaveLength(
			preview.orders.length,
		);
		expect(again.orders).toHaveLength(0);
	});

	it("muestra la carga por día y cuadrilla", async () => {
		const r = await json(
			await quality.request(
				"GET",
				"/api/v1/schedule/load?siteId=sp-sk&from=2027-01-01&to=2027-01-31",
			),
		);
		const items = r.items as { minutes: number; orders: number }[];
		expect(items.reduce((s, i) => s + i.orders, 0)).toBe(
			preview.orders.filter((o) => o.date < "2027-02-01").length,
		);
		expect((r.crews as unknown[]).length).toBe(2);
		const tooLong = await quality.request(
			"GET",
			"/api/v1/schedule/load?siteId=sp-sk&from=2027-01-01&to=2027-06-30",
		);
		expect(tooLong.status).toBe(422);
		expect((await coordSantaAna.request("GET", "/api/v1/schedule/load?siteId=sp-sk")).status).toBe(
			403,
		);
	});

	it("entrega las órdenes del calendario por rango, sede y cuadrilla", async () => {
		const r = await json(
			await quality.request(
				"GET",
				"/api/v1/schedule/calendar?siteId=sp-sk&from=2026-12-28&to=2027-01-31",
			),
		);
		const items = r.items as {
			scheduledDate: string;
			minutes: number;
			crewId: string | null;
		}[];
		expect(items).toHaveLength(preview.orders.filter((o) => o.date < "2027-02-01").length);
		expect(items.every((i) => i.minutes === 60 || i.minutes === 15)).toBe(true);
		expect(r.truncated).toBe(false);
		expect((r.crews as unknown[]).length).toBe(2);
		const sorted = items.map((i) => i.scheduledDate);
		expect(sorted).toEqual([...sorted].sort());
		const day = await json(
			await quality.request(
				"GET",
				"/api/v1/schedule/calendar?siteId=sp-sk&from=2026-12-28&to=2027-01-31&crewId=sp-c1",
			),
		);
		expect((day.items as { crewId: string }[]).every((i) => i.crewId === "sp-c1")).toBe(true);
		const none = await json(
			await quality.request(
				"GET",
				"/api/v1/schedule/calendar?siteId=sp-sk&from=2026-12-28&to=2027-01-31&crewId=none",
			),
		);
		expect(none.items).toEqual([]);
		const tooLong = await quality.request(
			"GET",
			"/api/v1/schedule/calendar?siteId=sp-sk&from=2027-01-01&to=2027-02-12",
		);
		expect(tooLong.status).toBe(422);
		expect((await quality.request("GET", "/api/v1/schedule/calendar")).status).toBe(422);
		expect(
			(await coordSantaAna.request("GET", "/api/v1/schedule/calendar?siteId=sp-sk")).status,
		).toBe(403);
	});

	it("deshace el lote sin borrar y conserva lo que ya empezó (ADR 0020)", async () => {
		const first = await env.DB.prepare(
			"SELECT id, code FROM work_orders WHERE batch_id = ? ORDER BY code LIMIT 1",
		)
			.bind(batchId)
			.first<{ id: string; code: string }>();
		await env.DB.prepare("UPDATE work_orders SET status = 'in_progress' WHERE id = ?")
			.bind(first?.id)
			.run();
		const r = await json(await coord.request("POST", `/api/v1/schedule-batches/${batchId}/undo`));
		expect(r.cancelled).toBe(preview.orders.length - 1);
		expect(r.kept).toEqual([{ code: first?.code, status: "in_progress" }]);
		expect(r.batch).toMatchObject({
			status: "undone",
			undoable: false,
			undoneByName: "Persona coord.sp",
		});
		const counts = await env.DB.prepare(
			"SELECT COUNT(*) AS n, SUM(cancel_reason = 'batch_undone') AS undone FROM work_orders WHERE batch_id = ?",
		)
			.bind(batchId)
			.first<{ n: number; undone: number }>();
		expect(counts).toEqual({ n: preview.orders.length, undone: preview.orders.length - 1 });
		const twice = await coord.request("POST", `/api/v1/schedule-batches/${batchId}/undo`);
		expect(twice.status).toBe(409);
		expect(await auditActions(batchId)).toContain("schedule_batch.undone");
	});

	it("descarta un lote en preparación sin mostrar sus OD", async () => {
		const plan = await json(
			await coord.request("POST", "/api/v1/schedule-plans", {
				...planBody,
				name: "Descartado",
				recurrence: { kind: "weekly", weekdays: [3], everyWeeks: 1 },
				startsOn: "2027-03-01",
				endsOn: "2027-03-31",
			}),
		);
		const b = await json(
			await coord.request("POST", "/api/v1/schedule-batches", {
				planId: plan.id,
				expectedOrders: 20,
			}),
		);
		await coord.request("POST", `/api/v1/schedule-batches/${String(b.id)}/chunks`, {
			month: "2027-03",
		});
		const discarded = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${String(b.id)}/discard`),
		);
		expect(discarded.status).toBe("discarded");
		const row = await env.DB.prepare(
			"SELECT COUNT(*) AS n, SUM(status = 'cancelled' AND staged = 1) AS hidden FROM work_orders WHERE batch_id = ?",
		)
			.bind(b.id)
			.first<{ n: number; hidden: number }>();
		expect(row?.n).toBeGreaterThan(0);
		expect(row?.hidden).toBe(row?.n);
		const late = await coord.request("POST", `/api/v1/schedule-batches/${String(b.id)}/chunks`, {
			month: "2027-03",
		});
		expect(late.status).toBe(409);
	});

	it("deshace una acción masiva y rechaza deshacer una cancelación", async () => {
		const od = await json(
			await coord.request("POST", "/api/v1/work-orders", {
				assetId: "sp-r2",
				scheduledDate: "2027-04-06",
				kind: "scheduled",
			}),
		);
		const moved = await json(
			await coord.request("POST", "/api/v1/work-orders/bulk", {
				ids: [od.id],
				action: "move",
				days: 2,
			}),
		);
		const undo = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${String(moved.batchId)}/undo`),
		);
		expect(undo).toMatchObject({ restored: 1, kept: [] });
		const row = await env.DB.prepare("SELECT scheduled_date AS d FROM work_orders WHERE id = ?")
			.bind(od.id)
			.first<{ d: string }>();
		expect(row?.d).toBe("2027-04-06");

		const cancelled = await json(
			await coord.request("POST", "/api/v1/work-orders/bulk", {
				ids: [od.id],
				action: "cancel",
				reason: "Cierre del servicio",
			}),
		);
		const list = await json(await coord.request("GET", "/api/v1/schedule-batches?siteId=sp-sk"));
		const item = (list.items as Json[]).find((b) => b.id === cancelled.batchId);
		expect(item).toMatchObject({ source: "bulk_edit", undoable: false });
		expect(item?.summary).not.toHaveProperty("previous");
		const r = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${String(cancelled.batchId)}/undo`),
		);
		expect(r.code).toBe("batch_not_undoable");
	});

	it("lista los lotes solo en el alcance de cada usuario", async () => {
		const mine = await json(await coord.request("GET", "/api/v1/schedule-batches"));
		expect((mine.items as unknown[]).length).toBeGreaterThanOrEqual(4);
		const other = await json(await coordSantaAna.request("GET", "/api/v1/schedule-batches"));
		expect(other.items).toEqual([]);
		expect((await coordSantaAna.request("GET", `/api/v1/schedule-batches/${batchId}`)).status).toBe(
			403,
		);
	});
});

describe("importación de la programación", () => {
	const row = (n: number, over: Json = {}) => ({
		row: n,
		assetCode: "SP-H2",
		date: "2027-05-04",
		kind: "scheduled",
		windowStart: null,
		windowEnd: null,
		priority: 3,
		crew: null,
		notes: null,
		...over,
	});

	it("explica por fila lo que no cuadra con el catálogo", async () => {
		await env.DB.prepare(
			"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token) SELECT 'sp-x1', 'room', 'sp-tr', 'sp-hos', 'SP-X1', 'Otra', 'spq9'",
		).run();
		await env.DB.prepare(
			"INSERT INTO floors (id, site_id, name, level) VALUES ('sp-fs', 'sp-ss', 'Piso 1', 1)",
		).run();
		await env.DB.prepare(
			"INSERT INTO units (id, floor_id, name, risk_level) VALUES ('sp-us', 'sp-fs', 'Urgencias SA', 'critical')",
		).run();
		await env.DB.prepare(
			"INSERT INTO assets (id, class, asset_type_id, unit_id, code, name, qr_token) VALUES ('sp-s1', 'room', 'sp-tr', 'sp-us', 'SP-S1', 'Santa Ana', 'spq10')",
		).run();
		const r = await json(
			await coord.request("POST", "/api/v1/schedule-imports/validate", {
				siteId: "sp-sk",
				rows: [
					row(2, { crew: "día", windowStart: "09:00", windowEnd: "11:00" }),
					row(3, { assetCode: "HAB-312" }),
					row(4, { assetCode: "SP-E1" }),
					row(5, { assetCode: "SP-H4" }),
					row(6, { assetCode: "SP-S1" }),
					row(7, { crew: "Fantasma" }),
				],
			}),
		);
		const rows = r.rows as {
			row: number;
			errors: string[];
			assetName?: string;
			crewName?: string;
		}[];
		expect(rows[0]).toMatchObject({ errors: [], assetName: "Hab 2", crewName: "Día" });
		expect(rows.slice(1).map((x) => x.errors[0])).toEqual([
			"El código HAB-312 no existe en el catálogo.",
			"El equipo SP-E1 está en la habitación SP-H1: se revisa en la orden de esa habitación.",
			"El activo SP-H4 está fuera de servicio o de baja.",
			"El activo SP-S1 es de la Sede Santa Ana.",
			"La cuadrilla «Fantasma» no existe en la sede o está archivada.",
		]);
		expect(
			(
				await coordSantaAna.request("POST", "/api/v1/schedule-imports/validate", {
					siteId: "sp-sk",
					rows: [row(2)],
				})
			).status,
		).toBe(403);
	});

	it("importa por tramos ocultos, activa y deshace como un plan", async () => {
		const batch = await json(
			await coord.request("POST", "/api/v1/schedule-batches", {
				source: "import",
				siteId: "sp-sk",
				expectedOrders: 3,
				expectedChunks: 2,
				fileName: "mayo.xlsx",
			}),
		);
		expect(batch).toMatchObject({ source: "import", status: "staging", expectedChunks: 2 });
		const first = await coord.request(
			"POST",
			`/api/v1/schedule-batches/${String(batch.id)}/import-chunks`,
			{
				index: 0,
				rows: [
					row(2, {
						crew: "Día",
						windowStart: "09:00",
						windowEnd: "11:00",
						notes: "Revisar persianas",
					}),
					row(3, { assetCode: "SP-X1", kind: "terminal", priority: 1 }),
				],
			},
		);
		expect(first.status).toBe(200);
		// El tramo 2 repite el activo y el día de una fila del tramo 1, ya oculta en el lote.
		const dup = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${String(batch.id)}/import-chunks`, {
				index: 1,
				rows: [row(4)],
			}),
		);
		expect(dup.code).toBe("import_rows_invalid");
		expect((dup.rows as { errors: string[] }[])[0]?.errors[0]).toMatch(
			/ya tiene la orden DES-2027-/,
		);
		const ok = await coord.request(
			"POST",
			`/api/v1/schedule-batches/${String(batch.id)}/import-chunks`,
			{
				index: 1,
				rows: [row(4, { date: "2027-05-05" })],
			},
		);
		expect(ok.status).toBe(200);
		const again = await coord.request(
			"POST",
			`/api/v1/schedule-batches/${String(batch.id)}/import-chunks`,
			{ index: 1, rows: [row(4, { date: "2027-05-06" })] },
		);
		expect(again.status).toBe(409);
		const active = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${String(batch.id)}/activate`),
		);
		expect(active).toMatchObject({ status: "active", workOrderCount: 3 });
		const { results } = await env.DB.prepare(
			"SELECT kind, priority, status, notes, window_start AS ws, staged FROM work_orders WHERE batch_id = ? ORDER BY code",
		)
			.bind(batch.id)
			.all<{
				kind: string;
				priority: number;
				status: string;
				notes: string | null;
				ws: string;
				staged: number;
			}>();
		expect(results[0]).toMatchObject({
			kind: "scheduled",
			status: "assigned",
			notes: "Revisar persianas",
			ws: "2027-05-04T14:00:00.000Z",
			staged: 0,
		});
		expect(results[1]).toMatchObject({ kind: "terminal", priority: 1, status: "scheduled" });
		const undo = await json(
			await coord.request("POST", `/api/v1/schedule-batches/${String(batch.id)}/undo`),
		);
		expect(undo.cancelled).toBe(3);
	});

	it("no recibe tramos de importación en un lote de plan", async () => {
		const plan = await json(
			await coord.request("POST", "/api/v1/schedule-plans", {
				...planBody,
				name: "Plan junio",
				startsOn: "2027-06-01",
				endsOn: "2027-06-30",
			}),
		);
		const b = await json(
			await coord.request("POST", "/api/v1/schedule-batches", {
				planId: plan.id,
				expectedOrders: 10,
			}),
		);
		const r = await coord.request(
			"POST",
			`/api/v1/schedule-batches/${String(b.id)}/import-chunks`,
			{ index: 0, rows: [row(2)] },
		);
		expect(r.status).toBe(409);
	});
});

describe("festivos", () => {
	it("calcula el año y aplica los ajustes del Administrador", async () => {
		const r = await json(await quality.request("GET", "/api/v1/holidays?year=2027"));
		const items = r.items as { date: string; source: string; disabled: boolean }[];
		expect(items.find((h) => h.date === "2027-02-15")?.source).toBe("added");
		expect(
			(await coord.request("PUT", "/api/v1/holidays/2027-01-11", { kind: "disabled" })).status,
		).toBe(403);
		const off = await json(
			await admin.request("PUT", "/api/v1/holidays/2027-01-11", { kind: "disabled" }),
		);
		expect((off.items as typeof items).find((h) => h.date === "2027-01-11")?.disabled).toBe(true);
		const noName = await admin.request("PUT", "/api/v1/holidays/2027-03-03", { kind: "added" });
		expect(noName.status).toBe(422);
		expect((await admin.request("DELETE", "/api/v1/holidays/2027-01-11")).status).toBe(204);
		expect((await admin.request("DELETE", "/api/v1/holidays/2027-01-11")).status).toBe(404);
		expect(await auditActions("2027-01-11")).toEqual(["holiday.disabled", "holiday.reset"]);
		expect((await quality.request("GET", "/api/v1/holidays?year=1900")).status).toBe(422);
	});
});
