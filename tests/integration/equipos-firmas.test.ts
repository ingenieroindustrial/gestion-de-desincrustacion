import { beforeAll, describe, expect, it } from "vite-plus/test";
import { canonicalJson, sha256Hex } from "../../src/shared/index.ts";
import { type RoundContent, roundHashInput } from "../../src/shared/round/schemas.ts";
import { createOrder, one, roundBody, run, seedCatalog } from "./fixtures.ts";
import { auditActions, Client, createUser } from "./helpers.ts";

/** Equipos por área y firmas registradas (ADR 0048). */
const admin = new Client();
const bio = new Client();

type Json = Record<string, unknown>;
const json = async (r: Response) => (await r.json()) as Json;
const svg = (d: string) =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120" fill="none"><path d="${d}"/></svg>`;
const suggestions = async (id: string) =>
	(await json(await bio.request("GET", `/api/v1/rounds/${id}`))).suggestions as Json;

beforeAll(async () => {
	await seedCatalog();
	await createUser({ username: "admin.e", password: "Admin-Clave-1", roles: ["admin"] });
	await createUser({ username: "bio.e", password: "Biomedica-Clave-1", roles: ["biomedical"] });
	await admin.login("admin.e", "Admin-Clave-1");
	await bio.login("bio.e", "Biomedica-Clave-1");
	await createOrder("w1");
	await createOrder("w2", { asset: "a2" });
});

describe("equipos por área", () => {
	const load = (groups: Json[]) =>
		admin.request("POST", "/api/v1/catalog/equipment-groups/import", { groups });

	it("importa los grupos, asocia las áreas por su nombre y dice cuáles quedaron sin grupo", async () => {
		const first = await load([
			{ name: "Hospitalización", equipment: ["Cama", "Bomba de infusión"] },
			{ name: "UCI", equipment: ["Ventilador"] },
		]);
		expect(first.status).toBe(200);
		expect(await json(first)).toEqual({
			created: 2,
			updated: 0,
			assigned: 2,
			pending: [{ id: "a9", code: "HAB-101", name: "Box 101", unitName: "Urgencias" }],
		});
		expect(await suggestions("w1")).toMatchObject({
			equipment: [
				{ name: "Monitor de signos vitales", serial: "EQ-0001" },
				{ name: "Cama", serial: null },
				{ name: "Bomba de infusión", serial: null },
			],
			surfaces: [
				"Monitor de signos vitales",
				"Cama",
				"Bomba de infusión",
				"Baranda de cama",
				"Manija de puerta",
			],
			areaEquipment: ["Cama", "Bomba de infusión"],
		});
	});

	it("un área que es un equipo no se agrega a sí misma si tiene grupo", async () => {
		await createOrder("we", { asset: "e2" });
		expect((await suggestions("we")).equipment).toHaveLength(1);
		const { id } =
			(await one<{ id: string }>("SELECT id FROM equipment_groups WHERE name = 'UCI'")) ?? {};
		await run("UPDATE assets SET equipment_group_id = ? WHERE id = 'e2'", id);
		expect((await suggestions("we")).equipment).toEqual([{ name: "Ventilador", serial: null }]);
		await run("UPDATE assets SET equipment_group_id = NULL WHERE id = 'e2'");
	});

	it("volver a importar actualiza la lista y respeta lo que se asignó a mano", async () => {
		const groups = (await (
			await admin.request("GET", "/api/v1/catalog/equipment-groups")
		).json()) as { id: string; name: string; equipment: string[]; areaCount: number }[];
		const uci = groups.find((g) => g.name === "UCI");
		expect(groups.find((g) => g.name === "Hospitalización")).toMatchObject({
			equipment: ["Cama", "Bomba de infusión"],
			areaCount: 2,
		});
		const patched = await admin.request("PATCH", "/api/v1/catalog/assets/a2", {
			equipmentGroupId: uci?.id,
		});
		expect(patched.status).toBe(200);
		expect(
			await json(await load([{ name: "hospitalizacion", equipment: ["Cama"] }])),
		).toMatchObject({ created: 0, updated: 1, assigned: 0 });
		expect((await suggestions("w1")).areaEquipment).toEqual(["Cama"]);
		expect((await suggestions("w2")).areaEquipment).toEqual(["Ventilador"]);
		const missing = await admin.request("PATCH", "/api/v1/catalog/assets/a2", {
			equipmentGroupId: "no-existe",
		});
		expect(missing.status).toBe(422);
	});

	it("un grupo que se llama igual que el área la toma aunque ya tuviera otro", async () => {
		const { name } = (await one<{ name: string }>("SELECT name FROM assets WHERE id = 'a2'")) ?? {};
		expect(await json(await load([{ name: `${name}`, equipment: ["Lámpara"] }]))).toMatchObject({
			created: 1,
			assigned: 1,
		});
		expect((await suggestions("w2")).areaEquipment).toEqual(["Lámpara"]);
	});

	it("las superficies que eran de equipos agregados en otra visita no se arrastran", async () => {
		await createOrder("w0", { date: "2026-01-05" });
		const saved = await bio.request(
			"POST",
			"/api/v1/rounds/w0",
			roundBody({
				roundDate: "2026-01-05",
				equipment: [{ name: "Cama 2" }],
				readings: [
					{ surface: "Cama 2", rlu: 10, meets: true },
					{ surface: "Repisa", rlu: 12, meets: true },
				],
			}),
		);
		expect(saved.status).toBe(200);
		expect((await suggestions("w1")).surfaces).toEqual([
			"Monitor de signos vitales",
			"Cama",
			"Repisa",
		]);
	});
});

