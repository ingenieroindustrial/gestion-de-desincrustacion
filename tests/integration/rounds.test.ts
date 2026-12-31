import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addDays, canonicalJson, sha256Hex } from "../../src/shared/index.ts";
import { type RoundContent, roundHashInput } from "../../src/shared/round/schemas.ts";
import { createOrder, one, orderRow, roundBody, run, seedCatalog, today } from "./fixtures.ts";
import { auditActions, Client, createUser } from "./helpers.ts";

const bio = new Client();
const bioSantaAna = new Client();
const management = new Client();

type Json = Record<string, unknown>;
const json = async (r: Response) => (await r.json()) as Json;

const SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120" fill="none"><path d="M1 1L9 9"/></svg>';

beforeAll(async () => {
	await seedCatalog();
	await createUser({ username: "bio.r", password: "Biomedica-Clave-1", roles: ["biomedical"] });
	await createUser({ username: "ger.r", password: "Gerencia-Clave-1", roles: ["management"] });
	const ss = await createUser({ username: "bio.ss", password: "Biomedica-Clave-1", roles: [] });
	await run(
		"INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('ur-ss', ?, 'role-biomedical', 's2')",
		ss,
	);
	await bio.login("bio.r", "Biomedica-Clave-1");
	await bioSantaAna.login("bio.ss", "Biomedica-Clave-1");
	await management.login("ger.r", "Gerencia-Clave-1");
	await createOrder("w1");
	await createOrder("w2", { asset: "a2" });
	await createOrder("w3", { asset: "e2", date: addDays(today, -40) });
	await createOrder("w4", { asset: "e2" });
	await createOrder("wx", { asset: "e2", status: "cancelled", date: addDays(today, -80) });
});

const save = (id: string, patch: Json = {}, headers?: Record<string, string>) =>
	bio.request("POST", `/api/v1/rounds/${id}`, roundBody(patch), headers ? { headers } : {});

async function sign(id: string, code: string, role: string, patch: Json = {}) {
	const detail = (await json(await bio.request("GET", `/api/v1/rounds/${id}`))) as unknown as {
		round: RoundContent;
	};
	return bio.request("POST", `/api/v1/rounds/${id}/signatures`, {
		role,
		fullName: "Andrés Castro",
		jobTitle: "Biomédico",
		signatureSvg: SVG,
		contentSha256: await sha256Hex(canonicalJson(roundHashInput(code, detail.round))),
		accepted: true,
		signedAt: new Date().toISOString(),
		...patch,
	});
}

