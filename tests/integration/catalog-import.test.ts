import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import type { AssetImportRow } from "../../src/shared/catalog-import.ts";
import { Client, createUser } from "./helpers.ts";

const admin = new Client();
const adminSantaAna = new Client();
const coordinator = new Client();

type Json = Record<string, unknown>;
interface RowResult {
	row: number;
	code: string;
	action: string;
	errors: string[];
}
const json = async (r: Response) => (await r.json()) as Json & { rows: RowResult[] };

const VALIDATE = "/api/v1/catalog/assets/import/validate";
const COMMIT = "/api/v1/catalog/assets/import/commit";

function row(n: number, values: Partial<AssetImportRow>): AssetImportRow {
	return {
		row: n,
		code: "",
		name: "",
		class: "room",
		assetType: "Habitación estándar",
		site: "Kennedy",
		unit: "Hospitalización",
		room: null,
		roomKind: null,
		bedCount: null,
		serial: null,
		fixedAssetNumber: null,
		brand: null,
		model: null,
		criticality: null,
		...values,
	};
}

beforeAll(async () => {
	await createUser({ username: "admin.imp", password: "Admin-Clave-1", roles: ["admin"] });
	await createUser({ username: "coord.imp", password: "Coord-Clave-1", roles: ["coordinator"] });
	const adminSsId = await createUser({
		username: "admin.ss.imp",
		password: "Admin-Clave-1",
		roles: [],
	});
	const sql = [
		"INSERT INTO sites (id, name) VALUES ('imp-sk', 'Sede Kennedy'), ('imp-ss', 'Sede Santa Ana')",
		"INSERT INTO floors (id, site_id, name, level) VALUES ('imp-fk', 'imp-sk', 'Piso 1', 1), ('imp-fs', 'imp-ss', 'Piso 1', 1)",
		"INSERT INTO units (id, floor_id, name, risk_level) VALUES ('imp-uk', 'imp-fk', 'Hospitalización', 'semicritical'), ('imp-us', 'imp-fs', 'Hospitalización', 'semicritical')",
		"INSERT INTO asset_types (id, class, name, standard_minutes) VALUES ('imp-tr', 'room', 'Habitación estándar', 45), ('imp-te', 'equipment', 'Bomba de infusión', 15)",
		`INSERT INTO user_roles (id, user_id, role_id, scope_site_id) VALUES ('imp-ur', '${adminSsId}', 'role-admin', 'imp-ss')`,
	];
	for (const s of sql) await env.DB.prepare(s).run();
	await admin.login("admin.imp", "Admin-Clave-1");
	await coordinator.login("coord.imp", "Coord-Clave-1");
	await adminSantaAna.login("admin.ss.imp", "Admin-Clave-1");
});

describe("importación de activos", () => {
	it("solo el Administrador importa", async () => {
		const r = await coordinator.request("POST", VALIDATE, {
			rows: [row(2, { code: "X-1", name: "X" })],
		});
		expect(r.status).toBe(403);
	});

	it("valida fila por fila sin escribir nada", async () => {
		const r = await admin.request("POST", VALIDATE, {
			rows: [
				row(2, { code: "IMP-101", name: "Habitación 101", roomKind: "individual", bedCount: 1 }),
				row(3, {
					code: "IMP-EQ1",
					name: "Bomba 1",
					class: "equipment",
					assetType: "Bomba de infusión",
					room: "IMP-101",
				}),
				row(4, {
					code: "IMP-EQ2",
					name: "Bomba 2",
					class: "equipment",
					assetType: "Bomba de infusión",
					room: "HAB-999",
				}),
				row(5, { code: "IMP-102", name: "Hab 102", unit: "Cirugía" }),
				row(6, { code: "IMP-103", name: "Hab 103", assetType: "Bomba de infusión" }),
				row(7, { code: "IMP-101", name: "Repetida" }),
			],
			fileRooms: [{ code: "IMP-101", site: "Sede Kennedy" }],
		});
		expect(r.status).toBe(200);
		const { rows } = await json(r);
		expect(rows.map((x) => x.action)).toEqual([
			"create",
			"create",
			"error",
			"error",
			"error",
			"error",
		]);
		expect(rows[2]?.errors).toContain(
			"La habitación HAB-999 no existe en el catálogo ni en el archivo.",
		);
		expect(rows[3]?.errors).toContain("El servicio «Cirugía» no existe en la sede Kennedy.");
		expect(rows[4]?.errors[0]).toMatch(/es de equipos; revisa la clase/);
		expect(rows[5]?.errors).toContain("El código IMP-101 ya aparece en la fila 2.");
		const count = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM assets WHERE code LIKE 'IMP-%'",
		).first<{ n: number }>();
		expect(count?.n).toBe(0);
	});

	it("confirma por tramos: habitaciones primero, luego equipos; repetir no cambia nada", async () => {
		const rooms = [
			row(2, { code: "IMP-201", name: "Habitación 201", roomKind: "shared", bedCount: 2 }),
		];
		const equipment = [
			row(3, {
				code: "IMP-B1",
				name: "Bomba 1",
				class: "equipment",
				assetType: "Bomba de infusión",
				room: "IMP-201",
				serial: "S1",
			}),
		];
		const a = await json(await admin.request("POST", COMMIT, { rows: rooms }));
		expect(a.created).toBe(1);
		const b = await json(await admin.request("POST", COMMIT, { rows: equipment }));
		expect(b.created).toBe(1);
		const eq = await env.DB.prepare(
			"SELECT e.serial, r.code AS room FROM assets e JOIN assets r ON r.id = e.room_id WHERE e.code = 'IMP-B1'",
		).first<{ serial: string; room: string }>();
		expect(eq).toEqual({ serial: "S1", room: "IMP-201" });

		const again = await json(
			await admin.request("POST", VALIDATE, { rows: [...rooms, ...equipment] }),
		);
		expect(again.rows.map((x) => x.action)).toEqual(["unchanged", "unchanged"]);

		const changed = await json(
			await admin.request("POST", COMMIT, { rows: [{ ...equipment[0], serial: "S2" }] }),
		);
		expect(changed.updated).toBe(1);
		const audit = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM audit_log WHERE action = 'asset.imported'",
		).first<{ n: number }>();
		expect(audit?.n).toBe(3);
	});

	it("no escribe un tramo con errores ni cambia la clase de un código", async () => {
		const r = await admin.request("POST", COMMIT, {
			rows: [
				row(2, { code: "IMP-301", name: "Habitación 301" }),
				row(3, {
					code: "IMP-201",
					name: "Ahora equipo",
					class: "equipment",
					assetType: "Bomba de infusión",
				}),
			],
		});
		expect(r.status).toBe(422);
		expect(r.headers.get("content-type")).toContain("application/problem+json");
		const body = await json(r);
		expect(body.rows[1]?.errors[0]).toMatch(/ya existe como habitación/);
		const n = await env.DB.prepare(
			"SELECT COUNT(*) AS n FROM assets WHERE code = 'IMP-301'",
		).first<{ n: number }>();
		expect(n?.n).toBe(0);
	});

	it("respeta la sede del Administrador", async () => {
		const { rows } = await json(
			await adminSantaAna.request("POST", VALIDATE, {
				rows: [row(2, { code: "IMP-401", name: "Habitación 401" })],
			}),
		);
		expect(rows[0]?.errors).toContain("No tienes permiso para editar activos de Sede Kennedy.");
	});
});