describe("firmas registradas", () => {
	const items = async (client = bio, query = "") =>
		(await json(await client.request("GET", `/api/v1/signers${query}`))).items as {
			id: string;
			fullName: string;
			jobTitle: string | null;
			signatureSvg: string;
			canReview: boolean;
		}[];

	it("importa por nombre, actualiza sin borrar el cargo y no repite nombres", async () => {
		const load = (d: string) =>
			admin.request("POST", "/api/v1/signers/import", {
				signers: [
					{ fullName: "Ana Ejemplo", signatureSvg: svg(d) },
					{ fullName: "Beto Ejemplo", signatureSvg: svg(d) },
				],
			});
		expect(await json(await load("M1 1L9 9"))).toEqual({ created: 2, updated: 0 });
		const [ana] = await items();
		await admin.request("PATCH", `/api/v1/signers/${ana?.id}`, { jobTitle: "Biomédica" });
		expect(await json(await load("M2 2L8 8"))).toEqual({ created: 0, updated: 2 });
		expect((await items())[0]).toMatchObject({
			fullName: "Ana Ejemplo",
			jobTitle: "Biomédica",
			signatureSvg: svg("M2 2L8 8"),
		});
		const repeated = await admin.request("POST", "/api/v1/signers", {
			fullName: "ana ejemplo",
			signatureSvg: svg("M1 1L2 2"),
		});
		expect(repeated.status).toBe(409);
		const unsafe = await admin.request("POST", "/api/v1/signers", {
			fullName: "Otra",
			signatureSvg: "<svg><script>1</script></svg>",
		});
		expect(unsafe.status).toBe(422);
	});

	it("la firma sale de lo registrado, no de lo que manda el dispositivo", async () => {
		await bio.request("POST", "/api/v1/rounds/w1", roundBody());
		const [ana, beto] = await items();
		const detail = (await json(await bio.request("GET", "/api/v1/rounds/w1"))) as unknown as {
			round: RoundContent;
		};
		const contentSha256 = await sha256Hex(canonicalJson(roundHashInput("DES-T-w1", detail.round)));
		const sign = (role: string, signerId?: string) =>
			bio.request("POST", "/api/v1/rounds/w1/signatures", {
				role,
				fullName: "Nombre Cambiado",
				signatureSvg: svg("M0 0L1 1"),
				contentSha256,
				accepted: true,
				signedAt: new Date().toISOString(),
				signerId,
			});
		expect((await sign("delivered", ana?.id)).status).toBe(201);
		expect(
			await one(
				"SELECT full_name AS n, job_title AS j, signature_svg AS s, signer_id AS i, captured_by AS u FROM round_signatures",
			),
		).toEqual({
			n: "Ana Ejemplo",
			j: "Biomédica",
			s: svg("M2 2L8 8"),
			i: ana?.id,
			u: "user-bio.e",
		});
		expect(await json(await sign("received", ana?.id))).toMatchObject({
			code: "signer_not_allowed",
		});
		// Quien recibe firma a mano, con el nombre que escribe.
		expect((await sign("received")).status).toBe(201);

		await admin.request("POST", `/api/v1/signers/${beto?.id}/archive`);
		expect((await items()).map((s) => s.fullName)).toEqual(["Ana Ejemplo"]);
		expect(await items(admin, "?includeArchived=1")).toHaveLength(2);
		expect(await json(await sign("reviewed", beto?.id))).toMatchObject({
			code: "signer_unavailable",
		});
		await admin.request("POST", `/api/v1/signers/${beto?.id}/restore`);
		// En «Revisado por» solo firma, de la lista, quien el Administrador autorizó (ADR 0052).
		expect(await json(await sign("reviewed", beto?.id))).toMatchObject({ code: "not_a_reviewer" });
		expect(await json(await sign("reviewed"))).toMatchObject({ code: "reviewer_required" });
		await admin.request("PATCH", `/api/v1/signers/${beto?.id}`, { canReview: true });
		expect((await items()).map((s) => s.canReview)).toEqual([false, true]);
		expect((await sign("reviewed", beto?.id)).status).toBe(201);
		expect(await auditActions(beto?.id ?? "")).toEqual([
			"signer.archived",
			"signer.restored",
			"signer.updated",
		]);
	});

	it("cambiar una firma registrada no toca las rondas ya firmadas", async () => {
		await run("UPDATE signers SET signature_svg = 'x'");
		expect(
			await one("SELECT COUNT(*) AS n FROM round_signatures WHERE signature_svg = 'x'"),
		).toEqual({ n: 0 });
	});
});