describe("llenar la ronda (ADR 0029)", () => {
	it("sugiere los equipos de la habitación y las superficies de la plantilla", async () => {
		const detail = await json(await bio.request("GET", "/api/v1/rounds/w1"));
		expect(detail).toMatchObject({
			round: null,
			rluLimit: 50,
			suggestions: {
				equipment: [{ name: "Monitor de signos vitales", serial: "EQ-0001" }],
				surfaces: ["Baranda de cama", "Manija de puerta"],
			},
			order: { unitName: "Hospitalización", siteName: "Sede Kennedy" },
		});
	});

	it("guarda, vuelve a guardar completo y puede marcar la orden como realizada", async () => {
		const first = await save("w1");
		expect(first.status).toBe(200);
		expect(await json(first)).toMatchObject({ status: "scheduled" });
		const again = await save("w1", { markDone: true, equipment: [], otherNotes: "Falta persiana" });
		expect(await json(again)).toMatchObject({ status: "done" });
		expect(await orderRow("w1")).toMatchObject({ status: "done", doneBy: "user-bio.r" });
		const detail = await json(await management.request("GET", "/api/v1/rounds/w1"));
		expect(detail.round).toMatchObject({
			otherNotes: "Falta persiana",
			equipment: [],
			batteryConnected: true,
			filledBy: "Persona bio.r",
		});
		expect((detail.round as { readings: unknown[] }).readings).toHaveLength(2);
		expect(await auditActions("w1")).toEqual(["round.saved", "round.saved"]);
	});

	it("no pisa una versión más reciente ni acepta un reloj adelantado", async () => {
		const old = await save("w1", { capturedAt: "2020-01-01T00:00:00.000Z" });
		expect(old.status).toBe(409);
		expect((await json(old)).code).toBe("round_newer");
		const future = new Date(Date.now() + 3_600_000).toISOString();
		expect((await json(await save("w1", { capturedAt: future }))).code).toBe("future_capture");
	});

	it("un reintento sin conexión con la misma clave no repite el guardado", async () => {
		const headers = { "idempotency-key": "ronda-w2-intento-1" };
		const body = roundBody();
		const send = () => bio.request("POST", "/api/v1/rounds/w2", body, { headers });
		const a = await json(await send());
		const replay = await send();
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect(await json(replay)).toEqual(a);
		expect(await auditActions("w2")).toEqual(["round.saved"]);
	});

	it("respeta el rol, la sede y las órdenes canceladas", async () => {
		expect((await management.request("POST", "/api/v1/rounds/w1", roundBody())).status).toBe(403);
		expect((await bioSantaAna.request("POST", "/api/v1/rounds/w1", roundBody())).status).toBe(403);
		expect((await bioSantaAna.request("GET", "/api/v1/rounds/w1")).status).toBe(403);
		expect((await save("wx")).status).toBe(409);
		expect((await bio.request("GET", "/api/v1/rounds/nada")).status).toBe(404);
		expect((await save("w1", { specificLocation: "x".repeat(121) })).status).toBe(422);
	});

	it("solo ofrece equipos de la sede realizados el mismo día", async () => {
		await createOrder("eq-hoy", { asset: "e2", status: "done", date: addDays(today, -10) });
		await run("UPDATE work_orders SET done_at = ? WHERE id = 'eq-hoy'", `${today}T15:00:00.000Z`);
		const list = async (id: string, date: string) =>
			(await json(await bio.request("GET", `/api/v1/rounds/${id}/equipment?date=${date}`))).items;
		const asset = await one<{ code: string }>("SELECT code FROM assets WHERE id = 'e2'");
		expect(await list("w1", today)).toEqual([expect.objectContaining({ code: asset?.code })]);
		expect(await list("w1", addDays(today, -1))).toEqual([]);
		// El propio equipo de la visita ya está en su ronda.
		expect(await list("w4", today)).toEqual([]);
		expect((await bio.request("GET", "/api/v1/rounds/w1/equipment")).status).toBe(422);
		const other = await bioSantaAna.request("GET", `/api/v1/rounds/w1/equipment?date=${today}`);
		expect(other.status).toBe(403);
		await run("UPDATE work_orders SET status = 'cancelled' WHERE id = 'eq-hoy'");
	});

	it("la visita siguiente empieza con sus equipos del catálogo y las superficies de la anterior", async () => {
		expect((await save("w3", { specificLocation: "" })).status).toBe(200);
		const detail = await json(await bio.request("GET", "/api/v1/rounds/w4"));
		expect(detail.suggestions).toMatchObject({
			equipment: [{ name: "Monitor de transporte", serial: "EQ-0002" }],
			surfaces: ["Baranda de cama", "Manija de puerta"],
		});
	});
});

describe("firmas y cierra", () => {
	it("no se firma una ronda sin guardar o incompleta", async () => {
		const missing = await bio.request("POST", "/api/v1/rounds/w4/signatures", {
			role: "delivered",
			fullName: "Andrés Castro",
			signatureSvg: SVG,
			contentSha256: "0".repeat(64),
			accepted: true,
			signedAt: new Date().toISOString(),
		});
		expect((await json(missing)).code).toBe("round_missing");
		await save("w1", { endTime: null });
		const gap = await json(await sign("w1", "DES-T-w1", "delivered"));
		expect(gap).toMatchObject({ code: "round_incomplete", detail: "Falta la hora final." });
		await save("w1");
	});

	it("rechaza la firma si el contenido no es el que la persona vio", async () => {
		const r = await sign("w1", "DES-T-w1", "delivered", { contentSha256: "a".repeat(64) });
		expect((await json(r)).code).toBe("round_changed");
	});

	it("con la primera firma la ronda queda bloqueada hasta quitar las firmas con motivo", async () => {
		const r = await sign("w1", "DES-T-w1", "delivered");
		expect(r.status).toBe(201);
		expect(await json(r)).toEqual({ role: "delivered", status: "done" });
		expect((await json(await sign("w1", "DES-T-w1", "delivered"))).code).toBe("already_signed");
		expect((await json(await save("w1"))).code).toBe("round_signed");
		const pending = await bio.request("POST", "/api/v1/work-orders/w1/pending");
		expect((await json(pending)).code).toBe("round_signed");

		const clear = (reason: string) =>
			bio.request("POST", "/api/v1/rounds/w1/signatures/clear", { reason });
		expect((await clear("")).status).toBe(422);
		expect((await clear("La serie quedó mal escrita")).status).toBe(200);
		expect((await save("w1")).status).toBe(200);
		// Las firmas anuladas se conservan.
		expect(
			await one("SELECT COUNT(*) AS n FROM round_signatures WHERE voided_at IS NOT NULL"),
		).toEqual({ n: 1 });
	});

	it("cierra con entrega y recibido; «Revisado por» también se firma digitalmente, aun después", async () => {
		await sign("w1", "DES-T-w1", "delivered");
		const received = await json(await sign("w1", "DES-T-w1", "received"));
		expect(received).toEqual({ role: "received", status: "closed" });
		expect((await save("w1")).status).toBe(409);
		expect(
			(await bio.request("POST", "/api/v1/rounds/w1/signatures/clear", { reason: "Corregir" }))
				.status,
		).toBe(409);
		// Con dos firmas queda por revisar; solo pasa a firmada con la tercera (ADR 0050).
		const inState = async (round: string) =>
			(
				(await json(await bio.request("GET", `/api/v1/work-orders?round=${round}`))).items as Json[]
			).map((o) => [o.id, o.round, o.status]);
		const unreviewed = async () =>
			(
				(await json(await bio.request("GET", "/api/v1/work-orders/summary"))).counts as Record<
					string,
					number
				>
			).unreviewed;
		expect(await inState("review")).toEqual([["w1", "review", "closed"]]);
		expect(await inState("signed")).toEqual([]);
		expect(await unreviewed()).toBe(1);
		await run(
			"INSERT INTO signers (id, full_name, signature_svg, can_review) VALUES ('rev', 'María Torres', ?, 1)",
			SVG,
		);
		const reviewed = await sign("w1", "DES-T-w1", "reviewed", { signerId: "rev" });
		expect(await inState("review")).toEqual([]);
		expect(await inState("signed")).toEqual([["w1", "signed", "closed"]]);
		expect(await unreviewed()).toBe(0);
		expect(reviewed.status).toBe(201);
		const detail = (await json(await bio.request("GET", "/api/v1/rounds/w1"))) as unknown as {
			round: { signatures: { role: string; fullName: string }[] };
		};
		expect(detail.round.signatures.map((s) => s.role).sort()).toEqual([
			"delivered",
			"received",
			"reviewed",
		]);
	});

	it("una firma sobre una orden pendiente la marca realizada", async () => {
		await sign("w2", "DES-T-w2", "delivered");
		expect((await orderRow("w2"))?.status).toBe("done");
	});

	it("una ronda cerrada solo admite adendas", async () => {
		const body = { reason: "Serie errada", body: "La serie correcta es MN-2." };
		expect((await bio.request("POST", "/api/v1/rounds/w2/addenda", body)).status).toBe(409);
		expect((await bio.request("POST", "/api/v1/rounds/w1/addenda", body)).status).toBe(201);
		const detail = await json(await bio.request("GET", "/api/v1/rounds/w1"));
		expect(detail.addenda).toMatchObject([{ reason: "Serie errada", author: "Persona bio.r" }]);
	});

	it("la base no deja borrar rondas ni firmas", async () => {
		await expect(run("DELETE FROM round_signatures")).rejects.toThrow(/no se borran/);
		await expect(run("DELETE FROM rounds")).rejects.toThrow(/no se borran/);
	});
});

describe("informe de rondas", () => {
	it("toda visita realizada entra en la fecha en que se hizo, aunque no tenga ronda", async () => {
		const day = addDays(today, -3);
		const report = async () =>
			(
				(await json(
					await bio.request("GET", `/api/v1/rounds/report?from=${day}&to=${day}`),
				)) as unknown as { items: Json[] }
			).items;
		expect(await report()).toEqual([]);
		await bio.request("POST", "/api/v1/work-orders/w4/done", { doneOn: day });
		expect(await report()).toMatchObject([
			{ order: { code: "DES-T-w4", status: "done" }, visitDate: day, round: null },
		]);
		// Desde el informe se guarda solo la luminometría; los equipos se revisan después.
		const saved = await save("w4", {
			roundDate: day,
			equipment: [{ name: "Monitor", serial: "MN-1" }],
		});
		expect(saved.status).toBe(200);
		expect(await report()).toMatchObject([
			{ visitDate: day, round: { equipment: [{ physicalState: null }], readings: [{}, {}] } },
		]);
	});

	it("por habitación trae la habitación y sus equipos realizados en esa fecha, nada más", async () => {
		const day = addDays(today, -5);
		await createOrder("h1", { asset: "a1", status: "done", date: day, doneAt: `${day}T15:00:00Z` });
		await createOrder("h2", { asset: "e1", status: "done", date: day, doneAt: `${day}T16:00:00Z` });
		await createOrder("h3", { asset: "a2", status: "done", date: day, doneAt: `${day}T16:00:00Z` });
		const { items } = (await json(
			await bio.request("GET", `/api/v1/rounds/report?from=${day}&to=${day}&roomId=a1`),
		)) as unknown as { items: { order: Json }[] };
		expect(items.map((i) => i.order)).toMatchObject([
			{ code: "DES-T-h1", roomId: null },
			{ code: "DES-T-h2", roomId: "a1", roomCode: "HAB-412" },
		]);
	});

	it("trae las rondas completas por rango o por órdenes, con filtros y alcance", async () => {
		type Report = {
			items: { order: { code: string }; visitDate: string; round: Json | null }[];
			next: string | null;
		};
		const get = async (client: Client, query: string) =>
			(await json(
				await client.request("GET", `/api/v1/rounds/report?${query}`),
			)) as unknown as Report;
		const range = `from=${today}&to=${today}`;
		const all = await get(management, range);
		expect(all.items.map((i) => i.order.code)).toEqual(["DES-T-w1", "DES-T-w2"]);
		// Una ronda guardada de una visita aún pendiente no sale, ni al pedirla por su orden.
		await createOrder("w5", { asset: "a2", date: addDays(today, 30) });
		await save("w5");
		expect((await get(bio, range)).items).toHaveLength(2);
		expect((await get(bio, "ids=w5")).items).toEqual([]);
		expect(all.items[0]?.round).toMatchObject({ specificLocation: "Habitación 412" });
		expect(all.next).toBeNull();
		expect(all.items[0]).toMatchObject({ visitDate: today });
		expect((await get(bio, "ids=w2")).items.map((i) => i.order.code)).toEqual(["DES-T-w2"]);
		expect((await get(bioSantaAna, range)).items).toEqual([]);
		// Las hojas pendientes se apartan en el servidor, completas y sin las demás.
		const codes = async (pending: string) =>
			(await get(management, `${range}&pending=${pending}`)).items.map((i) => i.order.code);
		const state = (r: Json | null) => (r?.signatures as { role: string }[] | undefined)?.length;
		const expected = (review: boolean) =>
			all.items.filter((i) => (state(i.round) === 2) === review).map((i) => i.order.code);
		expect(await codes("review")).toEqual(expected(true));
		expect(await codes("sign")).toEqual(
			all.items.filter((i) => (state(i.round) ?? 0) < 2).map((i) => i.order.code),
		);
		expect((await bio.request("GET", "/api/v1/rounds/report")).status).toBe(422);
	});
});
